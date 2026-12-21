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

const additions = ['pdf-info', 'thumbnail', 'extract-pages', 'delete-pages', 'reorder-pages',
  'page-numbers', 'excel-to-pdf', 'ppt-to-pdf', 'convert-image']

async function office(op, file, work, runLO) {
  const ext = path.extname(file.originalname).toLowerCase()
  const formats = op === 'excel-to-pdf' ? ['.xlsx', '.xls', '.ods'] : ['.pptx', '.ppt', '.odp']
  if (!formats.includes(ext)) invalid('Expected ' + formats.join(', ') + '.')
  const handle = await fs.open(file.path, 'r')
  const header = Buffer.alloc(8)
  try { await handle.read(header, 0, 8, 0) } finally { await handle.close() }
  if (!header.toString('hex').startsWith(['.xls', '.ppt'].includes(ext) ? 'd0cf11e0a1b11ae1' : '504b0304')) {
    invalid('Invalid Office document.')
  }
  const input = path.join(work, 'document' + ext)
  await fs.copyFile(file.path, input)
  await runLO(input, 'pdf', work)
  const pdf = await fs.readFile(path.join(work, 'document.pdf')).catch(err => {
    if (err.code === 'ENOENT') invalid('Cannot convert this document. Check its format and remove password protection.')
    throw err
  })
  if (!pdf.subarray(0, 5).equals(Buffer.from('%PDF-'))) invalid('No PDF generated.')
  return [pdf, 'application/pdf', 'document.pdf']
}

async function changeImage(file, options) {
  const format = options.output_format ?? 'webp'
  if (!['jpg', 'png', 'webp'].includes(format)) invalid('Use jpg, png or webp.')
  const quality = integer(options.quality ?? '85', 10, 100, 'quality')
  const image = sharp(file.path, { limitInputPixels: 50000000 }).rotate()
  const info = await image.metadata().catch(() => invalid('Invalid image.'))
  if (!['jpeg', 'png', 'webp'].includes(info.format) || info.pages > 1) invalid('Expected a still JPEG, PNG or WebP.')
  const out = format === 'jpg' ? image.flatten({ background: 'white' }).jpeg({ quality })
    : format === 'png' ? image.png() : image.webp({ quality })
  return [await out.toBuffer(), format === 'jpg' ? 'image/jpeg' : 'image/' + format, 'converted.' + format]
}

function pageSelection(raw, count) {
  if (typeof raw !== 'string' || !raw || raw.length > 4096) invalid('Provide pages such as 3,1-2.')
  const selected = new Set()
  for (const token of raw.split(',')) {
    if (!/^[1-9]\d{0,2}(-[1-9]\d{0,2})?$/.test(token.trim())) invalid('Invalid page list.')
    const [start, end = start] = token.trim().split('-').map(Number)
    if (start > end || end > count) invalid('Page range outside document or reversed.')
    for (let page = start; page <= end; page++) {
      if (selected.has(page - 1)) invalid('Do not repeat pages.')
      selected.add(page - 1)
    }
  }
  return selected
}

async function organize(op, doc, options) {
  const count = doc.getPageCount()
  const selected = pageSelection(options.pages, count)
  if (op === 'reorder-pages' && selected.size !== count) invalid('List each page exactly once.')
  const indices = op === 'delete-pages' ? doc.getPageIndices().filter(i => !selected.has(i)) : [...selected]
  if (!indices.length) invalid('Keep at least one page.')
  const result = await PDFDocument.create()
  for (const page of await result.copyPages(doc, indices)) result.addPage(page)
  return [Buffer.from(await result.save()), 'application/pdf', 'pages.pdf']
}

