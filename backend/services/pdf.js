const fs = require('fs')
const util = require('util')
const path = require('path')
const { PDFDocument: PDFLibDocument } = require('pdf-lib')
const { safeUnlink } = require('./files')
const { execPromise } = require('./processRunner')

// Load a PDF for editing (rotate / split). pdf-lib can't decrypt: with
// ignoreEncryption:true it copies still-encrypted streams and the result is a
// corrupt file that the route still reports as a success. So encrypted files
// are rewritten by qpdf first — permissions-only locks (e-tickets, bank bills)
// are removed silently; a real open password → err.code PASSWORD_PROTECTED;
// damaged → CORRUPT_PDF. Callers map err.code to a 422.
async function loadPdfForEditing(filePath, displayName) {
  const load = async (p) => { const d = await PDFLibDocument.load(fs.readFileSync(p)); d.getPages(); return d }
  try {
    return await load(filePath)
  } catch (loadErr) {
    const fixed = filePath + ".fixed.pdf"
    let qpdfMsg = ""
    try {
      await util.promisify(require("child_process").execFile)("qpdf", ["--decrypt", filePath, fixed], { timeout: 90000 })
    } catch (e) { qpdfMsg = String(e.stderr || e.message || "") /* exit 3 = warnings, output still written */ }
    let doc = null
    if (fs.existsSync(fixed) && fs.statSync(fixed).size > 0) { try { doc = await load(fixed) } catch (_) {} }
    await safeUnlink(fixed)
    if (doc) return doc
    const err = new Error(displayName || "PDF")
    err.code = /encrypt/i.test(loadErr.message) || /password/i.test(qpdfMsg) ? "PASSWORD_PROTECTED" : "CORRUPT_PDF"
    err.fileName = displayName
    throw err
  }
}

// Largest DPI ≤ requested that keeps every page ≤ ~100 MP and ≤ 14000 px on
// its long side. A 36×24 in poster at 600 DPI is 21600×14400 (311 MP) —
// Ghostscript failed/timed out on the server and such JPGs don't open in
// most viewers anyway. Normal A4/Letter pages are unaffected (600 DPI ≈ 35 MP).
async function pdfRasterDpi(pdfPath, dpi) {
  try {
    const d = await PDFLibDocument.load(fs.readFileSync(pdfPath), { ignoreEncryption: true, updateMetadata: false })
    let maxArea = 0, maxSide = 0
    for (const p of d.getPages()) {
      const { width, height } = p.getSize()
      const w = width / 72, h = height / 72
      maxArea = Math.max(maxArea, w * h)
      maxSide = Math.max(maxSide, w, h)
    }
    if (!maxArea) return dpi
    const cap = Math.floor(Math.min(Math.sqrt(100e6 / maxArea), 14000 / maxSide))
    return Math.max(36, Math.min(dpi, cap))
  } catch (_) { return dpi }
}

// True when the PDF needs an OPEN password (qpdf exit 0). Permissions-only
// locks and plain files exit non-zero → false. Used by tools that hand the file
// to Ghostscript, which can't open password PDFs and used to fail with a
// misleading 500 ("please ensure Ghostscript is installed").
async function pdfRequiresPassword(filePath) {
  try {
    await util.promisify(require("child_process").execFile)("qpdf", ["--requires-password", filePath], { timeout: 30000 })
    return true
  } catch (_) { return false }
}

// Owner-locked PDFs (empty open password, "no copying/editing" permissions —
// contracts, bank statements): rewrite the upload decrypted, in place, before
// rendering. Ghostscript refuses AES-256 R5 files ("requires a password", no
// output) and pdf-lib's ignoreEncryption copies still-encrypted streams into a
// corrupt output. Call AFTER pdfRequiresPassword has rejected real open
// passwords. Returns true if the file was rewritten.
async function decryptPdfInPlace(filePath) {
  const execFile = util.promisify(require("child_process").execFile)
  try { await execFile("qpdf", ["--is-encrypted", filePath], { timeout: 30000 }) } catch (_) { return false } // exit 2 = not encrypted
  const tmp = filePath + ".dec.pdf"
  try { await execFile("qpdf", ["--decrypt", filePath, tmp], { timeout: 90000 }) } catch (_) { /* exit 3 = warnings, output still written */ }
  try {
    if (fs.existsSync(tmp) && fs.statSync(tmp).size > 0) { fs.renameSync(tmp, filePath); return true }
  } catch (_) {}
  try { fs.unlinkSync(tmp) } catch (_) {}
  return false
}

