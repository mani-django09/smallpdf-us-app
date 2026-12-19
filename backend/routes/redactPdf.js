const fs = require('fs')
const util = require('util')
const path = require('path')
const sharp = require('sharp')
const { PDFDocument: PDFLibDocument, StandardFonts } = require('pdf-lib')
const { getGhostscriptPath, displaySize, safeRenderDpi } = require('../services/pdf')
const { genJobId } = require('../services/files')
const { execPromise } = require('../services/processRunner')
const { createWorker } = require('tesseract.js')
const { ocrWordsFromData, drawInvisibleWords } = require('../services/ocr')

module.exports = function registerRedactPdf({
  conversionPost, upload, fileSizeLimiter, dailyConversionLimiter, fileValidation,
  virusScan, optionalAuth, logActivity, recordUserFile,
}) {
  // ── Redact PDF ───────────────────────────────────────────────────────────
  // TRUE redaction: pages with redaction boxes are rasterized to an image and
  // the boxes are burned onto the pixels — the underlying text is gone, not
  // just covered, so it cannot be recovered by copy-paste or a PDF editor.
  // Pages with no boxes are copied through as vector (unchanged, still
  // searchable/selectable). `boxes` coordinates arrive in the CSS-pixel space
  // of the canvas the frontend rendered that page at (canvasWidth/canvasHeight
  // per box) — we rescale to the actual rasterized PNG's pixel size below.
  conversionPost("/api/redact-pdf", upload.single("file"), fileSizeLimiter("redact-pdf"), dailyConversionLimiter(), fileValidation, virusScan, optionalAuth, async (req, res) => {
    req.reportProgress?.('processing')
    try {
      if (!req.file) {
        return res.status(400).json({ error: "No PDF file uploaded" })
      }

      let boxes = []
      try {
        boxes = JSON.parse(req.body.boxes || "[]")
        if (!Array.isArray(boxes)) boxes = []
      } catch (_) {
        boxes = []
      }

      logActivity({
        type: "upload",
        action: "pdf_uploaded_for_redact",
        tool: "redact-pdf",
        filename: req.file.originalname,
        fileSize: req.file.size,
        ip: req.clientIP,
        userAgent: req.headers["user-agent"],
        status: "processing",
      })

      if (boxes.length === 0) {
        if (fs.existsSync(req.file.path)) fs.unlinkSync(req.file.path)
        return res.status(400).json({ error: "No redaction areas were selected." })
      }

      // Encrypted PDFs (permissions-only locks, e.g. contracts/bank bills with an
      // empty open password) must be decrypted first: Ghostscript can't open
      // AES-256 R5 files ("requires a password", no PNG → 500), and pdf-lib with
      // ignoreEncryption copies still-encrypted streams into a corrupt output.
      // `inputPath` below is the file BOTH pdf-lib and Ghostscript read.
      const uploadPath = req.file.path
      const decryptedPath = uploadPath + ".dec.pdf"
      let inputPath = uploadPath
      let srcDoc
      try {
        srcDoc = await PDFLibDocument.load(fs.readFileSync(uploadPath))
      } catch (loadErr) {
        let qpdfMsg = ""
        try {
          await util.promisify(require("child_process").execFile)("qpdf", ["--decrypt", uploadPath, decryptedPath], { timeout: 90000 })
        } catch (e) { qpdfMsg = String(e.stderr || e.message || "") /* exit 3 = warnings, output still written */ }
        if (fs.existsSync(decryptedPath) && fs.statSync(decryptedPath).size > 0) {
          try { srcDoc = await PDFLibDocument.load(fs.readFileSync(decryptedPath)); inputPath = decryptedPath } catch (_) {}
        }
        if (!srcDoc) {
          try { fs.unlinkSync(decryptedPath) } catch (_) {}
          if (fs.existsSync(uploadPath)) fs.unlinkSync(uploadPath)
          const isLocked = /encrypt/i.test(loadErr.message) || /password/i.test(qpdfMsg)
          return res.status(422).json({
            error: isLocked
              ? "This PDF is password-protected. Unlock it first, then redact it."
              : "Could not read the PDF. It may be damaged.",
            code: isLocked ? "PASSWORD_PROTECTED" : "CORRUPT_PDF",
          })
        }
      }

      const pageCount = srcDoc.getPageCount()

      // Group boxes by page (1-based page numbers from the frontend).
      const boxesByPage = {}
      for (const b of boxes) {
        const p = parseInt(b.page, 10)
        if (!p || p < 1 || p > pageCount) continue
        if (!boxesByPage[p]) boxesByPage[p] = []
        boxesByPage[p].push(b)
      }

      const gsPath = getGhostscriptPath()
      const jobId = genJobId()
      const outputDir = path.dirname(inputPath)
      const REDACT_DPI = 200

      const outDoc = await PDFLibDocument.create()

      // Text layer for redacted (rasterised) pages — see the OCR step below.
      const REDACT_OCR_MAX_PAGES = 30
      const REDACT_OCR_BUDGET_MS = 90 * 1000
      const ocrStart = Date.now()
      let ocrWorker = null
      let ocrFont = null
      let ocrPages = 0

      try {
      for (let i = 0; i < pageCount; i++) {
        req.reportProgress?.('page', i + 1, pageCount)
        const pageNum = i + 1
        const pageBoxes = boxesByPage[pageNum]

        if (!pageBoxes || pageBoxes.length === 0) {
          // No redactions on this page — copy through unchanged (stays vector/searchable).
          const [copied] = await outDoc.copyPages(srcDoc, [i])
          outDoc.addPage(copied)
          continue
        }

        // Rasterize ONLY this page at high DPI (lower for poster-sized pages).
        const disp = displaySize(srcDoc.getPage(i))
        const dpi = safeRenderDpi(disp.width, disp.height, REDACT_DPI)
        const rasterPath = path.join(outputDir, `${jobId}-redact-${pageNum}.png`)
        const gsCommand = `"${gsPath}" -dNOPAUSE -dBATCH -dSAFER -sDEVICE=png16m -r${dpi} -dFirstPage=${pageNum} -dLastPage=${pageNum} -sOutputFile="${rasterPath}" "${inputPath}"`
        await execPromise(gsCommand, { timeout: 60000, maxBuffer: 50 * 1024 * 1024 })

        if (!fs.existsSync(rasterPath)) {
          throw new Error(`Failed to rasterize page ${pageNum} for redaction.`)
        }

        const rasterMeta = await sharp(rasterPath).metadata()
        const pngW = rasterMeta.width
        const pngH = rasterMeta.height

        // Burn each box onto the raster as an opaque black rectangle via an SVG overlay.
        const rects = pageBoxes.map((b) => {
          const cw = Number(b.canvasWidth)  || pngW
          const ch = Number(b.canvasHeight) || pngH
          const scaleX = pngW / cw
          const scaleY = pngH / ch
          const rx = Math.max(0, Number(b.x) * scaleX)
          const ry = Math.max(0, Number(b.y) * scaleY)
          const rw = Math.min(pngW - rx, Math.max(1, Number(b.width) * scaleX))
          const rh = Math.min(pngH - ry, Math.max(1, Number(b.height) * scaleY))
          return `<rect x="${rx}" y="${ry}" width="${rw}" height="${rh}" fill="black"/>`
        }).join("")
        const svgOverlay = Buffer.from(
          `<svg xmlns="http://www.w3.org/2000/svg" width="${pngW}" height="${pngH}">${rects}</svg>`
        )

        const burnedBuffer = await sharp(rasterPath)
          .composite([{ input: svgOverlay, top: 0, left: 0 }])
          .png()
          .toBuffer()

        try { fs.unlinkSync(rasterPath) } catch (_) {}

        // Embed the burned raster as a full page matching the original page's
        // DISPLAYED size. Ghostscript renders /Rotate'd pages already turned, so
        // a 90°/270° page must swap width/height or the image comes out squashed.
        const { width: pw, height: ph } = disp
        const embeddedPng = await outDoc.embedPng(burnedBuffer)
        const newPage = outDoc.addPage([pw, ph])
        newPage.drawImage(embeddedPng, { x: 0, y: 0, width: pw, height: ph })

        // The rasterised page lost its text layer — OCR the BURNED image and
        // add the remaining text back invisibly so it stays searchable and
        // copyable. The redacted areas are already black pixels, so nothing
        // under a box can come back. Capped so huge jobs don't time out.
        if (ocrPages < REDACT_OCR_MAX_PAGES && Date.now() - ocrStart < REDACT_OCR_BUDGET_MS) {
          try {
            if (!ocrWorker) {
              ocrWorker = await createWorker("eng")
              await ocrWorker.setParameters({ tessedit_pageseg_mode: "3" })
              ocrFont = await outDoc.embedFont(StandardFonts.Helvetica)
            }
            const { data } = await ocrWorker.recognize(burnedBuffer, {}, { blocks: true, text: true })
            const words = ocrWordsFromData(data, pw / pngW)
            if (words.length) drawInvisibleWords(newPage, ocrFont, words)
            ocrPages++
          } catch (ocrErr) {
            console.warn(`[redact] OCR skipped on page ${pageNum}: ${ocrErr.message}`)
          }
        }
      }
      } finally {
        if (ocrWorker) await ocrWorker.terminate().catch(() => {})
      }

      req.reportProgress?.('saving')
      const outBytes = await outDoc.save()
      const baseName = path.basename(req.file.originalname, path.extname(req.file.originalname))
      const outputFilename = `redacted-${baseName}.pdf`
      // Unique stored name: /uploads is served publicly, so a bare "redacted-<name>.pdf"
      // let two users with the same filename overwrite or download each other's file.
      const storedFilename = `${genJobId()}-${outputFilename}`
      const outputPath = path.join("./uploads", storedFilename)
      fs.writeFileSync(outputPath, outBytes)

      if (fs.existsSync(uploadPath)) fs.unlinkSync(uploadPath)
      try { fs.unlinkSync(decryptedPath) } catch (_) {}

      if (req.user) {
        await recordUserFile({
          userId: req.user.id,
          plan: req.user.plan,
          tool: "redact-pdf",
          originalName: outputFilename,
          storedPath: path.resolve(outputPath),
          downloadUrl: `/uploads/${storedFilename}`,
          fileSize: outBytes.length,
        })
      }

      logActivity({
        type: "conversion",
        action: "redact_pdf_complete",
        tool: "redact-pdf",
        conversionType: "redact-pdf",
        pageCount,
        ip: req.clientIP,
        status: "success",
      })

      res.json({
        success: true,
        message: "PDF redacted successfully",
        downloadUrl: `/uploads/${storedFilename}`,
        convertedName: outputFilename,
        pageCount,
        redactedPages: Object.keys(boxesByPage).length,
      })
    } catch (error) {
      console.error("Redact PDF Error:", error)
      if (req.file && fs.existsSync(req.file.path)) {
        try { fs.unlinkSync(req.file.path) } catch (_) {}
      }
      if (req.file) { try { fs.unlinkSync(req.file.path + ".dec.pdf") } catch (_) {} }
      logActivity({
        type: "conversion",
        action: "redact_pdf_failed",
        tool: "redact-pdf",
        error: error.message,
        ip: req.clientIP,
        status: "error",
      })
      res.status(500).json({ error: error.message })
    }
  })
}
