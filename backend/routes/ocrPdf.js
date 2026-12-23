const fs = require('fs')
const util = require('util')
const path = require('path')
const { ocrLangFrom, ocrWordsFromData, embedOcrFont, drawInvisibleWords, recognizePage } = require('../services/ocr')
const { pdfRequiresPassword, decryptPdfInPlace, getGhostscriptPath, displaySize, safeRenderDpi } = require('../services/pdf')
const { PDFDocument: PDFLibOut } = require('pdf-lib')
const { PDFParse } = require('pdf-parse')
const { createLocalWorker, cleanHindiText, hindiTextLayer: unicodeTextLayer } = require('../hindiOcr')
const { genJobId } = require('../services/files')
const { execPromise } = require('../services/processRunner')
const { Paragraph, TextRun, Document, Packer } = require('docx')

module.exports = function registerOcrPdf({
  conversionPost, upload, fileSizeLimiter, batchLimiter, dailyConversionLimiter,
  fileValidation, virusScan, optionalAuth, ocrCheckDaily, ocrIncrementDaily, logActivity,
  recordUserFile,
}) {
  // ── Daily OCR quota for free/guest users is now persisted in SQLite ──────────
  // (ocrCheckDaily / ocrIncrementDaily imported from middleware/sqliteRateStore.js).
  // Survives restarts and is shared across instances.

  // ── Route ─────────────────────────────────────────────────────────────────────
  conversionPost('/api/ocr-pdf',
    upload.single('file'),
    fileSizeLimiter('ocr-pdf'),
    batchLimiter('ocr-pdf'),
    dailyConversionLimiter(),
    fileValidation,
    virusScan,
    optionalAuth,
    async (req, res) => {
      const startTime = Date.now()
      const file = req.file
      if (!file) return res.status(400).json({ error: 'No file uploaded' })

      // ── Auth ────────────────────────────────────────────────────────────────
      // optionalAuth reads the plan from the DB (so a lapsed plan counts as free)
      const user = req.user || null
      // Desktop app: treat as Pro (no limits)
      const isDesktop = process.env.ELECTRON_APP === '1' || process.env.DESKTOP_FREE === '1'
      // Every paid plan gets the paid OCR limits — /pricing promises Starter
      // "100 MB · 10 files" for OCR, and fileSizeLimiter already allows it.
      const isPro = isDesktop || ['starter', 'pro', 'agency', 'enterprise'].includes(user?.plan)

      const ocrLang   = ocrLangFrom(req.body && req.body.language)
      const filePath  = file.path
      const tmpFiles  = [] // temp page PNGs - deleted after OCR

      const cleanup = () => {
        try { if (fs.existsSync(filePath)) fs.unlinkSync(filePath) } catch (_) {}
        tmpFiles.forEach(f => { try { if (f && fs.existsSync(f)) fs.unlinkSync(f) } catch (_) {} })
      }

      try {
        if (!ocrLang) {
          cleanup()
          return res.status(400).json({ error: 'UNSUPPORTED_LANGUAGE', message: 'Choose a supported document language.' })
        }
        // ── File size check ──────────────────────────────────────────────────
        const MAX_SIZE = isPro ? 100 * 1024 * 1024 : 10 * 1024 * 1024
        if (file.size > MAX_SIZE) {
          cleanup()
          return res.status(413).json({
            error: 'FILE_TOO_LARGE',
            message: isPro
              ? 'File exceeds the 100 MB limit.'
              : 'Free plan allows up to 10 MB. Upgrade to Pro for 100 MB+ files.',
          })
        }

        // Checked before the daily limit so a locked file doesn't use up the
        // free user's one OCR of the day.
        if (await pdfRequiresPassword(filePath)) {
          cleanup()
          return res.status(422).json({ error: 'PASSWORD_PROTECTED', message: 'This PDF is password-protected. Unlock it first, then run OCR.' })
        }

        // ── Daily limit (free users) ─────────────────────────────────────────
        if (!isPro && !(await ocrCheckDaily(req.clientIP))) {
          cleanup()
          req.refundConversion?.()
          return res.status(429).json({
            error: 'DAILY_LIMIT_REACHED',
            resetAt: new Date().setUTCHours(24, 0, 0, 0),
            message: 'Free plan allows 1 OCR per day. Upgrade to Pro for unlimited OCR.',
          })
        }

        // ── Encrypted input ──────────────────────────────────────────────────
        // (Real open passwords were rejected above.) Owner-locked (empty open
        // password) → decrypt first: with ignoreEncryption the text layer was written over
        // still-encrypted page streams and the "successful" output didn't open.
        await decryptPdfInPlace(filePath)

        // ── Load once: page count, sizes, rotation ───────────────────────────
        let pdfBuffer = fs.readFileSync(filePath)
        let srcDoc
        let totalPages
        // getPageCount() is part of the check: a PDF with a broken page tree loads
        // fine and only throws here ("Expected instance of PDFDict…"), which used
        // to escape as a 500 "OCR processing failed".
        const loadSrc = async () => {
          srcDoc = await PDFLibOut.load(pdfBuffer, { ignoreEncryption: true })
          totalPages = srcDoc.getPageCount()
        }
        try {
          await loadSrc()
        } catch (_) {
          // Damaged structure: let qpdf rebuild the file once, then retry.
          const fixed = filePath + '.fixed.pdf'
          tmpFiles.push(fixed)
          try {
            await util.promisify(require('child_process').execFile)('qpdf', [filePath, fixed], { timeout: 90000 })
              .catch(() => { /* exit 3 = warnings, output is still written */ })
            if (!fs.existsSync(fixed) || fs.statSync(fixed).size === 0) throw new Error('qpdf produced nothing')
            fs.copyFileSync(fixed, filePath)
            pdfBuffer = fs.readFileSync(filePath)
            await loadSrc()
            console.log('[OCR] damaged PDF repaired with qpdf')
          } catch (_e) {
            cleanup()
            return res.status(400).json({ error: 'INVALID_PDF', message: 'Could not read the PDF. It may be corrupted or password-protected.' })
          }
        }

        // Free plan: max 2 pages
        if (totalPages > 2 && !isPro) {
          cleanup()
          req.refundConversion?.()
          return res.status(429).json({
            error: 'PAGE_LIMIT_EXCEEDED',
            message: `Free plan supports up to 2 pages. Your PDF has ${totalPages} pages. Upgrade to Pro for unlimited pages.`,
          })
        }

        const processedPages = totalPages

        // ── STEP 1: per-page existing text (digital pages need no OCR) ───────
        // pdf-parse v2 exports a PDFParse class; the old `pdfParse(buffer)` call
        // threw "not a function" and was silently swallowed, so every PDF went
        // through Tesseract.
        let pageTexts = new Array(processedPages).fill('')
        try {
          const parser = new PDFParse({ data: new Uint8Array(pdfBuffer) })
          const parsed = await parser.getText()
          await parser.destroy().catch(() => {})
          for (const p of parsed.pages || []) {
            if (p.num >= 1 && p.num <= processedPages) pageTexts[p.num - 1] = (p.text || '').trim()
          }
        } catch (e) {
          console.warn('[OCR] text extraction skipped:', e.message)
        }
        // A page with only a stamp / page number is still a scan.
        const needsOcr = pageTexts.map((txt) => txt.replace(/\s+/g, '').length < 20)
        const ocrCount = needsOcr.filter(Boolean).length

        // ── STEP 2: OCR the pages that have no text layer ─────────────────────
        const ocrWords = new Array(processedPages).fill(null) // [{text,x0,x1,base,size}] in display points
        if (ocrCount > 0) {
          console.log(`[OCR] ${ocrCount}/${processedPages} page(s) need OCR`)
          const gsPath = getGhostscriptPath()
          let scan = 0
          const logger = ({ status, progress }) => {
            if (scan && status === 'recognizing text' && Number.isFinite(progress)) {
              req.reportProgress?.('scan', scan, ocrCount, progress)
            }
          }
          req.reportProgress?.('processing')
          let worker
          try {
            worker = await createLocalWorker(ocrLang, logger)
          } catch (err) {
            console.error('[OCR] Model unavailable:', ocrLang, err.message)
            cleanup()
            return res.status(503).json({ error: 'OCR_MODEL_UNAVAILABLE', message: 'OCR model unavailable.' })
          }
          try {
            // Fully automatic segmentation without OSD — mode 1 needs osd.traineddata,
            // which isn't installed ("osd language failed to load" on every page).
            await worker.setParameters({ tessedit_pageseg_mode: '3' })
            for (let i = 0; i < processedPages; i++) {
              if (!needsOcr[i]) continue
              req.reportProgress?.('scan', ++scan, ocrCount)
              const disp = displaySize(srcDoc.getPage(i))
              const dpi = safeRenderDpi(disp.width, disp.height, 300, 35e6)
              const pngPath = path.join(path.dirname(filePath), `${genJobId()}-ocr-${i + 1}.png`)
              tmpFiles.push(pngPath)
              try {
                // Rendered at the page's own aspect ratio (pdf2pic forced every
                // page to 2480x3508, stretching landscape pages).
                await execPromise(
                  `"${gsPath}" -dNOPAUSE -dBATCH -dSAFER -sDEVICE=pnggray -r${dpi} -dFirstPage=${i + 1} -dLastPage=${i + 1} -sOutputFile="${pngPath}" "${filePath}"`,
                  { timeout: 90000, maxBuffer: 50 * 1024 * 1024 }
                )
                // tesseract.js v5+ only returns word boxes when blocks are requested;
                // without this every page came back with 0 words and the output
                // PDF had no text layer at all.
                const { data, pxToPt } = await recognizePage(worker, pngPath, ocrLang, dpi)
                const words = ocrWordsFromData(data, pxToPt, ocrLang)
                if (ocrLang === 'eng+hin') {
                  for (const word of words) word.text = cleanHindiText(word.text)
                  data.text = cleanHindiText(data.text || '')
                }
                ocrWords[i] = words
                pageTexts[i] = (data.text || '').trim()
                console.log(`[OCR] Page ${i + 1} - ${words.length} words @${dpi}dpi`)
              } finally {
                try { fs.unlinkSync(pngPath) } catch (_) {}
              }
            }
          } finally {
            await worker.terminate().catch(() => {})
          }
        }

        const extractedText = pageTexts.join('\f')


        const wordCount = extractedText.replace(/\f/g, ' ').split(/\s+/).filter(Boolean).length
        const timestamp = Date.now()
        const outDir    = './uploads'
        console.log(`[OCR] ${wordCount} words total across ${processedPages} page(s)`)

        // ── STEP 3: Build the output PDF ──────────────────────────────────────
        // The original pages are kept byte-for-byte (fonts, images, layout); an
        // invisible text layer (render mode 3, like Acrobat/ocrmypdf) is added on
        // OCR'd pages so they become searchable and selectable. Pages that
        // already had text are left untouched — overlaying them duplicated every
        // line in search results and copy/paste.
        // Unguessable (uploads/ is public; OCR inputs are often ID documents).
        const pdfOutPath = path.join(outDir, `ocr-${genJobId()}.pdf`)
        req.reportProgress?.('saving')
        const font = ocrLang !== 'eng' ? unicodeTextLayer(srcDoc) : await embedOcrFont(srcDoc, ocrLang)

        for (let i = 0; i < processedPages; i++) {
          const words = ocrWords[i]
          if (!words || !words.length) continue
          drawInvisibleWords(srcDoc.getPage(i), font, words)
        }

        const pdfBytes = await srcDoc.save()
        fs.writeFileSync(pdfOutPath, pdfBytes)

        const result = {
          pdfUrl:       `/uploads/${path.basename(pdfOutPath)}`,
          pageCount:    processedPages,
          wordCount,
          originalName: file.originalname,
          isImagePdf:   false,
          ocrPages:     ocrWords.filter((w) => w && w.length).length,
          alreadySearchable: ocrCount === 0,
        }

        // ── DOCX (Pro only) ──────────────────────────────────────────────────
        if (isPro) {
          const docxOutPath  = path.join(outDir, `ocr-${timestamp}.docx`)
          // Keep one paragraph even on blank pages so their boundaries survive.
          const paragraphs = pageTexts.flatMap((text, pageIndex) =>
            text.split(/\n+/).map((line, lineIndex) => new Paragraph({
              pageBreakBefore: pageIndex > 0 && lineIndex === 0,
              children: [new TextRun({ text: line })],
            }))
          )
          const docxDoc      = new Document({ sections: [{ children: paragraphs }] })
          fs.writeFileSync(docxOutPath, await Packer.toBuffer(docxDoc))
          result.docxUrl = `/uploads/${path.basename(docxOutPath)}`
        }

        // ── TXT (Pro only) ───────────────────────────────────────────────────
        if (isPro) {
          const txtOutPath = path.join(outDir, `ocr-${timestamp}.txt`)
          fs.writeFileSync(txtOutPath, extractedText.replace(/\f/g, '\n\n'), 'utf8')
          result.txtUrl = `/uploads/${path.basename(txtOutPath)}`
        }

        // Delete input + temp page images
        cleanup()

        await logActivity({
          type:      'ocr-pdf',
          action:    'ocr_success',
          metadata:  { pages: processedPages, words: wordCount, isPro },
          ip:        req.clientIP,
          userAgent: req.headers['user-agent'],
          status:    'success',
          duration:  Date.now() - startTime,
        })

        // Logged-in users get the PDF in "My Files" (kept for their plan's
        // retention window, cleaned up by the sweep instead of the 1 h timer).
        if (user?.id) {
          await recordUserFile({
            userId: user.id,
            plan: user.plan,
            tool: 'ocr-pdf',
            originalName: `${path.basename(file.originalname, path.extname(file.originalname))}-ocr.pdf`,
            storedPath: path.resolve(pdfOutPath),
            downloadUrl: result.pdfUrl,
            fileSize: pdfBytes.length,
          }).catch(() => {})
        }

        // Auto-delete output files after 1 hour
        const filesToDelete = [
          !user?.id && pdfOutPath,
          result.docxUrl && path.join('.', result.docxUrl),
          result.txtUrl  && path.join('.', result.txtUrl),
        ].filter(Boolean)
        setTimeout(() => {
          filesToDelete.forEach(f => {
            try { if (fs.existsSync(f)) fs.unlinkSync(f) } catch (_) {}
          })
        }, 60 * 60 * 1000)

        if (!isPro) await ocrIncrementDaily(req.clientIP)
        return res.json(result)

      } catch (err) {
        cleanup()
        console.error('[OCR] Fatal error:', err)
        await logActivity({
          type:      'ocr-pdf',
          action:    'ocr_failed',
          metadata:  { error: err.message },
          ip:        req.clientIP,
          userAgent: req.headers['user-agent'],
          status:    'error',
        })
        return res.status(500).json({ error: 'OCR processing failed. Please try again.' })
      }
    }
  )
}