async function numberPages(doc, options) {
  const start = integer(options.start ?? '1', 1, 999999, 'start')
  const position = options.position ?? 'bottom-center'
  if (!['bottom-center', 'bottom-right', 'top-center', 'top-right'].includes(position)) invalid('Invalid number position.')
  const font = await doc.embedFont(StandardFonts.Helvetica)
  for (const [i, page] of doc.getPages().entries()) {
    const { x, y, width: w, height: h } = page.getCropBox()
    const angle = (page.getRotation().angle % 360 + 360) % 360
    const [width, height] = angle % 180 ? [h, w] : [w, h]
    const label = String(start + i)
    const size = Math.min(11, width / 10, height / 10)
    const length = font.widthOfTextAtSize(label, size)
    const u = position.endsWith('right') ? width - length - 2 * size : (width - length) / 2
    const v = position.startsWith('top') ? height - 2 * size : 1.5 * size
    const [dx, dy] = { 0: [u, v], 90: [w - v, u], 180: [w - u, h - v], 270: [v, h - u] }[angle]
    page.drawText(label, { x: x + dx, y: y + dy, size, font, rotate: degrees(angle) })
  }
  return [Buffer.from(await doc.save()), 'application/pdf', 'numbered.pdf']
}

async function thumbnail(doc, file, options, work) {
  const page = integer(options.page ?? '1', 1, doc.getPageCount(), 'page')
  const max = integer(options.size ?? '320', 32, 2048, 'size')
  const source = doc.getPage(page - 1)
  const { width, height } = source.getCropBox()
  const scale = max / Math.max(width, height)
  if (!(width > 0 && height > 0 && Number.isFinite(scale) && scale > 0)) invalid('Invalid page dimensions.')
  const dims = [width, height].map(n => Math.max(1, Math.round(n * scale)))
  if (source.getRotation().angle % 180) dims.reverse()
  const dest = path.join(work, 'thumb.png')
  await exec(require('../services/pdf').getGhostscriptPath(), ['-dSAFER', '-dBATCH', '-dNOPAUSE', '-sDEVICE=png16m',
    '-dUseCropBox', '-dFIXEDMEDIA', '-dPDFFitPage', '-dTextAlphaBits=4', '-dGraphicsAlphaBits=4',
    '-g' + dims.join('x'), '-dFirstPage=' + page, '-dLastPage=' + page, '-sOutputFile=' + dest, file.path],
  { timeout: 60000, windowsHide: true })
  return [await fs.readFile(dest), 'image/png', 'thumbnail.png']
}

async function convert(op, file, options, work, runLO) {
  if (!file?.size) invalid('Provide a non-empty file in the file field.')
  if (op === 'excel-to-pdf' || op === 'ppt-to-pdf') return office(op, file, work, runLO)
  if (op === 'convert-image') return changeImage(file, options)
  if (op === 'resize-image') return resize(file, options)
  if (op === 'html-to-pdf') return python(op, file, work, options)
  const bytes = await fs.readFile(file.path)
  const doc = await PDFDocument.load(bytes, { updateMetadata: op !== 'pdf-info' }).catch(() => invalid('Provide a valid, unencrypted PDF.'))
  const max = op === 'ocr-pdf' ? 20 : op === 'pdf-to-excel' ? 100 : 500
  if (!doc.getPageCount() || doc.getPageCount() > max) invalid('Provide a PDF with 1–' + max + ' pages.')
  if (op === 'pdf-info') {
    const info = { page_count: doc.getPageCount(), size_bytes: bytes.length, title: doc.getTitle() ?? null,
      author: doc.getAuthor() ?? null, subject: doc.getSubject() ?? null, producer: doc.getProducer() ?? null,
      pages: doc.getPages().map(p => ({ ...p.getSize(), rotation: p.getRotation().angle })) }
    return [Buffer.from(JSON.stringify(info)), 'application/json', 'info.json']
  }
  if (op === 'thumbnail') return thumbnail(doc, file, options, work)
  if (op === 'page-numbers') return numberPages(doc, options)
  if (['extract-pages', 'delete-pages', 'reorder-pages'].includes(op)) return organize(op, doc, options)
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

module.exports = { convert, additions }
