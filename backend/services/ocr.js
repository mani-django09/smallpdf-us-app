const fs = require('fs')
const path = require('path')
const { getGhostscriptPath, displaySize, safeRenderDpi } = require('./pdf')
const { genJobId } = require('./files')
const { execPromise } = require('./processRunner')

// ─── OCR PDF ────────────────────────────────────────────────────────────────

const { createWorker } = require('tesseract.js')
const {
  PDFDocument: PDFLibOut,
  StandardFonts,
  PDFOperator,
  PDFOperatorNames,
  PDFNumber,
  TextRenderingMode,
  pushGraphicsState,
  popGraphicsState,
  setTextRenderingMode,
  degrees,
} = require('pdf-lib')

// Tesseract result (recognize(img, {}, { blocks: true })) → words in DISPLAY
// points (origin top-left). Every word sits on its LINE's baseline at a size
// taken from the line height, so words with descenders (y, p, g) don't drop.
// Shared by OCR PDF and Redact PDF (which re-adds text to rasterised pages).
function ocrWordsFromData(data, pxToPt, model = '') {
  const compact = model.startsWith('chi_') || model.startsWith('jpn') || model.startsWith('kor')
  const cjk = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u
  const words = []
  const lines = (data.blocks || []).flatMap((b) => b.paragraphs || []).flatMap((p) => p.lines || [])
  for (const line of lines) {
    const lineStart = words.length
    // Use Tesseract's line spacing when its tokens match the Korean boxes.
    // Widths of Hangul glyph boxes vary even within a single word.
    const text = model.startsWith('kor') ? (line.text || '').trim() : ''
    const aligned = text && text.replace(/\s/g, '') === (line.words || []).map(w => w.text.trim()).join('')
    let offset = 0
    const bl = line.baseline
    const hasBl = bl && bl.x1 > bl.x0
    for (const w of line.words || []) {
      if (!w.text || !w.text.trim()) continue
      const start = aligned ? text.indexOf(w.text.trim(), offset) : -1
      const contiguous = start === offset
      if (aligned) offset = start + w.text.trim().length
      if (w.confidence <= 30) continue
      const cx = (w.bbox.x0 + w.bbox.x1) / 2
      const baseY = hasBl ? bl.y0 + ((bl.y1 - bl.y0) * (cx - bl.x0)) / (bl.x1 - bl.x0) : w.bbox.y1
      const top = Math.min(line.bbox.y0, w.bbox.y0)
      // Tesseract splits adjacent CJK characters into separate word boxes.
      // Join only close neighbours on this line, preserving larger word gaps.
      const previous = words.length > lineStart ? words[words.length - 1] : null
      if (compact && previous && cjk.test(previous.text.slice(-1)) && cjk.test(w.text.trim()[0])) {
        const gap = w.bbox.x0 * pxToPt - previous.x1
        if (aligned ? contiguous : gap >= -0.5 * previous.size && gap < previous.size * 0.55) {
          previous.text += w.text.trim()
          previous.x1 = w.bbox.x1 * pxToPt
          continue
        }
      }
      words.push({
        text: w.text.trim(),
        x0: w.bbox.x0 * pxToPt, x1: w.bbox.x1 * pxToPt,
        base: baseY * pxToPt,
        size: (Math.max(1, baseY - top) / 0.75) * pxToPt,
      })
    }
  }
  return words
}

