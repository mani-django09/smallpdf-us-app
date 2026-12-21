// api/v1Routes.js
// Public, versioned PDF API for developers. Authenticated by API key
// (X-API-Key header) and metered per the caller's plan quota.
//
// Unlike the website routes (which return a downloadUrl), these endpoints
// stream the resulting PDF back directly — the natural shape for an API.

const express = require('express')
const multer = require('multer')
const fs = require('fs')
const path = require('path')
const util = require('util')
const crypto = require('crypto')
const { execFile } = require('child_process')
const execFileP = util.promisify(execFile)
const { PDFDocument, degrees } = require('pdf-lib')
const sharp = require('sharp')
const { apiKeyAuth, apiJobAuth } = require('../middleware/apiKeyAuth')
const jobs = require('./asyncJobs')
const { virusScan } = require('../middleware/virusScan')
const { buildSpec } = require('./openapiSpec')
const { compressPdfToTarget, compressImageToTarget, compressImageQuality, parseTargetKb } = require('./targetCompress')

const TMP_DIR = path.join(__dirname, '..', 'uploads', 'api')
if (!fs.existsSync(TMP_DIR)) fs.mkdirSync(TMP_DIR, { recursive: true })

const storage = multer.diskStorage({
  destination: (req, file, cb) => { try { fs.mkdirSync(TMP_DIR, { recursive: true }) } catch (_) {} ; cb(null, TMP_DIR) },
  filename: (req, file, cb) => cb(null, Date.now() + '-' + crypto.randomBytes(6).toString('hex') + path.extname(file.originalname || '.pdf')),
})
const liveUpload = multer({ storage, limits: { fileSize: 100 * 1024 * 1024 } })
const sandboxUpload = multer({ storage, limits: { fileSize: 2 * 1024 * 1024, files: 3, fields: 12, fieldSize: 4096 } })
function uploadFor(method, ...args) {
  const live = liveUpload[method](...args)
  const sandbox = sandboxUpload[method](...args)
  return (req, res, next) => {
    if (!req.sandbox) return live(req, res, next)
    sandbox(req, res, err => {
      if (!(err instanceof multer.MulterError)) return next(err)
      res.status(400).json({ code: 'SANDBOX_UPLOAD', error: 'Check multipart fields. Sandbox accepts up to 3 files of 2 MiB each.' })
    })
  }
}
const upload = { single: field => uploadFor('single', field), array: (field, count) => uploadFor('array', field, count) }

const router = express.Router()
const submissions = new Map()
const handlers = new Map()
const registerConversion = require('../middleware/conversionQueue').conversionQueue.register({
  post(route, ...steps) {
    const submit = steps.pop()
    require('./jobRecovery').routes.set(route, submit)
    if (route !== '/workflows') submissions.set(route, submit)
    return router.post(route, ...steps, jobs.wrap(submit))
  },
})
function conversionPost(route, ...steps) {
  const handler = steps.pop()
  handlers.set(route, handler)
  return registerConversion(route, ...steps, require('./workerUsage').measure(route, handler))
}
router.get('/jobs/:id', apiJobAuth, jobs.lookup(false))
router.get('/jobs/:id/result', apiJobAuth, jobs.lookup(true))
router.delete('/jobs/:id/result', apiJobAuth, jobs.deleteResult)
const templates = require('./pdfTemplates')
router.get('/templates', apiJobAuth, (req, res) => res.json({ templates: templates.presets }))
router.post('/templates/render', (req, res, next) => {
  if (!req.is('application/json') || req.query.async === 'true' || req.query.webhook === 'true')
    return res.status(400).json({ code: 'BAD_TEMPLATE', error: 'Use a synchronous JSON request.' })
  next()
}, apiKeyAuth, jobs.route(require('./workerUsage').measure('/templates/render', (req, res) => templates.render(req, res, sendPdf))))

