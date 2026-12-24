const fs = require('fs/promises')
const path = require('path')
const { PDFDocument, StandardFonts, degrees } = require('pdf-lib')
const { loadPdfForEditing } = require('../services/pdf')
const { genJobId, safeUnlink } = require('../services/files')
const zipOutputs = require('../services/zipOutputs')

function invalid(code, file) {
  return Object.assign(new Error(code), { code, fileName: file.originalname })
}

async function extractText(file, options, report) {
  const { PDFParse } = require('pdf-parse')
  const parser = new PDFParse({ data: await fs.readFile(file.path) })
  try {
    // Parse bounded ranges so long documents report completed pages without
    // reading any page twice. Cap ranges because the parser scans page indices.
    const { pages, total } = await parser.getText({ first: 1 })
    const step = Math.max(1, Math.ceil(total / 100))
    report(pages.length, total)
    for (let first = 2; first <= total; first += step) {
      const chunk = await parser.getText({ first, last: Math.min(total, first + step - 1) })
      pages.push(...chunk.pages)
      report(pages.length, total)
    }
    if (!pages.some(page => page.text.trim())) throw invalid('NO_TEXT', file)
    const text = pages.map(({ text }, i) => {
      const prefix = options.labels === 'true' ? `--- Page ${i + 1} ---\n` : ''
      return prefix + text.trim()
    }).join('\n\n')
    return { bytes: Buffer.from(text), pageCount: pages.length, emptyPages: pages.filter(p => !p.text.trim()).length }
  } catch (err) {
    if (err.code === 'NO_TEXT') throw err
    if (err.name !== 'PasswordException') console.warn('PDF text extraction failed:', err.message)
    throw invalid(err.name === 'PasswordException' ? 'PASSWORD_PROTECTED' : 'CORRUPT_PDF', file)
  } finally {
    await parser.destroy()
  }
}

async function numberPages(file, { position = 'bottom-center', format = 'number', start = '1', skip }, report) {
  if (!/^(top|bottom)-(left|center|right)$/.test(position) ||
      !['number', 'page', 'total'].includes(format) || !/^[1-9]\d{0,5}$/.test(start)) {
    throw invalid('INVALID_OPTIONS', file)
  }
  const pdf = await loadPdfForEditing(file.path, file.originalname)
  const pages = pdf.getPages()
  const first = skip === 'true' ? 1 : 0
  if (pages.length <= first) throw invalid('NO_PAGES', file)
  const font = await pdf.embedFont(StandardFonts.Helvetica)
  const [edge, align] = position.split('-')
  const step = Math.ceil((pages.length - first) / 100)
  for (let i = first; i < pages.length; i++) {
    const page = pages[i]
    const n = Number(start) + i - first
    const label = format === 'total' ? `Page ${n} of ${pages.length - first + Number(start) - 1}`
      : format === 'page' ? `Page ${n}` : String(n)
    // Position in visible crop-box coordinates, then undo the viewer's rotation.
    const { x, y, width: w, height: h } = page.getCropBox()
    const angle = (page.getRotation().angle % 360 + 360) % 360
    const [width, height] = angle % 180 ? [h, w] : [w, h]
    const margin = Math.min(24, width / 10, height / 8)
    const size = Math.min(11, margin / 2, (width - 2 * margin) / font.widthOfTextAtSize(label, 1))
    const space = width - font.widthOfTextAtSize(label, size)
    const u = align === 'center' ? space / 2 : align === 'left' ? margin : space - margin
    const v = edge === 'top' ? height - margin - size : margin
    const [dx, dy] = { 0: [u,v], 90: [w-v,u], 180: [w-u,h-v], 270: [v,h-u] }[angle]
    page.drawText(label, { font, size, x: x + dx, y: y + dy, rotate: degrees(angle) })
    const completed = i + 1 - first
    if (completed % step === 0 || i + 1 === pages.length) {
      report(completed, pages.length - first)
      await new Promise(resolve => setImmediate(resolve))
    }
  }
  return { bytes: await pdf.save(), pageCount: pages.length }
}