// PDF → JPG/PNG pages, written as <outputDir>/<base>-page-N.<ext>.
// Ghostscript first; if it crashes (seen: "Segmentation fault" on a Canva
// PDF) or renders nothing, retry with Poppler's pdftoppm. Not after a
// timeout: a second slow pass would only run past Cloudflare's 100 s.
async function rasterizePdfPages(gsCommand, inputPath, outputDir, base, fmt, dpi) {
  const ext = fmt === "jpeg" ? "jpg" : "png"
  const own = () => fs.readdirSync(outputDir).filter((f) => f.startsWith(base + "-page-") && f.endsWith("." + ext))
  let gsErr = null
  try { await execPromise(gsCommand, { timeout: 120000, maxBuffer: 50 * 1024 * 1024 }) } catch (e) { gsErr = e }
  if (!gsErr && own().length) return
  if (gsErr && (gsErr.killed || /timed out/i.test(String(gsErr.message)))) throw gsErr
  const why = gsErr ? String(gsErr.message || "").trim().split("\n").pop().slice(0, 120) : "no pages written"
  console.warn(`[rasterize] Ghostscript failed (${why}); retrying with pdftoppm`)
  for (const f of own()) { try { fs.unlinkSync(path.join(outputDir, f)) } catch (_) {} }
  const tmpBase = base + "-pp"
  try {
    const execFile = util.promisify(require("child_process").execFile)
    const fmtArgs = fmt === "jpeg" ? ["-jpeg", "-jpegopt", "quality=95"] : ["-png"]
    await execFile("pdftoppm", [...fmtArgs, "-r", String(dpi), inputPath, path.join(outputDir, tmpBase)], { timeout: 120000, maxBuffer: 10 * 1024 * 1024 })
  } catch (ppErr) {
    console.warn("[rasterize] pdftoppm failed:", String(ppErr.message || "").slice(0, 200))
  }
  // pdftoppm names pages <prefix>-1.png or -01.png (zero-padded by page count)
  for (const f of fs.readdirSync(outputDir)) {
    const m = f.startsWith(tmpBase + "-") && f.slice(tmpBase.length).match(/^-(\d+)\.(png|jpg)$/)
    if (m) fs.renameSync(path.join(outputDir, f), path.join(outputDir, `${base}-page-${parseInt(m[1], 10)}.${ext}`))
  }
  if (!own().length && gsErr) throw gsErr
}

// Render DPI that keeps one page's bitmap under `maxPixels`. Poster and
// engineering-drawing pages at a fixed 200–300 DPI exceeded sharp's input
// limit ("Input image exceeds pixel limit") and could exhaust memory.

function safeRenderDpi(widthPt, heightPt, wantDpi, maxPixels = 40e6) {
  const px = (widthPt / 72 * wantDpi) * (heightPt / 72 * wantDpi)
  if (!(px > maxPixels)) return wantDpi
  return Math.max(24, Math.floor(wantDpi * Math.sqrt(maxPixels / px)))
}

// A pdf-lib page's size as DISPLAYED (after /Rotate) — what Ghostscript
// renders and what pdf.js shows in the browser.
function displaySize(page) {
  const { width, height } = page.getSize()
  const rot = ((((page.getRotation().angle || 0) % 360) + 360) % 360)
  return rot === 90 || rot === 270 ? { width: height, height: width, rot } : { width, height, rot }
}

// Find Ghostscript executable
function getGhostscriptPath() {
  const possiblePaths = [
    "C:\\Program Files\\gs\\gs10.06.0\\bin\\gswin64c.exe",
    "C:\\Program Files\\gs\\gs10.05.1\\bin\\gswin64c.exe",
    "C:\\Program Files\\gs\\gs10.05.0\\bin\\gswin64c.exe",
    "C:\\Program Files\\gs\\gs10.04.0\\bin\\gswin64c.exe",
    "C:\\Program Files\\gs\\gs10.03.1\\bin\\gswin64c.exe",
    "C:\\Program Files\\gs\\gs10.03.0\\bin\\gswin64c.exe",
    "C:\\Program Files\\gs\\gs10.02.1\\bin\\gswin64c.exe",
    "C:\\Program Files\\gs\\gs10.02.0\\bin\\gswin64c.exe",
    "C:\\Program Files\\gs\\gs10.01.2\\bin\\gswin64c.exe",
    "C:\\Program Files\\gs\\gs10.01.1\\bin\\gswin64c.exe",
    "C:\\Program Files\\gs\\gs10.01.0\\bin\\gswin64c.exe",
    "C:\\Program Files\\gs\\gs10.00.0\\bin\\gswin64c.exe",
    "C:\\Program Files\\gs\\gs9.56.1\\bin\\gswin64c.exe",
    "C:\\Program Files\\gs\\gs9.55.0\\bin\\gswin64c.exe",
    "C:\\Program Files\\gs\\gs9.54.0\\bin\\gswin64c.exe",
    "C:\\Program Files (x86)\\gs\\gs10.04.0\\bin\\gswin32c.exe",
    "C:\\Program Files (x86)\\gs\\gs10.03.1\\bin\\gswin32c.exe",
    "C:\\Program Files (x86)\\gs\\gs9.56.1\\bin\\gswin32c.exe",
    "/usr/bin/gs",
    "/usr/local/bin/gs",
    "/opt/homebrew/bin/gs",
  ]

  for (const p of possiblePaths) {
    if (fs.existsSync(p)) {
      console.log("Found Ghostscript at:", p)
      return p
    }
  }

  return process.platform === "win32" ? "gswin64c" : "gs"
}

module.exports = {
  loadPdfForEditing, pdfRasterDpi, pdfRequiresPassword, decryptPdfInPlace,
  rasterizePdfPages, safeRenderDpi, displaySize, getGhostscriptPath,
}