// Public OpenAPI spec — import this URL into RapidAPI / Postman / Swagger.
router.get('/openapi.json', (req, res) => {
  res.set('Access-Control-Allow-Origin', '*')
  res.json(buildSpec())
})

function cleanup(paths) {
  for (const p of paths) { try { if (p && fs.existsSync(p)) fs.unlinkSync(p) } catch (_) {} }
}

// JSON response mode for marketplaces whose consoles only handle JSON (Zyla):
// send "X-Response-Format: json" (or ?format=json) to get the file base64-encoded.
function wantsJson(res) {
  const r = res.req || {}
  return String(r.headers?.['x-response-format'] || r.query?.format || '').toLowerCase() === 'json'
}

function sendFileJson(res, buffer, contentType, filename) {
  res.json({ success: true, filename, contentType, size: buffer.length, data: buffer.toString('base64') })
}

function sendBinary(res, buffer, contentType, filename) {
  if (wantsJson(res)) return sendFileJson(res, buffer, contentType, filename)
  res.set('Content-Type', contentType)
  res.set('Content-Disposition', `attachment; filename="${filename}"`)
  res.send(buffer)
}

function sendPdf(res, buffer, filename) {
  sendBinary(res, buffer, 'application/pdf', filename)
}

// Wrap an async handler so thrown errors return JSON 500 and temp files clean up.
function isPdf(file) {
  return file && (file.mimetype === 'application/pdf' || file.originalname?.toLowerCase().endsWith('.pdf'))
}

// ── POST /v1/merge ──────────────────────────────────────────────────────────
conversionPost('/merge', apiKeyAuth, upload.array('files', 100), virusScan, async (req, res) => {
  const paths = (req.files || []).map((f) => f.path)
  try {
    // One file is allowed (returned as-is, re-saved) so marketplace testers that
    // can only send a single file still get a valid response.
    if (!req.files || req.files.length < 1) {
      cleanup(paths)
      return res.status(400).json({ error: 'Provide PDF files in the "files" field.', code: 'BAD_INPUT' })
    }
    const merged = await PDFDocument.create()
    for (const f of req.files) {
      if (!isPdf(f)) { cleanup(paths); return res.status(400).json({ error: `Not a PDF: ${f.originalname}`, code: 'BAD_INPUT' }) }
      const src = await PDFDocument.load(fs.readFileSync(f.path), { ignoreEncryption: true })
      const pages = await merged.copyPages(src, src.getPageIndices())
      pages.forEach((p) => merged.addPage(p))
    }
    const out = Buffer.from(await merged.save())
    cleanup(paths)
    await req.meterUsage()
    sendPdf(res, out, 'merged.pdf')
  } catch (err) {
    cleanup(paths)
    console.error('[v1/merge]', err.message)
    res.status(500).json({ error: 'Merge failed. Ensure all files are valid PDFs.', code: 'PROCESSING_ERROR' })
  }
})

// ── POST /v1/rotate ─────────────────────────────────────────────────────────
conversionPost('/rotate', apiKeyAuth, upload.single('file'), virusScan, async (req, res) => {
  const p = req.file?.path
  try {
    if (!isPdf(req.file)) { cleanup([p]); return res.status(400).json({ error: 'Provide a PDF in the "file" field.', code: 'BAD_INPUT' }) }
    let angle = parseInt(req.body.angle, 10)
    if (isNaN(angle)) angle = 90
    const delta = ((angle % 360) + 360) % 360
    const pdf = await PDFDocument.load(fs.readFileSync(p), { ignoreEncryption: true })
    pdf.getPages().forEach((pg) => pg.setRotation(degrees(((pg.getRotation().angle || 0) + delta) % 360)))
    const out = Buffer.from(await pdf.save())
    cleanup([p])
    await req.meterUsage()
    sendPdf(res, out, 'rotated.pdf')
  } catch (err) {
    cleanup([p])
    console.error('[v1/rotate]', err.message)
    res.status(500).json({ error: 'Rotation failed.', code: 'PROCESSING_ERROR' })
  }
})