// PDF→Excel fallback for scanned PDFs: OCR up to `maxPages` pages and return,
// per page, the words as { text, x0, top } in points (top-left origin) — the
// shape pdfplumber's extract_words() gives the Excel layout code.
const PDF_EXCEL_OCR_MAX_PAGES = 20
async function ocrPdfWords(pdfPath, maxPages) {
  let doc
  try {
    doc = await PDFLibOut.load(fs.readFileSync(pdfPath), { ignoreEncryption: true })
  } catch (_) {
    return []
  }
  const n = Math.min(doc.getPageCount(), maxPages)
  const gsPath = getGhostscriptPath()
  const pages = new Array(n)
  // Two OCR workers on the 2 cores: pages used to go strictly one after
  // another (~3 s each, a 20-page scan ~60 s, close to Cloudflare's 100 s).
  const nWorkers = Math.min(2, n)
  const workers = []
  try {
    for (let k = 0; k < nWorkers; k++) {
      const w = await createWorker('eng')
      workers.push(w)
      await w.setParameters({ tessedit_pageseg_mode: '3' })
    }
    let nextPage = 0
    const ocrPage = async (worker, i) => {
      const disp = displaySize(doc.getPage(i))
      const dpi = safeRenderDpi(disp.width, disp.height, 300, 35e6)
      const png = path.join(path.dirname(pdfPath), `${genJobId()}-xocr-${i + 1}.png`)
      try {
        await execPromise(
          `"${gsPath}" -dNOPAUSE -dBATCH -dSAFER -sDEVICE=pnggray -r${dpi} -dFirstPage=${i + 1} -dLastPage=${i + 1} -sOutputFile="${png}" "${pdfPath}"`,
          { timeout: 90000, maxBuffer: 50 * 1024 * 1024 }
        )
        const { data } = await worker.recognize(png, {}, { blocks: true })
        // Join words that sit on the same line with a normal word gap into one
        // phrase — otherwise "Customer: Ravi Sharma" lands in three columns.
        // A wide gap (a real column break) still starts a new cell.
        const phrases = []
        for (const w of ocrWordsFromData(data, 72 / dpi)) {
          const last = phrases[phrases.length - 1]
          const sameLine = last && Math.abs(last.base - w.base) < w.size * 0.35
          if (sameLine && w.x0 - last.x1 < w.size * 0.9) {
            last.text += ' ' + w.text
            last.x1 = w.x1
          } else {
            phrases.push({ ...w })
          }
        }
        pages[i] = phrases.map((w) => ({ text: w.text, x0: w.x0, top: w.base - w.size * 0.8 }))
      } catch (e) {
        console.warn(`[pdf-to-excel OCR] page ${i + 1}: ${e.message}`)
        pages[i] = []
      } finally {
        try { fs.unlinkSync(png) } catch (_) {}
      }
    }
    await Promise.all(workers.map(async (worker) => {
      while (nextPage < n) await ocrPage(worker, nextPage++)
    }))
  } finally {
    await Promise.all(workers.map((w) => w.terminate().catch(() => {})))
  }
  return pages
}

// Draw OCR words as an invisible text layer (render mode 3, like Acrobat /
// ocrmypdf) so the page becomes searchable and selectable. Each word is
// stretched to its scanned width so selection highlights line up; display
// coordinates are mapped back into the page's unrotated space.
function drawInvisibleWords(page, font, words) {
  const { width: pw, height: ph } = page.getSize()
  const { x: mx, y: my } = page.getMediaBox()
  const { rot } = displaySize(page)
  page.pushOperators(pushGraphicsState(), setTextRenderingMode(TextRenderingMode.Invisible))
  for (const w of words) {
    const bw = w.x1 - w.x0
    if (bw <= 0) continue
    const size = Math.max(2, Math.min(w.size, 144))
    let natural
    let fnt = font
    try { natural = font.widthOfTextAtSize(w.text, size) } catch (_) {
      // glyph outside this font (e.g. Latin word in an Arabic font) — try the fallback font
      if (!font._fallback) continue
      try { fnt = font._fallback; natural = fnt.widthOfTextAtSize(w.text, size) } catch (_) { continue }
    }
    if (!(natural > 0)) continue
    const scale = Math.max(10, Math.min(1000, (bw / natural) * 100))
    const dx = w.x0, dy = w.base
    let x, y, angle
    if (rot === 90)       { x = dy;      y = dx;      angle = 90 }
    else if (rot === 180) { x = pw - dx; y = dy;      angle = 180 }
    else if (rot === 270) { x = pw - dy; y = ph - dx; angle = 270 }
    else                  { x = dx;      y = ph - dy; angle = 0 }
    try {
      page.pushOperators(PDFOperator.of(PDFOperatorNames.SetTextHorizontalScaling, [PDFNumber.of(scale)]))
      if (fnt.draw) fnt.draw(page, w.text, size, angle, mx + x, my + y)
      else page.drawText(w.text, { x: mx + x, y: my + y, size, font: fnt, rotate: degrees(angle) })
    } catch (err) { if (fnt.draw) throw err }
  }
  page.pushOperators(popGraphicsState())
}


