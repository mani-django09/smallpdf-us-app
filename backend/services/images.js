const path = require('path')
const sharp = require('sharp')
const fs = require('fs')
const heicConvert = require('heic-convert')

// HEIC → JPG/PNG for the heic-to-* tools.
//  • heic-decode gives raw RGBA (2–3× faster than heic-convert's own encoder:
//    48 MP photo 2.8 s → 1.1 s for JPG, 5.0 s → 1.7 s for PNG).
//  • Files named .heic that are really JPEG/PNG/AVIF/WebP (iPhone "share" often
//    converts to JPEG but keeps the .HEIC name) go through sharp instead —
//    they used to fail with "not a valid HEIC image".
//  • Rotation/filter picked on the preview page are applied HERE: browsers other
//    than Safari can't decode HEIC, so baking them client-side failed in Chrome.
//  • JPG output gets a white background (transparent HEIC came out black).
// Returns null when the file can't be decoded at all.
const heicDecode = require("heic-decode")
// Two decoder threads (the VPS has 2 cores): see heic-worker.js. Falls back
// to decoding here if a worker can't be started.
const HEIC_WORKERS = 2, HEIC_DECODE_TIMEOUT_MS = 60000
const heicPool = []
let heicTaskId = 0
function heicWorker(slot) {
  const { Worker } = require("worker_threads")
  const w = new Worker(path.join(__dirname, "..", "heic-worker.js"))
  const entry = { w, busy: 0, tasks: new Map() }
  const failAll = (err) => {
    for (const t of entry.tasks.values()) { clearTimeout(t.timer); t.reject(err) }
    entry.tasks.clear()
    if (heicPool[slot] === entry) heicPool[slot] = null
  }
  w.on("message", (m) => {
    const t = entry.tasks.get(m.id)
    if (!t) return
    entry.tasks.delete(m.id); clearTimeout(t.timer); entry.busy--
    if (m.error) t.reject(new Error(m.error))
    else t.resolve({ width: m.width, height: m.height, data: m.data })
  })
  w.on("error", failAll)
  w.on("exit", () => failAll(new Error("HEIC worker exited")))
  w.unref()
  return entry
}
function heicDecodeInWorker(buf) {
  let entry
  try {
    for (let i = 0; i < HEIC_WORKERS; i++) if (!heicPool[i]) heicPool[i] = heicWorker(i)
    entry = heicPool.reduce((a, b) => (b.busy < a.busy ? b : a))
  } catch (e) {
    console.warn("HEIC worker unavailable, decoding on the main thread:", e.message)
    return heicDecode({ buffer: buf })
  }
  return new Promise((resolve, reject) => {
    const id = ++heicTaskId
    const timer = setTimeout(() => {
      // A hung decode: drop this worker (its other tasks fail too) and start fresh next time.
      entry.w.terminate().catch(() => {})
    }, HEIC_DECODE_TIMEOUT_MS)
    entry.tasks.set(id, { resolve, reject, timer }); entry.busy++
    entry.w.postMessage({ id, buf })
  })
}
// Run fn over items, at most `limit` at a time; results keep the input order.
async function mapLimit(items, limit, fn) {
  const out = new Array(items.length)
  let next = 0
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) { const i = next++; out[i] = await fn(items[i], i) }
  }))
  return out
}
const SEPIA = [[0.393, 0.769, 0.189], [0.349, 0.686, 0.168], [0.272, 0.534, 0.131]]
const blendMatrix = (m, k) => m.map((row, i) => row.map((v, j) => k * v + (1 - k) * (i === j ? 1 : 0)))
async function convertHeicImage(buf, format, transform = {}) {
  let p = null, rgba = null
  try {
    const img = await heicDecodeInWorker(buf)
    rgba = Buffer.from(img.data.buffer, img.data.byteOffset, img.data.byteLength)
    p = sharp(rgba, { raw: { width: img.width, height: img.height, channels: 4 } })
  } catch (_) {
    try {
      await sharp(buf).stats() // full decode - rejects corrupt/truncated data
      p = sharp(buf).rotate() // honour EXIF orientation of real JPEGs
    } catch (_) { return null }
  }
  const rot = ((Math.round((Number(transform.rotation) || 0) / 90) * 90) % 360 + 360) % 360
  if (rot) p = p.rotate(rot)
  // Must match IMAGE_FILTERS in frontend/lib/imageEdit.js
  switch (transform.filterId) {
    case "grayscale": p = p.grayscale(); break
    case "sepia": p = p.recomb(blendMatrix(SEPIA, 0.85)); break
    case "bright": p = p.modulate({ brightness: 1.25 }); break
    case "contrast": p = p.linear(1.3, -0.3 * 128); break
    case "warm": p = p.modulate({ saturation: 1.4 }).recomb(blendMatrix(SEPIA, 0.2)); break
    case "cool": p = p.modulate({ saturation: 1.15, hue: -12 }); break
    case "invert": p = p.negate({ alpha: false }); break
  }
  if (format === "jpeg") return p.flatten({ background: "#ffffff" }).jpeg({ quality: 92 }).toBuffer()
  // PNG: keep transparency only when the photo actually has some (smaller
  // files). Check the decoded pixels directly (~30 ms for 12 MP): encoding,
  // re-decoding for stats() and encoding again cost ~2.5 s per photo.
  if (rgba) {
    let opaque = true
    for (let i = 3; i < rgba.length; i += 4) if (rgba[i] !== 255) { opaque = false; break }
    return (opaque ? p.removeAlpha() : p).png().toBuffer()
  }
  const out = await p.png().toBuffer()
  try {
    if ((await sharp(out).stats()).isOpaque) return sharp(out).removeAlpha().png().toBuffer()
  } catch (_) {}
  return out
}