// ── POST /v1/protect ────────────────────────────────────────────────────────
conversionPost('/protect', apiKeyAuth, upload.single('file'), virusScan, async (req, res) => {
  const p = req.file?.path
  const out = p ? p.replace(/\.pdf$/i, '') + '-enc.pdf' : null
  try {
    if (!isPdf(req.file)) { cleanup([p]); return res.status(400).json({ error: 'Provide a PDF in the "file" field.', code: 'BAD_INPUT' }) }
    // Also accepted as a header, for gateways that send the file as the only body part.
    const password = (req.body.password || req.headers['x-pdf-password'] || '').toString()
    if (!password) { cleanup([p]); return res.status(400).json({ error: 'A "password" field is required.', code: 'BAD_INPUT' }) }
    try {
      await execFileP('qpdf', ['--encrypt', password, password, '256', '--', p, out])
    } catch (e) {
      if (!fs.existsSync(out) || fs.statSync(out).size === 0) throw e
    }
    const buf = fs.readFileSync(out)
    cleanup([p, out])
    await req.meterUsage()
    sendPdf(res, buf, 'protected.pdf')
  } catch (err) {
    cleanup([p, out])
    // execFile errors can include the full command, including the PDF password.
    console.error('[v1/protect]', err.code || 'PROCESSING_ERROR')
    res.status(500).json({ error: 'Could not protect the PDF.', code: 'PROCESSING_ERROR' })
  }
})

// ── POST /v1/compress ───────────────────────────────────────────────────────
// Optional target_kb (5-500000): shrink images until the PDF fits under that
// size. Without it the compression stays lossless (qpdf only).
// Response headers: X-Original-Size, X-Compressed-Size, and with target_kb also
// X-Target-KB, X-Target-Reached (true/false), X-Min-Size-KB (when unreachable).
// Cloudflare cuts requests at 100 s, so the search stops at ~80 s.
function invalidTargetMode(req, target) {
  const mode = req.body?.target_mode
  return mode != null && (mode !== 'best-effort' && (mode !== 'strict' || !target))
}

function missedTarget(res, size) {
  return res.status(422).json({ code: 'TARGET_UNREACHABLE', error: 'Cannot meet this size limit. Increase target_kb or use best-effort mode.', best_size_bytes: size })
}

