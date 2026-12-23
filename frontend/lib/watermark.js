import { loadWriter } from './signPdf'

// Tab-local state shared by the three routes. No document bytes in URLs or storage.
export const watermark = {
  file: null, elapsed: null, result: null, options: null, page: 1,
  reset() { Object.assign(this, { file: null, elapsed: null, result: null, options: null, page: 1 }) },
}

export function pageSet(value, total) {
  if (!value.trim()) return new Set(Array.from({ length: total }, (_, i) => i + 1))
  const pages = new Set()
  for (const part of value.split(',')) {
    const match = /^\s*(\d+)(?:\s*[-–]\s*(\d+))?\s*$/.exec(part)
    if (!match) return null
    const start = Number(match[1]), end = Number(match[2] ?? start)
    if (start < 1 || start > end || end > total) return null
    for (let i = start; i <= end; i++) pages.add(i)
  }
  return pages
}

export async function readLogo(file) {
  if (!['image/jpeg', 'image/png'].includes(file.type) || file.size > 10 * 1024 * 1024) throw new Error('logo')
  const image = await createImageBitmap(file)
  try {
    const canvas = document.createElement('canvas')
    const scale = Math.min(1, 1600 / Math.max(image.width, image.height))
    canvas.width = Math.max(1, Math.round(image.width * scale))
    canvas.height = Math.max(1, Math.round(image.height * scale))
    const ctx = canvas.getContext('2d')
    ctx.drawImage(image, 0, 0, canvas.width, canvas.height)
    if (!ctx.getImageData(0, 0, canvas.width, canvas.height).data.some((v, i) => i % 4 === 3 && v > 0)) throw new Error('empty')
    return canvas
  } finally { image.close() }
}

// Rasterize only the mark. Original PDF text and vector artwork stay intact.
export function artwork(options) {
  let source = options.logo
  if (options.mode === 'text') {
    const text = options.text.trim()
    if (!text) return null
    source = document.createElement('canvas')
    const ctx = source.getContext('2d')
    const font = document.documentElement.lang.toLowerCase() === 'zh-cn'
      ? 'bold 128px Arial, "PingFang SC", "Microsoft YaHei", "SmallPDF SC", sans-serif'
      : 'bold 128px Arial, "PingFang TC", "Microsoft JhengHei", "SmallPDF TC", sans-serif'
    ctx.font = font
    const scale = Math.min(1, 2000 / (ctx.measureText(text).width + 40))
    source.width = Math.ceil((ctx.measureText(text).width + 40) * scale)
    source.height = Math.ceil(210 * scale)
    ctx.scale(scale, scale)
    ctx.font = font
    ctx.fillStyle = options.color
    ctx.textAlign = 'center'
    ctx.fillText(text, source.width / scale / 2, 147)
  }
  if (!source) return null
  const angle = options.angle * Math.PI / 180
  const c = Math.abs(Math.cos(angle)), s = Math.abs(Math.sin(angle))
  const canvas = document.createElement('canvas')
  canvas.width = Math.ceil(source.width * c + source.height * s)
  canvas.height = Math.ceil(source.width * s + source.height * c)
  const ctx = canvas.getContext('2d')
  ctx.translate(canvas.width / 2, canvas.height / 2)
  ctx.rotate(angle)
  ctx.drawImage(source, -source.width / 2, -source.height / 2)
  return { src: canvas.toDataURL(), ratio: canvas.height / canvas.width }
}

// Same layout in CSS pixels and PDF points, including mixed portrait/landscape files.
export function boxes(options, art, pageRatio) {
  if (!art) return []
  const ratio = art.ratio * pageRatio
  const cols = options.repeat ? 2 : 1, rows = options.repeat ? 3 : 1
  const w = Math.min(options.size / 100 / cols, .94 / rows / ratio)
  const h = w * ratio
  const x = options.repeat ? .5 : (options.position % 3) / 2
  const y = options.repeat ? .5 : Math.floor(options.position / 3) / 2
  return Array.from({ length: cols * rows }, (_, i) => ({
    x: (i % cols + .03 + (.94 - w * cols) * x) / cols,
    y: (Math.floor(i / cols) + .03 + (.94 - h * rows) * y) / rows, w, h,
  }))
}

export async function applyWatermark(file, doc, options, art, pages, progress) {
  const { PDFDocument, degrees } = await loadWriter()
  const pdf = await PDFDocument.load(await file.arrayBuffer(), { updateMetadata: false })
  const image = await pdf.embedPng(art.src)
  let count = 0
  for (const n of pages) {
    const page = pdf.getPage(n - 1)
    const view = (await doc.getPage(n)).getViewport({ scale: 1 })
    for (const box of boxes(options, art, view.width / view.height)) {
      const [x, y] = view.convertToPdfPoint(box.x * view.width, (box.y + box.h) * view.height)
      const [u, v] = view.convertToPdfPoint((box.x + box.w) * view.width, (box.y + box.h) * view.height)
      const width = Math.hypot(u - x, v - y)
      page.drawImage(image, { x, y, width, height: width * art.ratio, opacity: options.opacity / 100, rotate: degrees(view.rotation) })
    }
    progress(++count)
    if (count % 10 === 0) await new Promise(resolve => setTimeout(resolve, 0))
  }
  const bytes = await pdf.save({ updateFieldAppearances: false })
  return new File([bytes], file.name.replace(/\.pdf$/i, '') + '-watermarked.pdf', { type: 'application/pdf' })
}