// Decode an uploaded photo for PDFKit (which only reads baseline JPEG/PNG).
// Handles: iPhone HEIC saved/renamed as .jpg (sharp's prebuilt libvips can't
// decode HEVC → heic-convert), WebP/AVIF inside a .jpg, EXIF orientation, and
// corrupt/truncated files (→ null, caller skips the file).
async function prepareImageForPdf(filePath) {
  let buf = fs.readFileSync(filePath)
  let meta = null
  try { meta = await sharp(buf).metadata() } catch (_) {}
  if (!meta || meta.format === "heif") {
    try {
      buf = Buffer.from(await heicConvert({ buffer: buf, format: "JPEG", quality: 0.92 }))
      meta = await sharp(buf).metadata()
    } catch (_) { if (!meta) return null /* AVIF etc.: sharp can still decode */ }
  }
  if (!meta.width || !meta.height) return null
  try {
    const needsReencode = !["jpeg", "png"].includes(meta.format) || (meta.orientation && meta.orientation > 1)
    if (!needsReencode) {
      await sharp(buf).stats() // full decode: rejects truncated/corrupt data up front
      return { source: buf, width: meta.width, height: meta.height }
    }
    const out = await sharp(buf).rotate().jpeg({ quality: 95 }).toBuffer()
    const m2 = await sharp(out).metadata()
    return { source: out, width: m2.width, height: m2.height }
  } catch (_) { return null }
}

// compress-image: anything over BIG_IMAGE_MAX_PIXELS is downscaled before compressing;
// BIG_IMAGE_PIXEL_CAP is the hard ceiling (≈32k×32k) so a decompression bomb can't take the box down.
const BIG_IMAGE_MAX_PIXELS = 100e6
const BIG_IMAGE_PIXEL_CAP = 1e9

// Returns { code, message } when the upload itself is unusable, otherwise null.
function describeBadImage(file, error) {
  if (!file.size) {
    return { code: "EMPTY_FILE", message: `"${file.originalname}" is empty (0 KB). If it is stored in iCloud or Google Drive, download it to your device first, then upload it again.` }
  }
  if (!/unsupported image format/i.test(error.message || "")) return null
  const head = Buffer.alloc(4)
  try {
    const fd = fs.openSync(file.path, "r")
    try { fs.readSync(fd, head, 0, 4, 0) } finally { fs.closeSync(fd) }
  } catch { return null }
  if (head.toString("latin1") === "PK\x03\x04") {
    return { code: "ZIP_NOT_IMAGE", message: `"${file.originalname}" is actually a ZIP file, not an image. Extract (unzip) it first, then upload the photo inside.` }
  }
  return { code: "INVALID_IMAGE", message: `"${file.originalname}" is not a valid image file. It may be damaged or renamed. Please upload a JPG, PNG or WebP image.` }
}

module.exports = {
  mapLimit, convertHeicImage, prepareImageForPdf, BIG_IMAGE_MAX_PIXELS,
  BIG_IMAGE_PIXEL_CAP, describeBadImage,
}