conversionPost('/compress', apiKeyAuth, upload.single('file'), virusScan, async (req, res) => {
  const p = req.file?.path
  const out = p ? p.replace(/\.pdf$/i, '') + '-min.pdf' : null
  let work = null
  const started = Date.now()
  try {
    if (!isPdf(req.file)) { cleanup([p]); return res.status(400).json({ error: 'Provide a PDF in the "file" field.', code: 'BAD_INPUT' }) }
    const targetKb = parseTargetKb(req)
    if (invalidTargetMode(req, targetKb)) { cleanup([p]); return res.status(400).json({ code: 'BAD_INPUT', error: 'Use best-effort or strict with target_kb.' }) }
    if (Number.isNaN(targetKb)) { cleanup([p]); return res.status(400).json({ error: 'target_kb must be a number between 5 and 500000.', code: 'BAD_INPUT' }) }
    try {
      await execFileP('qpdf', ['--compress-streams=y', '--object-streams=generate', '--recompress-flate', '--compression-level=9', '--linearize', p, out])
    } catch (e) {
      if (!fs.existsSync(out) || fs.statSync(out).size === 0) {
        if (/password|encrypt/i.test(String(e.stderr || e.message))) {
          cleanup([p, out])
          return res.status(422).json({ error: 'The PDF is password-protected.', code: 'ENCRYPTED_PDF' })
        }
        throw e
      }
    }
    // Never return a bigger file than the input.
    const inSize = fs.statSync(p).size
    let best = (fs.existsSync(out) && fs.statSync(out).size > 0 && fs.statSync(out).size < inSize) ? out : p
    let bestSize = fs.statSync(best).size

    if (targetKb) {
      const targetBytes = targetKb * 1024
      res.set('X-Target-KB', String(targetKb))
      let reached = bestSize <= targetBytes
      let minSize = null
      if (!reached) {
        // Ghostscript flattens fillable form fields, so forms stay lossless.
        let hasForm = false
        try {
          const probe = await PDFDocument.load(fs.readFileSync(best), { ignoreEncryption: true, updateMetadata: false })
          hasForm = probe.getForm().getFields().length > 0
        } catch (_) { /* unreadable for pdf-lib: let Ghostscript try */ }
        if (hasForm) {
          minSize = bestSize
        } else {
          work = makeWork()
          const r = await compressPdfToTarget({ path: best, size: bestSize }, work, targetBytes, started + 80000)
          if (r.size < bestSize || (r.reached && r.size <= targetBytes)) { best = r.path; bestSize = r.size }
          reached = bestSize <= targetBytes
          minSize = reached ? null : (r.minSize || bestSize)
        }
      }
      res.set('X-Target-Reached', String(reached))
      if (minSize) res.set('X-Min-Size-KB', String(Math.ceil(minSize / 1024)))
    }

    const buf = fs.readFileSync(best)
    cleanup([p, out])
    if (work) rmrf(work)
    res.set('X-Original-Size', String(inSize))
    res.set('X-Compressed-Size', String(buf.length))
    res.set('Access-Control-Expose-Headers', 'X-Request-Id, X-Original-Size, X-Compressed-Size, X-Target-KB, X-Target-Reached, X-Min-Size-KB')
    if (req.body?.target_mode === 'strict' && buf.length > targetKb * 1024) return missedTarget(res, buf.length)
    await req.meterUsage()
    sendPdf(res, buf, 'compressed.pdf')
  } catch (err) {
    cleanup([p, out])
    if (work) rmrf(work)
    console.error('[v1/compress]', err.message)
    res.status(500).json({ error: 'Compression failed.', code: 'PROCESSING_ERROR' })
  }
})

