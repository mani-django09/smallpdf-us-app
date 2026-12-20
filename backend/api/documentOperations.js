const fs = require('node:fs/promises')
const path = require('node:path')
const exec = require('node:util').promisify(require('node:child_process').execFile)
const { PDFDocument, StandardFonts, degrees, rgb } = require('pdf-lib')
const sharp = require('sharp')

function invalid(message) {
  throw Object.assign(new Error(message), { code: 'BAD_INPUT' })
}

function integer(value, min, max, name) {
  if (typeof value !== 'string' || !/^\d+$/.test(value) || +value < min || +value > max) {
    invalid(name + ' must be an integer from ' + min + ' to ' + max + '.')
  }
  return Number(value)
}

async function python(op, file, work, options) {
  const html = op === 'html-to-pdf'
  const size = html ? options.page_size ?? 'a4' : 'a4'
  if (!['a4', 'letter'].includes(size)) invalid('Use a4 or letter.')
  if (html && (!/\.html?$/i.test(file.originalname) || file.size > 2 * 1024 ** 2)) invalid('Provide one UTF-8 HTML file up to 2 MiB.')
  const filename = html ? 'document.pdf' : 'tables.xlsx'
  const dest = path.join(work, filename)
  const bin = process.env.PYTHON_BIN || (process.platform === 'win32' ? 'python' : 'python3')
  try {
    await exec(bin, [path.resolve(__dirname, '../api_documents.py'), op, file.path, dest, size],
      { timeout: 120000, windowsHide: true, env: { ...process.env, PYTHONUTF8: '1' } })
  } catch (err) {
    if (err.code === 2) invalid(html ? 'Provide readable UTF-8 HTML up to 100 pages.' : 'No extractable tables. Try OCR first.')
    throw err
  }
  return [await fs.readFile(dest), html ? 'application/pdf' : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', filename]
}

async function resize(file, options) {
  const width = options.width == null ? undefined : integer(options.width, 1, 8192, 'width')
  const height = options.height == null ? undefined : integer(options.height, 1, 8192, 'height')
  if (!width && !height) invalid('Set width or height in pixels.')
  const image = sharp(file.path, { limitInputPixels: 50000000 }).rotate()
  const info = await image.metadata().catch(() => invalid('Invalid image.'))
  if (!['jpeg','png','webp'].includes(info.format) || info.pages > 1) invalid('Provide a still JPEG, PNG or WebP.')
  const out = await image.resize({ width: width || 8192, height: height || 8192, fit: 'inside' }).toBuffer()
  return [out, 'image/' + info.format, 'resized.' + (info.format === 'jpeg' ? 'jpg' : info.format)]
}

async function watermark(doc, options) {
  const text = options.text ?? 'CONFIDENTIAL'
  if (typeof text !== 'string' || !/^[ -~]{1,100}$/.test(text) || !text.trim()) invalid('Provide 1–100 printable ASCII characters.')
  const opacity = integer(options.opacity ?? '25', 1, 100, 'opacity') / 100
  const font = await doc.embedFont(StandardFonts.HelveticaBold)
  for (const page of doc.getPages()) {
    const { x, y, width, height } = page.getCropBox()
    const angle = 30 + page.getRotation().angle
    const radians = angle * Math.PI / 180
    const size = Math.min(72, 0.85 * Math.min(width, height) / font.widthOfTextAtSize(text, 1))
    const half = font.widthOfTextAtSize(text, size) / 2
    page.drawText(text, { font, size, opacity, color: rgb(0.3, 0.36, 0.42), rotate: degrees(angle),
      x: x + width / 2 - half * Math.cos(radians) + size * 0.35 * Math.sin(radians),
      y: y + height / 2 - half * Math.sin(radians) - size * 0.35 * Math.cos(radians) })
  }
  return [Buffer.from(await doc.save()), 'application/pdf', 'watermarked.pdf']
}

async function searchable(doc, input, pages, work, language = 'eng') {
  if (!['eng', 'eng+hin'].includes(language)) invalid('Use eng or eng+hin.')
  const { createWorker } = require('tesseract.js')
  const { createHindiWorker, hindiTextLayer, cleanHindiText } = require('../hindiOcr')
  const { ocrWordsFromData, drawInvisibleWords } = require('../services/ocr')
  const { getGhostscriptPath, displaySize, safeRenderDpi } = require('../services/pdf')
  const hindi = language === 'eng+hin'
  let worker
  let found = false
  const font = hindiTextLayer(doc)
  const png = path.join(work, 'page.png')
  try {
    for (const [i, page] of doc.getPages().entries()) {
      if (pages[i]?.text.trim()) { found = true; continue }
      if (!worker) {
        worker = hindi ? await createHindiWorker() : await createWorker('eng', 1, {
          langPath: path.dirname(require.resolve('@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz')),
          cacheMethod: 'none', errorHandler: () => {},
        })
        await worker.setParameters({ tessedit_pageseg_mode: '3' })
      }
      const { width, height } = displaySize(page)
      const dpi = safeRenderDpi(width, height, 250, 16000000)
      await exec(getGhostscriptPath(), ['-dSAFER','-dBATCH','-dNOPAUSE','-sDEVICE=pnggray','-r' + dpi,
        '-dFirstPage=' + (i+1), '-dLastPage=' + (i+1), '-sOutputFile=' + png, input], { timeout: 60000, windowsHide: true })
      const { data } = await worker.recognize(png, {}, { blocks: true })
      const words = ocrWordsFromData(data, 72 / dpi)
      if (hindi) for (const word of words) word.text = cleanHindiText(word.text)
      if (words.length) { drawInvisibleWords(page, font, words); found = true }
      await fs.unlink(png)
    }
  } finally { if (worker) await worker.terminate() }
  if (!found) invalid('No readable text found.')
  return [Buffer.from(await doc.save()), 'application/pdf', 'searchable.pdf']
}

async function convert(op, file, options, work) {
  if (!file?.size) invalid('Provide a non-empty file in the file field.')
  if (op === 'resize-image') return resize(file, options)
  if (op === 'html-to-pdf') return python(op, file, work, options)
  const bytes = await fs.readFile(file.path)
  const doc = await PDFDocument.load(bytes).catch(() => invalid('Provide a valid, unencrypted PDF.'))
  const max = op === 'ocr-pdf' ? 20 : op === 'pdf-to-excel' ? 100 : 500
  if (!doc.getPageCount() || doc.getPageCount() > max) invalid('Provide a PDF with 1–' + max + ' pages.')
  if (op === 'pdf-to-excel') return python(op, file, work, options)
  if (op === 'watermark-pdf') return watermark(doc, options)
  const { PDFParse } = require('pdf-parse')
  const parser = new PDFParse({ data: Buffer.from(bytes) })
  let pages
  try { ({ pages } = await parser.getText()) } finally { await parser.destroy() }
  if (op === 'ocr-pdf') return searchable(doc, file.path, pages, work, options.language)
  const text = pages.map(page => page.text.trim()).join('\n\n')
  if (!text.trim()) invalid('No embedded text. Run OCR first.')
  return [Buffer.from(text), 'text/plain', 'document.txt']
}

module.exports = { convert }
