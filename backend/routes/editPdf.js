const fs = require('fs')
const path = require('path')
const sharp = require('sharp')
const { loadPdfForEditing, getGhostscriptPath, displaySize, safeRenderDpi } = require('../services/pdf')
const { genJobId } = require('../services/files')
const { PDFDocument: PDFLibDocument } = require('pdf-lib')
const { execPromise } = require('../services/processRunner')

module.exports = function registerEditPdf({
  conversionPost, upload, fileSizeLimiter, dailyConversionLimiter, fileValidation,
  virusScan, optionalAuth, logActivity, recordUserFile,
}) {
  // ── Edit PDF ────────────────────────────────────────────────────────────────
  // Real inline text editing. The client (pages/edit-pdf/preview.js) detects every
  // text line with PDF.js and sends up only the lines the user actually changed,
  // each carrying its original bounding box + baseline in render-pixel space.
  //
  // For every changed line we:
  //   1. delete the glyph-showing operators for that line from the page's content
  //      stream, so the old text is genuinely gone — not merely covered. (Covering
  //      it with a white box leaves it copy/searchable, which for an invoice or a
  //      contract is worse than useless.)
  //   2. redraw the new string as real vector text on the same baseline.
  // Pages the user never touched are left byte-for-byte alone.
  //
  // If the stream surgery can't reach a line (text living inside a Form XObject,
  // an unusual encoding, a scanned page) we fall back to painting an opaque white
  // rectangle over it, which is at least visually correct.
  //
  // The 14 standard PDF fonts only encode WinAnsi. If an edit needs characters
  // they can't represent (CJK, Devanagari, emoji, …) that page falls back to the
  // rasterise + SVG-burn path, which can render anything.
  conversionPost("/api/edit-pdf", upload.single("file"), fileSizeLimiter("edit-pdf"), dailyConversionLimiter(), fileValidation, virusScan, optionalAuth, async (req, res) => {
    req.reportProgress?.('processing')
    try {
      if (!req.file) return res.status(400).json({ error: "No PDF file uploaded" })
      const zlib = require("zlib")
      const {
        StandardFonts, rgb, PDFName, PDFArray, PDFRawStream, PDFDict, PDFNumber, PDFRef,
        decodePDFRawStream,
      } = require("pdf-lib")

      let edits = []
      try { edits = JSON.parse(req.body.edits || "[]"); if (!Array.isArray(edits)) edits = [] } catch (_) { edits = [] }
      // Malformed items (missing/NaN coordinates) made pdf-lib throw
      // "options.y must be of type number" → 500. Fill baselineY from y when
      // only one is sent; drop items with no usable position.
      edits = edits.filter((e) => {
        if (!e || typeof e !== "object" || !Number.isFinite(Number(e.x))) return false
        const fs0 = Number(e.fontSize) || 12
        if (!Number.isFinite(Number(e.baselineY)) && Number.isFinite(Number(e.y))) e.baselineY = Number(e.y) + fs0 * 0.8
        if (!Number.isFinite(Number(e.y)) && Number.isFinite(Number(e.baselineY))) e.y = Number(e.baselineY) - fs0 * 0.8
        return Number.isFinite(Number(e.baselineY))
      })

      logActivity({ type: "upload", action: "pdf_uploaded_for_edit", tool: "edit-pdf", filename: req.file.originalname, fileSize: req.file.size, ip: req.clientIP, userAgent: req.headers["user-agent"], status: "processing" })

      const inputPath = req.file.path
      if (edits.length === 0) {
        if (fs.existsSync(inputPath)) fs.unlinkSync(inputPath)
        return res.status(400).json({ error: "No edits were made." })
      }

      // Encrypted files: qpdf-decrypt first (ignoreEncryption:true produced a
      // corrupt "edited" file); open-password / damaged → coded 422.
      const srcDoc = await loadPdfForEditing(inputPath, req.file.originalname)

      const pageCount = srcDoc.getPageCount()
      const editsByPage = {}
      for (const e of edits) {
        const p = parseInt(e.page, 10)
        if (!p || p < 1 || p > pageCount) continue
        if (!editsByPage[p]) editsByPage[p] = []
        editsByPage[p].push(e)
      }
      if (Object.keys(editsByPage).length === 0) {
        if (fs.existsSync(inputPath)) fs.unlinkSync(inputPath)
        return res.status(400).json({ error: "No valid edits were provided." })
      }

      // Rotated pages (/Rotate 90/180/270, e.g. landscape scans): the editor sends
      // coordinates in the DISPLAYED orientation, but everything below works in the
      // page's unrotated space — added text landed in the wrong place/orientation.
      // Re-create such a page upright (original drawn as an embedded page, turned
      // to match what the user saw) so the displayed and page spaces are the same.
      // Its original text can then only be covered, not removed (it now lives in a
      // form XObject), and link annotations on that page are not carried over.
      {
        const { degrees: pdfDegrees, PDFName: PN } = require("pdf-lib")
        for (const pStr of Object.keys(editsByPage)) {
          const idx = parseInt(pStr, 10) - 1
          const page = srcDoc.getPage(idx)
          const inh = page.node.getInheritableAttribute(PN.of("Rotate"))
          const r = ((((inh && typeof inh.asNumber === "function" ? inh.asNumber() : 0) % 360) + 360) % 360)
          if (!r || r % 90) continue
          const { width: w0, height: h0 } = page.getSize()
          const emb = await srcDoc.embedPage(page)
          const upright = srcDoc.insertPage(idx, r % 180 ? [h0, w0] : [w0, h0])
          const place = r === 90 ? { x: 0, y: w0, rotate: pdfDegrees(-90) }
            : r === 180 ? { x: w0, y: h0, rotate: pdfDegrees(180) }
            : { x: h0, y: 0, rotate: pdfDegrees(90) }
          upright.drawPage(emb, { ...place, width: w0, height: h0 })
          srcDoc.removePage(idx + 1)
        }
      }

      const hexToRgb = (hex) => {
        const m = /^#?([0-9a-fA-F]{6})$/.exec(String(hex || "").trim())
        if (!m) return rgb(0, 0, 0)
        const n = parseInt(m[1], 16)
        return rgb(((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255)
      }

      const embedFonts = async (doc) => ({
        sans: await doc.embedFont(StandardFonts.Helvetica),
        sansB: await doc.embedFont(StandardFonts.HelveticaBold),
        sansI: await doc.embedFont(StandardFonts.HelveticaOblique),
        sansBI: await doc.embedFont(StandardFonts.HelveticaBoldOblique),
        serif: await doc.embedFont(StandardFonts.TimesRoman),
        serifB: await doc.embedFont(StandardFonts.TimesRomanBold),
        serifI: await doc.embedFont(StandardFonts.TimesRomanItalic),
        serifBI: await doc.embedFont(StandardFonts.TimesRomanBoldItalic),
        mono: await doc.embedFont(StandardFonts.Courier),
        monoB: await doc.embedFont(StandardFonts.CourierBold),
        monoI: await doc.embedFont(StandardFonts.CourierOblique),
        monoBI: await doc.embedFont(StandardFonts.CourierBoldOblique),
      })

      // Mirrors cssFontStack() in pages/edit-pdf/preview.js so the WYSIWYG
      // preview and the rendered output agree.
      const familyOf = (e) => {
        const f = String(e.fontFamily || "").toLowerCase()
        if (/mono|courier|consol/.test(f)) return "mono"
        if (/sans/.test(f)) return "sans"
        if (/times|georgia|garamond|serif|roman|minion|book|cambria/.test(f)) return "serif"
        return "sans"
      }
      // Built-in PDF fonts are WinAnsi only (no Cyrillic, Greek, Vietnamese, ...). When a line holds
      // such characters we draw it with an embedded Noto Sans instead, which keeps it real text.
      const UNI_FONT_DIR = process.env.EDIT_UNICODE_FONT_DIR || "/usr/share/fonts/truetype/noto"
      const UNI_FONT_FILES = { uni: "NotoSans-Regular.ttf", uniB: "NotoSans-Bold.ttf", uniI: "NotoSans-Italic.ttf", uniBI: "NotoSans-BoldItalic.ttf" }
      const embedUniFonts = async (doc) => {
        const out = {}
        try {
          doc.registerFontkit(require("@pdf-lib/fontkit"))
          if (Object.values(editsByPage).some(list => list.some(e => /\p{Script=Han}/u.test(e.text)))) {
            const file = req.body.locale === 'zh-cn' ? 'NotoSansSC-Regular.ttf' : 'NotoSansTC-Regular.ttf'
            const cjk = path.join(__dirname, '..', 'fonts', file)
            if (fs.existsSync(cjk)) out.cjk = await doc.embedFont(fs.readFileSync(cjk), { subset: true })
          }
          for (const [key, file] of Object.entries(UNI_FONT_FILES)) {
            const fp = path.join(UNI_FONT_DIR, file)
            if (fs.existsSync(fp)) out[key] = await doc.embedFont(fs.readFileSync(fp), { subset: true })
          }
        } catch (err) {
          console.warn("[edit-pdf] Unicode font unavailable:", err.message)
        }
        return out
      }
      // An embedded TTF never throws for a character it lacks (it silently draws .notdef), so ask the
      // font itself whether every code point has a glyph; otherwise Hindi/Arabic/CJK edits would
      // come out as empty boxes instead of falling back to the rasterised page.
      const coversText = (font, text) => {
        const fk = font && font.embedder && font.embedder.font
        if (!fk || typeof fk.hasGlyphForCodePoint !== "function") return false
        for (const ch of String(text || "")) {
          const cp = ch.codePointAt(0)
          if (cp > 32 && !fk.hasGlyphForCodePoint(cp)) return false
        }
        return true
      }
      const pickFont = (fonts, e) => {
        const suffix = e.bold && e.italic ? "BI" : e.bold ? "B" : e.italic ? "I" : ""
        const std = fonts[familyOf(e) + suffix] || fonts.sans
        if (fonts.cjk && /\p{Script=Han}/u.test(e.text) && coversText(fonts.cjk, e.text)) return fonts.cjk
        if (fonts.uni && !encodable(std, e.text)) {
          const uni = fonts["uni" + suffix] || fonts.uni
          if (encodable(uni, e.text) && coversText(uni, e.text)) return uni
        }
        return std
      }
      const encodable = (font, text) => {
        try { font.widthOfTextAtSize(String(text || ""), 12); return true } catch (_) { return false }
      }

      // ── Content-stream tokenizer + text remover ───────────────────────────
      const CS_WS = new Set([" ", "\n", "\r", "\t", "\f", "\0"])
      const csIsWS = (c) => CS_WS.has(c)
      const csIsDelim = (c) => "()<>[]{}/%".includes(c)

      function* csTokens(s) {
        let i = 0
        const n = s.length
        while (i < n) {
          const start = i
          const c = s[i]
          if (csIsWS(c)) { while (i < n && csIsWS(s[i])) i++; yield { t: "ws", raw: s.slice(start, i) }; continue }
          if (c === "%") { while (i < n && s[i] !== "\n" && s[i] !== "\r") i++; yield { t: "ws", raw: s.slice(start, i) }; continue }
          if (c === "(") {
            i++
            let depth = 1
            while (i < n && depth > 0) {
              if (s[i] === "\\") { i += 2; continue }
              if (s[i] === "(") depth++
              else if (s[i] === ")") depth--
              i++
            }
            yield { t: "str", raw: s.slice(start, i) }; continue
          }
          if (c === "<" && s[i + 1] === "<") { i += 2; yield { t: "other", raw: "<<" }; continue }
          if (c === ">" && s[i + 1] === ">") { i += 2; yield { t: "other", raw: ">>" }; continue }
          if (c === "<") { while (i < n && s[i] !== ">") i++; i++; yield { t: "str", raw: s.slice(start, i) }; continue }
          if (c === "[") { i++; yield { t: "other", raw: "[" }; continue }
          if (c === "]") { i++; yield { t: "other", raw: "]" }; continue }
          if (c === "/") { i++; while (i < n && !csIsWS(s[i]) && !csIsDelim(s[i])) i++; yield { t: "other", raw: s.slice(start, i) }; continue }
          if (/[-+.\d]/.test(c)) {
            i++
            while (i < n && /[-+.\deE]/.test(s[i])) i++
            const raw = s.slice(start, i)
            const v = parseFloat(raw)
            yield { t: "num", raw, v: Number.isFinite(v) ? v : 0 }; continue
          }
          i++
          while (i < n && !csIsWS(s[i]) && !csIsDelim(s[i])) i++
          yield { t: "op", raw: s.slice(start, i) }
        }
      }

      const matMul = (a, b) => [
        a[0] * b[0] + a[1] * b[2],
        a[0] * b[1] + a[1] * b[3],
        a[2] * b[0] + a[3] * b[2],
        a[2] * b[1] + a[3] * b[3],
        a[4] * b[0] + a[5] * b[2] + b[4],
        a[4] * b[1] + a[5] * b[3] + b[5],
      ]
      const SHOW_OPS = new Set(["Tj", "TJ", "'", '"'])

      // Drops the glyph-showing operators whose text origin lands inside one of
      // `boxes`. Dropping Tj only affects the text matrix, never the line matrix,
      // so following lines (positioned with T*/Td/Tm) stay exactly where they were.
      const stripTextInBoxes = (src, boxes) => {
        let out = ""
        let pending = ""
        let nums = []
        let ctm = [1, 0, 0, 1, 0, 0]
        const stack = []
        let tm = [1, 0, 0, 1, 0, 0]
        let tlm = [1, 0, 0, 1, 0, 0]
        let leading = 0
        const dropped = new Map()

        for (const tk of csTokens(src)) {
          if (tk.t !== "op") {
            pending += tk.raw
            if (tk.t === "num") nums.push(tk.v)
            continue
          }
          const op = tk.raw
          let drop = false

          switch (op) {
            case "q": stack.push(ctm.slice()); break
            case "Q": if (stack.length) ctm = stack.pop(); break
            case "cm": if (nums.length >= 6) ctm = matMul(nums.slice(-6), ctm); break
            case "BT": tm = [1, 0, 0, 1, 0, 0]; tlm = tm.slice(); break
            case "Tm": if (nums.length >= 6) { tlm = nums.slice(-6); tm = tlm.slice() } break
            case "Td": if (nums.length >= 2) { tlm = matMul([1, 0, 0, 1, nums[nums.length - 2], nums[nums.length - 1]], tlm); tm = tlm.slice() } break
            case "TD": if (nums.length >= 2) { leading = -nums[nums.length - 1]; tlm = matMul([1, 0, 0, 1, nums[nums.length - 2], nums[nums.length - 1]], tlm); tm = tlm.slice() } break
            case "T*": tlm = matMul([1, 0, 0, 1, 0, -leading], tlm); tm = tlm.slice(); break
            case "TL": if (nums.length) leading = nums[nums.length - 1]; break
            default: break
          }

          if (SHOW_OPS.has(op)) {
            if (op === "'" || op === '"') { tlm = matMul([1, 0, 0, 1, 0, -leading], tlm); tm = tlm.slice() }
            const m = matMul(tm, ctm)
            const x = m[4], y = m[5]
            for (const b of boxes) {
              if (x >= b.x0 - 2 && x <= b.x1 + 2 && Math.abs(y - b.yBase) <= b.yTol) {
                drop = true
                dropped.set(b.i, (dropped.get(b.i) || 0) + 1)
                break
              }
            }
          }

          if (drop) out += " "
          else out += pending + op
          pending = ""
          nums = []
        }
        out += pending
        return { out, dropped }
      }

      // Rewrites a page's content streams with the in-box text removed.
      // Returns Map<editIndex, droppedCount>; throws if the page can't be handled.
      const removeOriginalText = (doc, page, list) => {
        const { width: pw, height: ph } = page.getSize()
        const boxes = []
        list.forEach((e, i) => {
          if (e.isNew || !(Number(e.width) > 0)) return
          const cw = Number(e.canvasWidth) || pw
          const ch = Number(e.canvasHeight) || ph
          const sx = pw / cw, sy = ph / ch
          // PDF.js reports a line's x after any leading indent, while the text
          // operator itself starts at the indent — so we search left as far as
          // the client says is safe (`leftBound`: the end of whatever else sits
          // on this baseline, or the page edge). Matching is on the operator's
          // origin, which for this line always lands at or before its visible end.
          const lb = Number.isFinite(Number(e.leftBound)) ? Number(e.leftBound) : Number(e.x)
          boxes.push({
            i,
            x0: Math.min(lb, Number(e.x)) * sx,
            x1: (Number(e.x) + Number(e.width)) * sx,
            yBase: ph - Number(e.baselineY) * sy,
            yTol: Math.max(2, Number(e.height) * sy * 0.6),
          })
        })
        if (boxes.length === 0) return new Map()

        const ctx = doc.context
        const rawContents = page.node.get(PDFName.of("Contents"))
        let refs = []
        if (rawContents instanceof PDFArray) refs = rawContents.asArray()
        else if (rawContents) refs = [rawContents]
        refs = refs.filter((r) => r instanceof PDFRef)
        if (refs.length === 0) throw new Error("page has no indirect content stream")

        let combined = ""
        for (const r of refs) {
          const st = ctx.lookup(r)
          if (!(st instanceof PDFRawStream)) throw new Error("unsupported content stream type")
          combined += Buffer.from(decodePDFRawStream(st).decode()).toString("latin1")
        }

        const { out, dropped } = stripTextInBoxes(combined, boxes)

        const deflated = zlib.deflateSync(Buffer.from(out, "latin1"))
        const mkDict = (len, compressed) => {
          const d = PDFDict.withContext(ctx)
          d.set(PDFName.of("Length"), PDFNumber.of(len))
          if (compressed) d.set(PDFName.of("Filter"), PDFName.of("FlateDecode"))
          return d
        }
        ctx.assign(refs[0], PDFRawStream.of(mkDict(deflated.length, true), new Uint8Array(deflated)))
        for (const r of refs.slice(1)) {
          ctx.assign(r, PDFRawStream.of(mkDict(0, false), new Uint8Array(0)))
        }
        return dropped
      }

      // Draws the replacement text, plus a white cover only where the original
      // text could not actually be removed.
      const applyVectorEdits = (page, list, fonts, dropped) => {
        const { width: pw, height: ph } = page.getSize()
        list.forEach((e, i) => {
          const cw = Number(e.canvasWidth) || pw
          const ch = Number(e.canvasHeight) || ph
          const sx = pw / cw
          const sy = ph / ch
          const size = Math.max(1, (Number(e.fontSize) || 12) * sy)
          const text = String(e.text ?? "")
          const wasRemoved = (dropped.get(i) || 0) > 0

          if (!e.isNew && Number(e.width) > 0 && !wasRemoved) {
            const pad = Math.max(0.5, size * 0.12)
            const topPt = ph - Number(e.y) * sy
            const hPt = Number(e.height) * sy
            page.drawRectangle({
              x: Math.max(0, Number(e.x) * sx - pad),
              y: Math.max(0, topPt - hPt - pad * 0.5),
              width: Math.max(1, Number(e.width) * sx + pad * 2),
              height: Math.max(1, hPt + pad),
              color: rgb(1, 1, 1),
            })
          }

          if (!text) return
          page.drawText(text, {
            x: Number(e.x) * sx,
            y: ph - Number(e.baselineY) * sy,
            size,
            font: pickFont(fonts, e),
            color: hexToRgb(e.color),
          })
        })
      }

      const probeFonts = await embedFonts(srcDoc)
      const needsUni = Object.values(editsByPage).some((list) => list.some((e) => !encodable(pickFont(probeFonts, e), e.text)))
      if (needsUni) Object.assign(probeFonts, await embedUniFonts(srcDoc))
      const rasterPages = new Set()
      for (const [pStr, list] of Object.entries(editsByPage)) {
        for (const e of list) {
          if (!encodable(pickFont(probeFonts, e), e.text)) { rasterPages.add(parseInt(pStr, 10)); break }
        }
      }

      let coveredOnly = 0
      let outBytes

      if (rasterPages.size === 0) {
        // ── Fast path: everything stays vector, edit the document in place. ──
        for (const [pStr, list] of Object.entries(editsByPage)) {
          const page = srcDoc.getPage(parseInt(pStr, 10) - 1)
          let dropped = new Map()
          try {
            dropped = removeOriginalText(srcDoc, page, list)
          } catch (err) {
            console.warn(`[edit-pdf] text removal skipped on page ${pStr}: ${err.message}`)
            dropped = new Map()
          }
          list.forEach((e, i) => { if (!e.isNew && Number(e.width) > 0 && !(dropped.get(i) > 0)) coveredOnly++ })
          applyVectorEdits(page, list, probeFonts, dropped)
        }
        req.reportProgress?.('saving')
        outBytes = await srcDoc.save()
      } else {
        // ── Mixed path: rasterise only the pages we can't set as vector text. ─
        const gsPath = getGhostscriptPath()
        const jobId = genJobId()
        const outputDir = path.dirname(inputPath)
        const EDIT_DPI = 200
        const outDoc = await PDFLibDocument.create()
        const outFonts = await embedFonts(outDoc)
        if (needsUni) Object.assign(outFonts, await embedUniFonts(outDoc))

        const escapeXml = (s) => String(s ?? "").replace(/[<>&'"]/g, (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", "'": "&apos;", '"': "&quot;" }[c]))
        const svgFamily = (e) => {
          const fam = familyOf(e)
          return fam === "mono" ? "Courier New, monospace" : fam === "serif" ? "Times New Roman, serif" : "Arial, Helvetica, sans-serif"
        }

        for (let i = 0; i < pageCount; i++) {
          req.reportProgress?.('page', i + 1, pageCount)
          const pageNum = i + 1
          const list = editsByPage[pageNum]

          if (!list || list.length === 0) {
            const [copied] = await outDoc.copyPages(srcDoc, [i])
            outDoc.addPage(copied)
            continue
          }

          if (!rasterPages.has(pageNum)) {
            // Surgery has to happen on the source page before it's copied over.
            let dropped = new Map()
            try {
              dropped = removeOriginalText(srcDoc, srcDoc.getPage(i), list)
            } catch (err) {
              console.warn(`[edit-pdf] text removal skipped on page ${pageNum}: ${err.message}`)
              dropped = new Map()
            }
            list.forEach((e, idx) => { if (!e.isNew && Number(e.width) > 0 && !(dropped.get(idx) > 0)) coveredOnly++ })
            const [copied] = await outDoc.copyPages(srcDoc, [i])
            applyVectorEdits(outDoc.addPage(copied), list, outFonts, dropped)
            continue
          }

          // Rasterise this page, then burn the cover + new text via an SVG overlay.
          const disp = displaySize(srcDoc.getPage(i))
          const dpi = safeRenderDpi(disp.width, disp.height, EDIT_DPI)
          const rasterPath = path.join(outputDir, `${jobId}-edit-${pageNum}.png`)
          const gsCommand = `"${gsPath}" -dNOPAUSE -dBATCH -dSAFER -sDEVICE=png16m -r${dpi} -dFirstPage=${pageNum} -dLastPage=${pageNum} -sOutputFile="${rasterPath}" "${inputPath}"`
          await execPromise(gsCommand, { timeout: 60000, maxBuffer: 50 * 1024 * 1024 })
          if (!fs.existsSync(rasterPath)) throw new Error(`Failed to render page ${pageNum} for editing.`)

          const rasterMeta = await sharp(rasterPath).metadata()
          const pngW = rasterMeta.width
          const pngH = rasterMeta.height

          const svgParts = list.map((e) => {
            const cw = Number(e.canvasWidth) || pngW
            const ch = Number(e.canvasHeight) || pngH
            const sx = pngW / cw
            const sy = pngH / ch
            const size = Math.max(1, (Number(e.fontSize) || 12) * sy)
            const text = String(e.text ?? "")

            let rect = ""
            if (!e.isNew && Number(e.width) > 0) {
              const pad = Math.max(1, size * 0.12)
              rect = `<rect x="${Number(e.x) * sx - pad}" y="${Number(e.y) * sy - pad * 0.5}" width="${Number(e.width) * sx + pad * 2}" height="${Number(e.height) * sy + pad}" fill="white"/>`
            }
            if (!text) return rect

            const weight = e.bold ? ' font-weight="bold"' : ""
            const style = e.italic ? ' font-style="italic"' : ""
            const label = `<text x="${Number(e.x) * sx}" y="${Number(e.baselineY) * sy}" font-family="${svgFamily(e)}" font-size="${size}"${weight}${style} fill="${/^#[0-9a-fA-F]{6}$/.test(e.color) ? e.color : "#000000"}">${escapeXml(text)}</text>`
            return rect + label
          }).join("")

          const svgOverlay = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${pngW}" height="${pngH}">${svgParts}</svg>`)
          const burned = await sharp(rasterPath).composite([{ input: svgOverlay, top: 0, left: 0 }]).png().toBuffer()
          try { fs.unlinkSync(rasterPath) } catch (_) {}

          const { width: pw, height: ph } = disp
          const embeddedPng = await outDoc.embedPng(burned)
          const newPage = outDoc.addPage([pw, ph])
          newPage.drawImage(embeddedPng, { x: 0, y: 0, width: pw, height: ph })
        }

        req.reportProgress?.('saving')
        outBytes = await outDoc.save()
      }

      const baseName = path.basename(req.file.originalname, path.extname(req.file.originalname))
      const outputFilename = `edited-${baseName}.pdf`
      // Unique stored name (bare "edited-<name>.pdf" was shared between users);
      // the page names the download from convertedName.
      const storedFilename = `${genJobId()}-${outputFilename}`
      const outputPath = path.join("./uploads", storedFilename)
      fs.writeFileSync(outputPath, outBytes)
      if (fs.existsSync(inputPath)) fs.unlinkSync(inputPath)

      if (req.user) {
        await recordUserFile({ userId: req.user.id, plan: req.user.plan, tool: "edit-pdf", originalName: outputFilename, storedPath: path.resolve(outputPath), downloadUrl: `/uploads/${storedFilename}`, fileSize: outBytes.length })
      }

      logActivity({ type: "conversion", action: "edit_pdf_complete", tool: "edit-pdf", conversionType: "edit-pdf", pageCount, ip: req.clientIP, status: "success" })

      res.json({
        success: true,
        message: "PDF edited successfully",
        downloadUrl: `/uploads/${storedFilename}`,
        convertedName: outputFilename,
        pageCount,
        editedPages: Object.keys(editsByPage).length,
        rasterizedPages: rasterPages.size,
        rasterizedPageNumbers: [...rasterPages].sort((a, b) => a - b),
        coveredOnly,
      })
    } catch (error) {
      console.error("Edit PDF Error:", error)
      if (req.file && fs.existsSync(req.file.path)) { try { fs.unlinkSync(req.file.path) } catch (_) {} }
      logActivity({ type: "conversion", action: "edit_pdf_failed", tool: "edit-pdf", error: error.message, ip: req.clientIP, status: error.code ? "warning" : "error" })
      if (error.code) return res.status(422).json({ error: error.code, message: error.message, fileName: error.fileName })
      res.status(500).json({ error: error.message })
    }
  })
}