// ── POST /v1/compress-image ─────────────────────────────────────────────────
// JPG / PNG / WebP in, same format out. target_kb (5-500000) → the sharpest
// image under that size (quality first, then pixel size). Without it: quality
// (10-95, default 75), and never a bigger file than the input.
const IMAGE_FMT = { 'image/jpeg': 'jpeg', 'image/jpg': 'jpeg', 'image/pjpeg': 'jpeg', 'image/png': 'png', 'image/webp': 'webp' }
const IMAGE_EXT = { jpeg: 'jpg', png: 'png', webp: 'webp' }
const IMAGE_MIME = { jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp' }

conversionPost('/compress-image', apiKeyAuth, upload.single('file'), virusScan, async (req, res) => {
  const p = req.file?.path
  const started = Date.now()
  try {
    if (!req.file) return res.status(400).json({ error: 'Provide an image in the "file" field.', code: 'BAD_INPUT' })
    const input = fs.readFileSync(p)
    cleanup([p])
    // Trust the bytes, not the upload's Content-Type.
    let meta
    try { meta = await sharp(input).metadata() } catch (_) { meta = null }
    const fmt = meta && { jpeg: 'jpeg', png: 'png', webp: 'webp' }[meta.format]
    if (!fmt) return res.status(400).json({ error: 'Supported images: JPG, PNG, WebP.', code: 'BAD_INPUT' })

    const targetKb = parseTargetKb(req)
    if (invalidTargetMode(req, targetKb)) return res.status(400).json({ code: 'BAD_INPUT', error: 'Use best-effort or strict with target_kb.' })
    if (Number.isNaN(targetKb)) return res.status(400).json({ error: 'target_kb must be a number between 5 and 500000.', code: 'BAD_INPUT' })

    let out
    if (targetKb) {
      const targetBytes = targetKb * 1024
      if (input.length <= targetBytes) {
        out = { buffer: input, reached: true, width: meta.width, height: meta.height }
      } else {
        out = await compressImageToTarget(input, fmt, targetBytes, started + 80000)
      }
      res.set('X-Target-KB', String(targetKb))
      res.set('X-Target-Reached', String(out.reached))
    } else {
      const q = Math.round(Number(req.body?.quality ?? req.query?.quality ?? 75))
      if (!Number.isFinite(q) || q < 10 || q > 95) return res.status(400).json({ error: 'quality must be between 10 and 95.', code: 'BAD_INPUT' })
      out = await compressImageQuality(input, fmt, q)
      if (out.buffer.length >= input.length) out = { buffer: input, width: meta.width, height: meta.height }
    }

    res.set('X-Original-Size', String(input.length))
    res.set('X-Compressed-Size', String(out.buffer.length))
    if (out.width) res.set('X-Image-Width', String(out.width))
    if (out.height) res.set('X-Image-Height', String(out.height))
    res.set('Access-Control-Expose-Headers', 'X-Request-Id, X-Original-Size, X-Compressed-Size, X-Target-KB, X-Target-Reached, X-Image-Width, X-Image-Height')
    if (req.body?.target_mode === 'strict' && out.buffer.length > targetKb * 1024) return missedTarget(res, out.buffer.length)
    await req.meterUsage()
    sendBinary(res, out.buffer, IMAGE_MIME[fmt], `compressed.${IMAGE_EXT[fmt]}`)
  } catch (err) {
    cleanup([p])
    console.error('[v1/compress-image]', err.message)
    res.status(500).json({ error: 'Compression failed.', code: 'PROCESSING_ERROR' })
  }
})

// ── Shared helpers for the conversion endpoints ─────────────────────────────
const archiver = require('archiver')

const { getGhostscriptPath } = require('../services/pdf')
function getLibreOfficePath() {
  const c = ['/usr/bin/soffice', '/usr/bin/libreoffice', '/Applications/LibreOffice.app/Contents/MacOS/soffice',
    'C:\\Program Files\\LibreOffice\\program\\soffice.exe']
  for (const p of c) { try { if (fs.existsSync(p)) return p } catch (_) {} }
  return 'soffice'
}
function makeWork() {
  const d = path.join(TMP_DIR, Date.now() + '-' + crypto.randomBytes(6).toString('hex'))
  fs.mkdirSync(d, { recursive: true })
  return d
}
function rmrf(d) { try { fs.rmSync(d, { recursive: true, force: true }) } catch (_) {} }

function sendZip(res, dir, files, zipName) {
  const arch = archiver('zip', { zlib: { level: 9 } })
  if (wantsJson(res)) {
    const chunks = []
    arch.on('data', (c) => chunks.push(c))
    arch.on('end', () => sendFileJson(res, Buffer.concat(chunks), 'application/zip', zipName))
    arch.on('error', () => { if (!res.headersSent) res.status(500).json({ error: 'Packaging failed.', code: 'PROCESSING_ERROR' }) })
  } else {
    res.set('Content-Type', 'application/zip')
    res.set('Content-Disposition', `attachment; filename="${zipName}"`)
    arch.on('error', () => res.destroy())
    arch.pipe(res)
  }
  for (const f of files) arch.file(path.join(dir, f), { name: f })
  arch.finalize()
}

// "1,3,5-7" → [1,3,5,6,7] (1-based, clamped to 1..total)
function parsePages(str, total) {
  const out = new Set()
  for (const part of String(str).split(',')) {
    const s = part.trim(); if (!s) continue
    const m = s.match(/^(\d+)\s*-\s*(\d+)$/)
    if (m) {
      const a = Math.max(1, Math.min(+m[1], +m[2]))
      const b = Math.min(total, Math.max(+m[1], +m[2]))
      for (let i = a; i <= b; i++) out.add(i)
    }
    else if (/^\d+$/.test(s)) { const n = +s; if (n >= 1 && n <= total) out.add(n) }
  }
  return [...out].sort((a, b) => a - b)
}

// Run a LibreOffice headless conversion with a per-request profile (avoids
// lock conflicts under concurrency). Output lands in outDir as <base>.<target>.
async function runLO(input, target, outDir) {
  const profile = require('node:url').pathToFileURL(path.join(outDir, 'lo_profile')).href
  await execFileP(getLibreOfficePath(),
    ['--headless', `-env:UserInstallation=${profile}`, '--convert-to', target, '--outdir', outDir, input],
    { timeout: 180000, maxBuffer: 100 * 1024 * 1024 })
}

// ── POST /v1/split ──────────────────────────────────────────────────────────
// No "pages" field → ZIP with one PDF per page. With "pages" (e.g. 1,3,5-7) →
// a single PDF containing just those pages.
conversionPost('/split', apiKeyAuth, upload.single('file'), virusScan, async (req, res) => {
  const p = req.file?.path
  const work = makeWork()
  try {
    if (!isPdf(req.file)) { cleanup([p]); rmrf(work); return res.status(400).json({ error: 'Provide a PDF in the "file" field.', code: 'BAD_INPUT' }) }
    const src = await PDFDocument.load(fs.readFileSync(p), { ignoreEncryption: true })
    const total = src.getPageCount()

    // RapidAPI/clients sometimes send optional fields as the literal string
    // "undefined"/"null" — treat those (and blanks) as "not provided".
    const pagesRaw = req.body.pages
    const pagesParam = pagesRaw && !['undefined', 'null', ''].includes(String(pagesRaw).trim()) ? pagesRaw : null
    if (pagesParam) {
      const subset = parsePages(pagesParam, total)
      if (!subset.length) { cleanup([p]); rmrf(work); return res.status(400).json({ error: 'No valid pages in "pages" range.', code: 'BAD_INPUT' }) }
      const out = await PDFDocument.create()
      const copied = await out.copyPages(src, subset.map((n) => n - 1))
      copied.forEach((pg) => out.addPage(pg))
      const buf = Buffer.from(await out.save())
      cleanup([p]); rmrf(work)
      await req.meterUsage()
      return sendPdf(res, buf, 'split.pdf')
    }

    const names = []
    for (let i = 0; i < total; i++) {
      const out = await PDFDocument.create()
      const [pg] = await out.copyPages(src, [i]); out.addPage(pg)
      const name = `page-${i + 1}.pdf`
      fs.writeFileSync(path.join(work, name), await out.save()); names.push(name)
    }
    cleanup([p])
    await req.meterUsage()
    res.on('close', () => rmrf(work))
    sendZip(res, work, names, 'split-pages.zip')
  } catch (err) {
    cleanup([p]); rmrf(work)
    console.error('[v1/split]', err.message)
    res.status(500).json({ error: 'Split failed.', code: 'PROCESSING_ERROR' })
  }
})

// ── POST /v1/jpg-to-pdf  &  /v1/png-to-pdf ──────────────────────────────────
// Both accept multiple images in "files" and produce one PDF (one image/page).
async function imagesToPdf(req, res) {
  const paths = (req.files || []).map((f) => f.path)
  try {
    if (!req.files || !req.files.length) { cleanup(paths); return res.status(400).json({ error: 'Provide image(s) in the "files" field.', code: 'BAD_INPUT' }) }
    const pdf = await PDFDocument.create()
    for (const f of req.files) {
      // Normalise via sharp → PNG (handles any JPG/PNG/WebP reliably; avoids
      // pdf-lib's strict JPEG parser). Then embed.
      let pngBuf
      try { pngBuf = await sharp(f.path).png().toBuffer() }
      catch (_) { cleanup(paths); return res.status(400).json({ error: `Unsupported or corrupt image: ${f.originalname}`, code: 'BAD_INPUT' }) }
      const img = await pdf.embedPng(pngBuf)
      const page = pdf.addPage([img.width, img.height])
      page.drawImage(img, { x: 0, y: 0, width: img.width, height: img.height })
    }
    const buf = Buffer.from(await pdf.save())
    cleanup(paths)
    await req.meterUsage()
    sendPdf(res, buf, 'images.pdf')
  } catch (err) {
    cleanup(paths)
    console.error('[v1/img2pdf]', err.message)
    res.status(500).json({ error: 'Conversion failed.', code: 'PROCESSING_ERROR' })
  }
}
conversionPost('/jpg-to-pdf', apiKeyAuth, upload.array('files', 100), virusScan, imagesToPdf)
conversionPost('/png-to-pdf', apiKeyAuth, upload.array('files', 100), virusScan, imagesToPdf)

// ── POST /v1/pdf-to-jpg  &  /v1/pdf-to-png ──────────────────────────────────
// Renders each page to an image via Ghostscript, returns a ZIP. Optional
// "quality" = standard (150 dpi) | high (300) | maximum (600).
function pdfToImages(device, ext) {
  return async (req, res) => {
    const p = req.file?.path
    const work = makeWork()
    try {
      if (!isPdf(req.file)) { cleanup([p]); rmrf(work); return res.status(400).json({ error: 'Provide a PDF in the "file" field.', code: 'BAD_INPUT' }) }
      let dpi = 150
      if (req.body.quality === 'high') dpi = 300
      if (req.body.quality === 'maximum') dpi = 600
      const pattern = path.join(work, `page-%d.${ext}`)
      const args = ['-dNOPAUSE', '-dBATCH', '-dSAFER', `-sDEVICE=${device}`,
        ...(device === 'jpeg' ? ['-dJPEGQ=95'] : []), `-r${dpi}`, `-sOutputFile=${pattern}`, p]
      await execFileP(getGhostscriptPath(), args, { timeout: 180000, maxBuffer: 100 * 1024 * 1024 })
      const names = fs.readdirSync(work)
        .filter((f) => f.endsWith('.' + ext))
        .sort((a, b) => (parseInt(a.match(/-(\d+)\./)?.[1] || '0') - parseInt(b.match(/-(\d+)\./)?.[1] || '0')))
      if (!names.length) throw new Error('no output produced')
      cleanup([p])
      await req.meterUsage()
      res.on('close', () => rmrf(work))
      sendZip(res, work, names, `pdf-to-${ext}.zip`)
    } catch (err) {
      cleanup([p]); rmrf(work)
      console.error('[v1/pdf2img]', err.message)
      res.status(500).json({ error: 'Conversion failed.', code: 'PROCESSING_ERROR' })
    }
  }
}
conversionPost('/pdf-to-jpg', apiKeyAuth, upload.single('file'), virusScan, pdfToImages('jpeg', 'jpg'))
conversionPost('/pdf-to-png', apiKeyAuth, upload.single('file'), virusScan, pdfToImages('png16m', 'png'))

// ── POST /v1/word-to-pdf ────────────────────────────────────────────────────
conversionPost('/word-to-pdf', apiKeyAuth, upload.single('file'), virusScan, async (req, res) => {
  const p = req.file?.path
  const work = makeWork()
  try {
    const ext = (path.extname(req.file?.originalname || '') || '').toLowerCase()
    if (!['.doc', '.docx', '.odt', '.rtf'].includes(ext)) { cleanup([p]); rmrf(work); return res.status(400).json({ error: 'Provide a Word document (.doc, .docx, .odt, .rtf) in "file".', code: 'BAD_INPUT' }) }
    await runLO(p, 'pdf', work)
    const out = fs.readdirSync(work).find((f) => f.toLowerCase().endsWith('.pdf'))
    if (!out) throw new Error('no output')
    const buf = fs.readFileSync(path.join(work, out))
    cleanup([p]); rmrf(work)
    await req.meterUsage()
    sendPdf(res, buf, 'converted.pdf')
  } catch (err) {
    cleanup([p]); rmrf(work)
    console.error('[v1/word2pdf]', err.message)
    res.status(500).json({ error: 'Conversion failed. Ensure the file is a valid Word document.', code: 'PROCESSING_ERROR' })
  }
})

// ── POST /v1/pdf-to-word ────────────────────────────────────────────────────
// Primary: Python pdf2docx (best layout). Fallback: LibreOffice. Mirrors the
// website route — LO alone is unreliable for PDF→DOCX.
conversionPost('/pdf-to-word', apiKeyAuth, upload.single('file'), virusScan, async (req, res) => {
  const p = req.file?.path
  const work = makeWork()
  const outDocx = path.join(work, 'out.docx')
  try {
    if (!isPdf(req.file)) { cleanup([p]); rmrf(work); return res.status(400).json({ error: 'Provide a PDF in the "file" field.', code: 'BAD_INPUT' }) }

    const SCRIPT = path.join(__dirname, '..', 'pdf_to_word_converter.py')
    const PYBIN = process.env.PYTHON_BIN || (process.platform === 'win32' ? 'python' : 'python3')
    let ok = false

    if (fs.existsSync(SCRIPT)) {
      try {
        await execFileP(PYBIN, [SCRIPT, p, outDocx], { timeout: 300000, maxBuffer: 100 * 1024 * 1024 })
        if (fs.existsSync(outDocx) && fs.statSync(outDocx).size > 1000) ok = true
      } catch (e) { console.warn('[v1/pdf2word] python failed:', e.message) }
    }

    if (!ok) {
      // LibreOffice fallback — output named after the input's temp basename.
      await runLO(p, 'docx', work)
      const f = fs.readdirSync(work).find((x) => x.toLowerCase().endsWith('.docx'))
      if (f) {
        const fp = path.join(work, f)
        if (fp !== outDocx) fs.renameSync(fp, outDocx)
        ok = fs.existsSync(outDocx) && fs.statSync(outDocx).size > 0
      }
    }

    if (!ok) throw new Error('conversion produced no output')
    const buf = fs.readFileSync(outDocx)
    cleanup([p]); rmrf(work)
    await req.meterUsage()
    sendBinary(res, buf, 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'converted.docx')
  } catch (err) {
    cleanup([p]); rmrf(work)
    console.error('[v1/pdf2word]', err.message)
    res.status(500).json({ error: 'Conversion failed.', code: 'PROCESSING_ERROR' })
  }
})

for (const operation of ['html-to-pdf', 'pdf-to-excel', 'ocr-pdf', 'pdf-to-text', 'resize-image', 'watermark-pdf',
  ...require('./documentOperations').additions]) {
  conversionPost('/' + operation, apiKeyAuth, upload.single('file'), virusScan, async (req, res) => {
    let work
    try {
      work = makeWork()
      const result = await require('./documentOperations').convert(operation, req.file, req.body || {}, work, runLO)
      if (!result[0].length) throw new Error('Empty output')
      await req.meterUsage()
      sendBinary(res, ...result)
    } catch (error) {
      if (error.code === 'BAD_INPUT') return res.status(400).json({ code: 'BAD_INPUT', error: error.message })
      console.error('[v1/' + operation + ']', error.code || error.name)
      res.status(500).json({ error: 'Conversion failed.', code: 'PROCESSING_ERROR' })
    } finally {
      if (req.file) cleanup([req.file.path])
      if (work) rmrf(work)
    }
  })
}

const workflows = require('./workflows')
// Keep the canonical queue route, permissions and pricing for saved runs.
router.post('/workflows/:workflowId/run', (req, res, next) => {
  req.savedWorkflowId = req.params.workflowId
  req.url = '/workflows' + (req.url.includes('?') ? req.url.slice(req.url.indexOf('?')) : '')
  next()
})
conversionPost('/workflows', workflows.parse, apiKeyAuth, upload.single('file'), virusScan, workflows.prepare,
  workflows.runner(handlers, makeWork, sendBinary))

require('./batches').register(router, submissions, jobs)
module.exports = { router }