async function organizePages(file, options, report, index, count) {
  let plans
  try { plans = JSON.parse(options.plans) }
  catch { throw invalid('INVALID_OPTIONS', file) }
  if (!Array.isArray(plans) || plans.length !== count) throw invalid('INVALID_OPTIONS', file)
  const plan = plans[index]
  const source = await loadPdfForEditing(file.path, file.originalname)
  const size = source.getPageCount()
  if (!Array.isArray(plan) || !plan.length || plan.length > size + 1000 ||
      !plan.every(item => Array.isArray(item) && item.length === 2 &&
        Number.isInteger(item[0]) && item[0] >= 0 && item[0] < size &&
        [0, 90, 180, 270].includes(item[1]))) throw invalid('INVALID_OPTIONS', file)

  // Only copy selected pages. A single copy operation shares fonts and images.
  const output = await PDFDocument.create()
  const pages = await output.copyPages(source, plan.map(([number]) => number))
  pages.forEach((page, i) => {
    page.setRotation(degrees((page.getRotation().angle + plan[i][1]) % 360))
    output.addPage(page)
  })
  report(pages.length, pages.length)
  return { bytes: await output.save(), pageCount: pages.length }
}

module.exports = function registerUtilities({
  conversionPost, upload, fileSizeLimiter, batchLimiter, dailyConversionLimiter,
  fileValidation, virusScan, optionalAuth, logActivity, recordUserFile,
}) {
  conversionPost('/api/organize-pdf', ...steps('organize-pdf', organizePages, 'pdf', false))
  conversionPost('/api/organize-pdf-batch', ...steps('organize-pdf', organizePages, 'pdf', true))
  conversionPost('/api/pdf-to-text', ...steps('pdf-to-text', extractText, 'txt', false))
  conversionPost('/api/pdf-to-text-batch', ...steps('pdf-to-text', extractText, 'txt', true))
  conversionPost('/api/add-page-numbers', ...steps('add-page-numbers', numberPages, 'pdf', false))
  conversionPost('/api/add-page-numbers-batch', ...steps('add-page-numbers', numberPages, 'pdf', true))

  function steps(tool, convert, ext, batch) {
    return [
      batch ? upload.array('files', 20) : upload.single('file'),
      fileSizeLimiter(tool), ...(batch ? [batchLimiter(tool)] : []),
      dailyConversionLimiter(), fileValidation, virusScan, optionalAuth, async (req, res) => {
        const files = batch ? req.files : [req.file]
        if (!files?.[0]) return res.status(400).json({ error: 'NO_FILE' })
        const outputs = []
        const activity = { type: 'conversion', tool, conversionType: tool, fileCount: files.length, ip: req.clientIP }
        let pageCount = 0, emptyPages = 0
        try {
          req.reportProgress?.('processing')
          for (const [index, file] of files.entries()) {
            req.reportProgress?.('file', index + 1, files.length, 0)
            const data = await convert(file, req.body, (done, total) => {
              if (total) req.reportProgress?.('file', index + 1, files.length, done / total)
            }, index, files.length)
            pageCount += data.pageCount
            emptyPages += data.emptyPages || 0
            const base = path.parse(file.originalname).name || 'document'
            const name = tool === 'organize-pdf'
              ? `${batch ? (index + 1) + '-' : ''}organized-${base}.pdf`
              : ext === 'txt' ? `${base}.txt` : `numbered-${base}.pdf`
            const output = { path: path.join('uploads', `${genJobId()}-${tool}.${ext}`), name }
            outputs.push(output)
            await fs.writeFile(output.path, data.bytes)
          }
          req.reportProgress?.('saving')
          let output = outputs[0]
          if (batch) {
            const name = tool + '.zip'
            const { zipPath } = await zipOutputs(outputs, name)
            output = { path: zipPath, name }
            outputs.push(output)
          }
          const downloadUrl = '/uploads/' + path.basename(output.path)
          if (req.user) await recordUserFile({
            userId: req.user.id, plan: req.user.plan, tool, originalName: output.name,
            storedPath: path.resolve(output.path), downloadUrl, fileSize: (await fs.stat(output.path)).size,
          })
          logActivity({ ...activity, action: tool + '_complete', status: 'success', pageCount })
          res.json({ success: true, downloadUrl, convertedName: output.name, fileCount: files.length, pageCount, emptyPages })
        } catch (err) {
          if (!err.fileName) console.error(tool, err.message)
          for (const output of outputs) await safeUnlink(output.path)
          logActivity({ ...activity, action: tool + '_failed', status: err.fileName ? 'warning' : 'error', error: err.message })
          if (err.fileName) return res.status(422).json({ error: err.code, fileName: err.fileName })
          res.status(500).json({ error: 'PROCESSING_FAILED' })
        } finally {
          for (const file of files) await safeUnlink(file.path)
        }
      },
    ]
  }
}