// Very large Han glyphs can be split into radicals. Retry at a smaller
// resolution only for oversized text, keeping the source PDF untouched.
async function recognizePage(worker, pngPath, model, dpi) {
  const recognize = async input => (await worker.recognize(input, {}, { blocks: true, text: true })).data
  const data = await recognize(pngPath)
  const original = { data, pxToPt: 72 / dpi }
  if (!model.startsWith('chi_')) return original
  const tokens = page => (page.blocks || []).flatMap(b => b.paragraphs || [])
    .flatMap(p => p.lines || []).flatMap(l => l.words || [])
    .filter(w => /\p{Script=Han}/u.test(w.text))
  const han = tokens(data)
  if (!han.length || !han.some(w => w.confidence < 80)) return original
  const heights = han.map(w => w.bbox.y1 - w.bbox.y0).sort((a, b) => a - b)
  if (heights[Math.floor(heights.length / 2)] < 75) return original
  const image = require('sharp')(pngPath)
  const { height } = await image.metadata()
  const smaller = Math.round(height * 0.45)
  const retry = await recognize(await image.resize({ height: smaller }).png().toBuffer())
  const score = words => words.reduce((sum, w) => sum + w.confidence * w.text.trim().length, 0)
  return score(tokens(retry)) > score(han) && retry.confidence >= data.confidence
    ? { data: retry, pxToPt: original.pxToPt * height / smaller } : original
}

// ── OCR language ─────────────────────────────────────────────────────────────
const OCR_CODES = new Map(Object.entries({
  'zh-cn': 'chi_sim', 'zh-tw': 'chi_tra', en: 'eng', nl: 'nld', hi: 'hin', ja: 'jpn', ko: 'kor', de: 'deu', es: 'spa', fr: 'fra', it: 'ita',
  id: 'ind', pt: 'por', vi: 'vie', ar: 'ara', tr: 'tur', ru: 'rus', pl: 'pol',
}))
const OCR_LANGS = new Map()
for (const [locale, code] of OCR_CODES) {
  const model = code === 'eng' ? 'eng' : code === 'hin' ? 'eng+hin' : code + '+eng'
  for (const alias of [locale, code, model, 'eng+' + code, code + '+eng']) OCR_LANGS.set(alias, model)
}
function ocrLangFrom(v) {
  return OCR_LANGS.get(String(v || 'eng').toLowerCase().trim())
}
// pdf-lib's built-in Helvetica is WinAnsi only, so Vietnamese letters (ệ, ư, ơ…)
// cannot be drawn and every word containing one would be dropped from the
// searchable layer. A Unicode TTF is embedded (subset) when OCR language is not English.
const OCR_UNICODE_FONT = process.env.OCR_UNICODE_FONT || '/usr/share/fonts/truetype/noto/NotoSans-Regular.ttf'
const OCR_ARABIC_FONT = process.env.OCR_ARABIC_FONT || '/usr/share/fonts/truetype/noto/NotoSansArabic-Regular.ttf'
async function embedOcrFont(doc, ocrLang) {
  if (ocrLang !== 'eng') {
    try {
      const fontkit = require('@pdf-lib/fontkit')
      doc.registerFontkit(fontkit)
      const latin = await doc.embedFont(fs.readFileSync(OCR_UNICODE_FONT), { subset: true })
      if (ocrLang.startsWith('ara')) {
        const ar = await doc.embedFont(fs.readFileSync(OCR_ARABIC_FONT), { subset: true })
        ar._fallback = latin
        return ar
      }
      return latin
    } catch (e) {
      console.warn('[OCR] Unicode font unavailable, falling back to Helvetica:', e.message)
    }
  }
  return doc.embedFont(StandardFonts.Helvetica)
}

module.exports = {
  ocrWordsFromData, ocrPdfWords, PDF_EXCEL_OCR_MAX_PAGES, drawInvisibleWords, ocrLangFrom,
  embedOcrFont, recognizePage,
}
