// api/targetCompress.js
// "Compress to N KB" for the public API (/v1/compress?target_kb=, /v1/compress-image).
// Same approach as the website tools (server.js compress-pdf target search and
// compress-image compressToTargetSize), trimmed to fit one API request:
// Cloudflare drops a request after 100 s, so every search stops at a deadline
// and returns the best file found so far.

const fs = require('fs')
const path = require('path')
const util = require('util')
const { execFile } = require('child_process')
const execFileP = util.promisify(execFile)
const sharp = require('sharp')

function gsPath() {
  for (const p of ['/usr/bin/gs', '/usr/local/bin/gs', '/opt/homebrew/bin/gs']) {
    try { if (fs.existsSync(p)) return p } catch (_) {}
  }
  return process.platform === 'win32' ? 'gswin64c' : 'gs'
}

function sizeOf(p) {
  try { const s = fs.statSync(p).size; return s > 0 ? s : 0 } catch (_) { return 0 }
}

// q in [0,1] → Ghostscript settings (same mapping as the website's qualityAt).
function gsArgs(input, output, q) {
  const dpi = Math.round(30 + q * 270)
  const mono = Math.round(72 + q * 228)
  const jpegQ = Math.round(10 + q * 85)
  // pdfwrite ignores -dJPEGQuality; the QFactor in the image dicts is the real knob.
  const qFactor = (0.05 + ((100 - jpegQ) / 90) * 2.0).toFixed(3)
  return [
    '-sDEVICE=pdfwrite', '-dCompatibilityLevel=1.4', '-dPDFSETTINGS=/screen',
    '-dNOPAUSE', '-dQUIET', '-dBATCH', '-dSAFER',
    '-dDownsampleColorImages=true', '-dColorImageDownsampleType=/Bicubic',
    `-dColorImageResolution=${dpi}`, '-dColorImageDownsampleThreshold=1.0',
    '-dDownsampleGrayImages=true', '-dGrayImageDownsampleType=/Bicubic',
    `-dGrayImageResolution=${dpi}`, '-dGrayImageDownsampleThreshold=1.0',
    '-dDownsampleMonoImages=true', '-dMonoImageDownsampleType=/Subsample',
    `-dMonoImageResolution=${mono}`, '-dAutoRotatePages=/None',
    '-dCompressPages=true', '-dUseFlateCompression=true',
    '-dDetectDuplicateImages=true', '-dCompressFonts=true', '-dSubsetFonts=true',
    '-dEmbedAllFonts=false', '-dOptimize=true', '-dPreserveHalftoneInfo=false',
    '-dConvertCMYKImagesToRGB=true', '-dAutoFilterColorImages=false',
    '-dAutoFilterGrayImages=false', '-dColorImageFilter=/DCTEncode',
    '-dGrayImageFilter=/DCTEncode', '-dPassThroughJPEGImages=false',
    '-dDoThumbnails=false',
    `-sOutputFile=${output}`,
    '-c', `<< /ColorImageDict << /QFactor ${qFactor} /Blend 1 /HSamples [1 1 1 1] /VSamples [1 1 1 1] >> /GrayImageDict << /QFactor ${qFactor} /Blend 1 /HSamples [1 1 1 1] /VSamples [1 1 1 1] >> >> setdistillerparams`,
    '-f', input,
  ]
}

// Biggest PDF that still fits under targetBytes.
// start: { path, size } = the lossless result (already > target).
// Returns { path, size, reached, minSize } — minSize is set when the target
// cannot be reached (text and fonts do not shrink); the smallest file is returned then.
async function compressPdfToTarget(start, workDir, targetBytes, deadline) {
  const timeLeft = () => deadline - Date.now()
  const cache = new Map()
  let n = 0
  const tryQ = async (q) => {
    q = Math.round(q * 1000) / 1000
    if (cache.has(q)) return cache.get(q)
    if (timeLeft() < 6000) return undefined
    const gsOut = path.join(workDir, `t${n}-gs.pdf`)
    const qOut = path.join(workDir, `t${n}-q.pdf`)
    n++
    let res = null
    try {
      await execFileP(gsPath(), gsArgs(start.path, gsOut, q), { timeout: Math.max(5000, timeLeft() - 3000), maxBuffer: 50 * 1024 * 1024 })
      try {
        await execFileP('qpdf', ['--compress-streams=y', '--object-streams=generate', '--recompress-flate', '--compression-level=9', gsOut, qOut], { timeout: 30000 })
      } catch (_) { /* qpdf exit 3 = warnings, file still written */ }
      const a = sizeOf(qOut), b = sizeOf(gsOut)
      if (a && (!b || a <= b)) res = { path: qOut, size: a }
      else if (b) res = { path: gsOut, size: b }
    } catch (e) {
      console.error('[v1/compress target] gs', q, e.message.slice(0, 80))
    }
    cache.set(q, res)
    return res
  }

  let best = null
  let smallest = start
  const consider = (r) => {
    if (!r) return
    if (r.size < smallest.size) smallest = r
    if (r.size <= targetBytes && (!best || r.size > best.size)) best = r
  }

  const [top, bottom] = await Promise.all([tryQ(1), tryQ(0)])
  consider(top); consider(bottom)
  if (top && top.size <= targetBytes) return { ...top, reached: true, minSize: null }
  if (!bottom || bottom.size > targetBytes) {
    return { ...smallest, reached: smallest.size <= targetBytes, minSize: smallest.size }
  }

  // Fits at q=0, not at q=1: bisect, stop within 3% of the target.
  let lo = 0, hi = 1
  for (let i = 0; i < 6 && best.size < targetBytes * 0.97 && hi - lo > 0.01; i++) {
    const mid = (lo + hi) / 2
    const r = await tryQ(mid)
    if (r === undefined) break // out of time
    consider(r)
    if (r && r.size <= targetBytes) lo = mid
    else hi = mid
  }
  return { ...best, reached: true, minSize: null }
}

