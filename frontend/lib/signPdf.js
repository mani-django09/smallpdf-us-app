// All coordinates are fractions of the visible, rotated PDF.js viewport.
const base = '/sign-assets/'
let writer
export function loadWriter() {
  if (!writer) writer = new Promise((resolve, reject) => {
    const script = document.createElement('script')
    script.src = base + 'pdf-lib-1.17.1.min.js'
    script.onload = () => resolve(window.PDFLib)
    script.onerror = () => { writer = null; reject(new Error('writer')) }
    document.head.appendChild(script)
  })
  return writer
}

export async function loadPdfEngine() {
  const src = base + 'pdf-4.10.38.min.js'
  const pdf = await import(/* webpackIgnore: true */ src)
  pdf.GlobalWorkerOptions.workerSrc = base + 'pdf.worker-4.10.38.min.js'
  return pdf
}

export async function openPdf(file) {
  const pdf = await loadPdfEngine()
  const task = pdf.getDocument({
    data: new Uint8Array(await file.arrayBuffer()), isEvalSupported: false,
    cMapUrl: base + 'cmaps/', cMapPacked: true, standardFontDataUrl: base + 'standard_fonts/',
  })
  try { return await task.promise }
  catch (e) { await task.destroy(); throw e }
}

export async function makeCopy(file, doc, marks, onProgress) {
  const { PDFDocument, degrees } = await loadWriter()
  const copy = await PDFDocument.load(await file.arrayBuffer(), { updateMetadata: false })
  const images = new Map()
  let completed = 0
  for (const mark of marks) {
    const page = copy.getPage(mark.page - 1)
    const view = (await doc.getPage(mark.page)).getViewport({ scale: 1 })
    const [x, y] = view.convertToPdfPoint(mark.x * view.width, (mark.y + mark.h) * view.height)
    const [rightX, rightY] = view.convertToPdfPoint((mark.x + mark.w) * view.width, (mark.y + mark.h) * view.height)
    const width = Math.hypot(rightX - x, rightY - y)
    if (!images.has(mark.src)) images.set(mark.src, await copy.embedPng(mark.src))
    page.drawImage(images.get(mark.src), {
      x, y, width, height: width * mark.h * view.height / (mark.w * view.width),
      rotate: degrees(view.rotation),
    })
    onProgress?.(++completed)
  }
  const bytes = await copy.save({ updateFieldAppearances: false })
  return new File([bytes], file.name.replace(/\.pdf$/i, '') + '-signed.pdf', { type: 'application/pdf' })
}

// Client-only handoff. Never serialize signatures into URLs or persistent storage.
export const signing = {
  file: null, marks: [], page: 1, result: null,
  reset() {
    this.file = null
    this.marks = []
    this.page = 1
    this.elapsed = null
    this.result = null
  },
}

// Remove blank borders and make the white paper of a signature photo transparent.
export function trimInk(canvas) {
  const { width, height } = canvas
  const ctx = canvas.getContext('2d')
  const pixels = ctx.getImageData(0, 0, width, height)
  const data = pixels.data
  let left = width, top = height, right = -1, bottom = -1
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4
      const shade = Math.min(data[i], data[i + 1], data[i + 2])
      data[i + 3] *= Math.max(0, Math.min(1, (230 - shade) / 75))
      if (data[i + 3] < 15) continue
      left = Math.min(left, x); right = Math.max(right, x)
      top = Math.min(top, y); bottom = Math.max(bottom, y)
    }
  }
  if (right - left < 2 || bottom < top) throw new Error('empty')
  const cropped = document.createElement('canvas')
  cropped.width = right - left + 5
  cropped.height = bottom - top + 5
  cropped.getContext('2d').putImageData(pixels, 2 - left, 2 - top)
  return { src: cropped.toDataURL(), aspect: cropped.height / cropped.width }
}

export function fit(mark, width, x = mark.x, y = mark.y) {
  const w = Math.min(width, 1, 1 / mark.ratio)
  const h = w * mark.ratio
  return { ...mark, w, h, x: Math.max(0, Math.min(1 - w, x)), y: Math.max(0, Math.min(1 - h, y)) }
}
