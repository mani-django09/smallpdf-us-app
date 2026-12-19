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
function ocrWordsFromData(data, pxToPt) {
  const words = []
  const lines = (data.blocks || []).flatMap((b) => b.paragraphs || []).flatMap((p) => p.lines || [])
  for (const line of lines) {
    const bl = line.baseline
    const hasBl = bl && bl.x1 > bl.x0
    for (const w of line.words || []) {
      if (!w.text || !w.text.trim() || w.confidence <= 30) continue
      const cx = (w.bbox.x0 + w.bbox.x1) / 2
      const baseY = hasBl ? bl.y0 + ((bl.y1 - bl.y0) * (cx - bl.x0)) / (bl.x1 - bl.x0) : w.bbox.y1
      const top = Math.min(line.bbox.y0, w.bbox.y0)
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


// ── OCR language ─────────────────────────────────────────────────────────────
const OCR_LANGS = { hi: 'eng+hin', hin: 'eng+hin', 'hin+eng': 'eng+hin', 'eng+hin': 'eng+hin', vie: 'vie+eng', vi: 'vie+eng', ara: 'ara+eng', ar: 'ara+eng', tur: 'tur+eng', tr: 'tur+eng', rus: 'rus+eng', ru: 'rus+eng', pol: 'pol+eng', pl: 'pol+eng', eng: 'eng', en: 'eng' }
function ocrLangFrom(v) {
  return OCR_LANGS[String(v || '').toLowerCase().trim()] || 'eng'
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
  embedOcrFont,
}