function encode(pipeline, fmt, q) {
  if (fmt === 'png') {
    const colours = Math.max(8, Math.min(256, Math.round(256 * q / 90)))
    return pipeline.png({ palette: true, quality: Math.max(10, q), colours, effort: 2, compressionLevel: 6 }).toBuffer()
  }
  if (fmt === 'webp') return pipeline.webp({ quality: q, effort: 4, smartSubsample: true }).toBuffer()
  return pipeline.jpeg({ quality: q, progressive: true, mozjpeg: true, chromaSubsampling: q >= 75 ? '4:4:4' : '4:2:0' }).toBuffer()
}

// Image under targetBytes, keeping it sharp: first lower the quality a little,
// then make it smaller in pixels (forms want a clean small photo, not a blocky big one).
// Returns { buffer, reached, width, height }.
async function compressImageToTarget(input, fmt, targetBytes, deadline) {
  const meta = await sharp(input).rotate().metadata()
  const fullDim = Math.min(Math.max(meta.width || 0, meta.height || 0) || 4096, 4096)
  const { data, info } = await sharp(input).rotate()
    .resize(fullDim, fullDim, { fit: 'inside', withoutEnlargement: true })
    .raw().toBuffer({ resolveWithObject: true })
  const raw = { raw: { width: info.width, height: info.height, channels: info.channels } }
  const at = (dim) => {
    let p = sharp(data, raw)
    if (dim < Math.max(info.width, info.height)) p = p.resize(dim, dim, { fit: 'inside', withoutEnlargement: true })
    return p
  }
  const outOfTime = () => Date.now() > deadline
  const tryQ = async (q, dim) => ({ buf: await encode(at(dim), fmt, q), q, dim })

  const Q_ANCHOR = 72, QMAX = 92, DIM_MIN = 160
  const searchQuality = async (dim, lo, hi) => {
    let best = null
    for (let i = 0; i < 6 && lo <= hi && !outOfTime(); i++) {
      const mid = Math.round((lo + hi) / 2)
      const c = await tryQ(mid, dim)
      if (c.buf.length <= targetBytes) { if (!best || c.buf.length > best.buf.length) best = c; lo = mid + 1 }
      else hi = mid - 1
    }
    return best
  }
  const raise = async (dim, fallback) =>
    fmt === 'png' ? fallback : ((await searchQuality(dim, Q_ANCHOR + 1, QMAX)) || fallback)

  let result = null
  const atFull = await tryQ(Q_ANCHOR, fullDim)
  if (atFull.buf.length <= targetBytes) {
    result = await raise(fullDim, atFull)
  } else {
    // Largest pixel size that fits at good quality (size grows ~ dim²).
    let lo = DIM_MIN, hi = fullDim, loSize = 0, hiSize = atFull.buf.length, fit = null
    for (let i = 0; i < 7 && hi - lo > Math.max(4, hi * 0.02) && !outOfTime(); i++) {
      const aim = targetBytes * 0.97
      let g = loSize > 0 && hiSize > loSize
        ? Math.exp(Math.log(lo) + (Math.log(hi) - Math.log(lo)) * Math.log(aim / loSize) / Math.log(hiSize / loSize))
        : hi * Math.sqrt(aim / hiSize)
      g = Math.round(Math.min(hi - Math.max(2, (hi - lo) * 0.1), Math.max(lo + Math.max(2, (hi - lo) * 0.1), g)))
      const c = await tryQ(Q_ANCHOR, g)
      if (c.buf.length <= targetBytes) {
        fit = c; lo = g; loSize = c.buf.length
        if (c.buf.length >= targetBytes * (fmt === 'png' ? 0.95 : 0.92)) break
      } else { hi = g; hiSize = c.buf.length }
    }
    if (fit) result = await raise(fit.dim, fit)
    else {
      // Tiny targets (e.g. 10 KB): accept lower quality at a small size.
      let dim = DIM_MIN
      result = await searchQuality(dim, 10, Q_ANCHOR - 1)
      while (!result && dim > 48 && !outOfTime()) {
        dim = Math.round(dim * 0.75)
        result = await searchQuality(dim, 10, Q_ANCHOR - 1)
      }
      if (!result) result = await tryQ(10, dim)
    }
  }
  const outMeta = await sharp(result.buf).metadata()
  return { buffer: result.buf, reached: result.buf.length <= targetBytes, width: outMeta.width, height: outMeta.height }
}

// Plain quality compression (no target): one encode, never bigger than the input.
async function compressImageQuality(input, fmt, q) {
  const buf = await encode(sharp(input).rotate(), fmt, q)
  const meta = await sharp(buf).metadata()
  return { buffer: buf, width: meta.width, height: meta.height }
}

// target_kb from form field or query string; null when absent, NaN when invalid.
function parseTargetKb(req) {
  const raw = req.body?.target_kb ?? req.query?.target_kb
  if (raw === undefined || raw === null || String(raw).trim() === '') return null
  const n = Number(String(raw).trim())
  if (!Number.isFinite(n) || n < 5 || n > 500000) return NaN
  return Math.round(n)
}

module.exports = { compressPdfToTarget, compressImageToTarget, compressImageQuality, parseTargetKb }
