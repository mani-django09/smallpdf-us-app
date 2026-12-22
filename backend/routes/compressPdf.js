const fs = require('fs')
const path = require('path')
const { genJobId, formatFileSize } = require('../services/files')
const { getGhostscriptPath } = require('../services/pdf')
const { execPromise } = require('../services/processRunner')
const { PDFDocument: PDFLibDocument } = require('pdf-lib')

module.exports = function registerCompressPdf({
  conversionPost, upload, fileSizeLimiter, batchLimiter, dailyConversionLimiter,
  fileValidation, virusScan, optionalAuth, logActivity, recordUserFile, app,
}) {
  conversionPost("/api/compress-pdf-batch", upload.array("files", 500), fileSizeLimiter("compress-pdf"), batchLimiter("compress-pdf"), dailyConversionLimiter(), fileValidation, virusScan, optionalAuth, async (req, res) => {
    req.reportProgress?.('processing')
    try {
      if (!req.files || req.files.length === 0) {
        return res.status(400).json({ error: "No PDF files uploaded" })
      }

      // Level-only clients omit this field. Never silently switch to level
      // mode or truncate a malformed target when one was explicitly supplied.
      const rawTarget = req.body.targetSizeKB
      const targetSizeKB = rawTarget === undefined ? null : Number(rawTarget)
      if (rawTarget !== undefined && (typeof rawTarget !== 'string' || !/^\d+$/.test(rawTarget) ||
          !Number.isInteger(targetSizeKB) || targetSizeKB < 5 || targetSizeKB > 500000)) {
        for (const file of req.files) {
          try { fs.unlinkSync(file.path) } catch (_) {}
        }
        return res.status(400).json({ error: 'INVALID_TARGET_SIZE', message: 'Enter a whole number from 5 to 500000 KB.' })
      }

      // Reject invalid edits before creating a result. Never return an untrimmed PDF.
      let removedPages
      if (req.body.removePages !== undefined) {
        const rejectEdit = (status, error) => {
          for (const file of req.files) {
            try { fs.unlinkSync(file.path) } catch (_) {}
          }
          return res.status(status).json({ error })
        }
        const raw = req.body.removePages
        if (req.files.length !== 1 || typeof raw !== 'string' || !/^[1-9][0-9]*(,[1-9][0-9]*)*$/.test(raw)) {
          return rejectEdit(400, 'INVALID_PAGE_SELECTION')
        }
        const remove = new Set(raw.split(',').map(Number))
        const file = req.files[0]
        try {
          const src = await PDFLibDocument.load(await fs.promises.readFile(file.path))
          const count = src.getPageCount()
          if ([...remove].some(n => n > count)) return rejectEdit(400, 'INVALID_PAGE_SELECTION')
          if (remove.size >= count) return rejectEdit(400, 'KEEP_ONE_PAGE')
          removedPages = [...remove]
          const keep = src.getPageIndices().filter(i => !remove.has(i + 1))
          const out = await PDFLibDocument.create()
          for (const page of await out.copyPages(src, keep)) out.addPage(page)
          await fs.promises.writeFile(file.path, await out.save())
        } catch {
          return rejectEdit(422, 'PAGE_EDIT_FAILED')
        }
      }

      logActivity({
        type: "upload",
        action: "pdfs_uploaded",
        tool: "compress-pdf",
        fileCount: req.files.length,
        ip: req.clientIP,
        userAgent: req.headers["user-agent"],
        status: "processing",
      })

      console.log(`\n📥 Compress PDF Batch - ${req.files.length} file(s) received`)

      const jobId = genJobId()
      const compressedDir = path.join(__dirname, "..", "compressed", jobId)
      if (!fs.existsSync(compressedDir)) {
        fs.mkdirSync(compressedDir, { recursive: true })
      }

      // Whitelisted: this value is placed UNQUOTED into the python command line,
      // so any other string (e.g. "balanced; <cmd>") would run as shell code.
      let compressionLevel = ["maximum", "balanced", "extreme"].includes(req.body.level) ? req.body.level : "balanced"
      const targetBytes = targetSizeKB ? targetSizeKB * 1024 : null
      console.log(`  Level: ${compressionLevel}${targetSizeKB ? ` | target ≤${targetSizeKB} KB` : ""}`)

      // ── Python script path (place compress_pdf.py in same folder as server.js) ──
      const pythonScript = path.join(__dirname, "..", "compress_pdf.py")
      const pythonCmd    = process.platform === "win32" ? "python" : "python3"

      // ── GS settings (for image-heavy PDFs, Pass 2) ───────────
      const gsSettings = {
        maximum: {
          pdfSettings: "/printer", colorDPI: 150, grayDPI: 150, monoDPI: 300,
          jpegQuality: 80, downsampleType: "/Bicubic",
          description: "Maximum Quality", expectedReduction: "20-50%",
          extraFlags: ["-dDetectDuplicateImages=true", "-dCompressFonts=true",
            "-dSubsetFonts=true", "-dEmbedAllFonts=false", "-dOptimize=true"],
        },
        balanced: {
          pdfSettings: "/ebook", colorDPI: 96, grayDPI: 96, monoDPI: 200,
          jpegQuality: 55, downsampleType: "/Bicubic",
          description: "Balanced", expectedReduction: "50-75%",
          // No -dPreserveAnnots=false here or in "extreme": it deleted every
          // hyperlink in the PDF for a negligible size gain.
          extraFlags: ["-dDetectDuplicateImages=true", "-dCompressFonts=true",
            "-dSubsetFonts=true", "-dEmbedAllFonts=false", "-dOptimize=true",
            "-dPreserveHalftoneInfo=false"],
        },
        extreme: {
          pdfSettings: "/screen", colorDPI: 72, grayDPI: 72, monoDPI: 150,
          jpegQuality: 30, downsampleType: "/Subsample",
          description: "Extreme Compression", expectedReduction: "70-90%",
          extraFlags: ["-dDetectDuplicateImages=true", "-dCompressFonts=true",
            "-dSubsetFonts=true", "-dEmbedAllFonts=false", "-dOptimize=true",
            "-dPreserveHalftoneInfo=false",
            "-dPreserveOPIComments=false", "-dPreserveOverprintSettings=false",
            "-dUCRandBGInfo=/Remove", "-dMaxSubsetPct=100",
            "-dConvertCMYKImagesToRGB=true", "-dAutoFilterColorImages=false",
            "-dAutoFilterGrayImages=false", "-dAutoFilterMonoImages=false",
            "-dColorImageFilter=/DCTEncode", "-dGrayImageFilter=/DCTEncode",
            "-dMonoImageFilter=/CCITTFaxEncode", "-dDoThumbnails=false"],
        },
      }

      const settings = gsSettings[compressionLevel] || gsSettings.balanced
      const gsPath = getGhostscriptPath()

      function buildGsCommand(inputPath, outputPath, s) {
        return [
          `"${gsPath}"`, `-sDEVICE=pdfwrite`, `-dCompatibilityLevel=1.4`,
          `-dPDFSETTINGS=${s.pdfSettings}`, `-dNOPAUSE`, `-dQUIET`, `-dBATCH`,
          `-dDownsampleColorImages=true`, `-dColorImageDownsampleType=${s.downsampleType}`,
          `-dColorImageResolution=${s.colorDPI}`, `-dColorImageDownsampleThreshold=1.0`,
          `-dDownsampleGrayImages=true`, `-dGrayImageDownsampleType=${s.downsampleType}`,
          `-dGrayImageResolution=${s.grayDPI}`, `-dGrayImageDownsampleThreshold=1.0`,
          `-dDownsampleMonoImages=true`, `-dMonoImageDownsampleType=/Subsample`,
          `-dMonoImageResolution=${s.monoDPI}`,
          `-dJPEGQuality=${s.jpegQuality}`, `-dAutoRotatePages=/None`,
          `-dCompressPages=true`, `-dUseFlateCompression=true`,
          ...s.extraFlags,
          `-sOutputFile="${outputPath}"`,
          // pdfwrite ignores -dJPEGQuality; the real JPEG knob is the QFactor in
          // the image dicts (0.05 ≈ near-lossless, 2+ ≈ very lossy). Target mode
          // sets it so JPEG quality actually changes the size. qFactor is a
          // number we compute, never user input.
          ...(Number.isFinite(s.qFactor) ? [
            `-c "<< /ColorImageDict << /QFactor ${s.qFactor.toFixed(3)} /Blend 1 /HSamples [1 1 1 1] /VSamples [1 1 1 1] >> /GrayImageDict << /QFactor ${s.qFactor.toFixed(3)} /Blend 1 /HSamples [1 1 1 1] /VSamples [1 1 1 1] >> >> setdistillerparams"`,
            `-f`,
          ] : []),
          `"${inputPath}"`,
        ].join(" ")
      }

      // Pick smallest valid file from candidates
      function pickSmallest(candidates) {
        let best = null
        for (const c of candidates) {
          if (!c || !c.path || !fs.existsSync(c.path)) continue
          const size = fs.statSync(c.path).size
          if (size === 0) continue
          if (!best || size < best.size) best = { path: c.path, size }
        }
        return best
      }

      const compressedFiles = []
      const corruptFiles = []
      let totalOriginalSize  = 0
      let totalCompressedSize = 0

      // One time budget for the WHOLE request. nginx gives up at 300s
      // (proxy_read_timeout); the three passes used to be allowed 120+300+120s
      // per file, so a heavy PDF ended in a 504 even though the earlier, cheaper
      // passes had already produced a smaller file. Now each pass gets what is
      // left of ~270s, and a pass with no time left is skipped — the visitor
      // gets the best result so far instead of a gateway error.
      // Cloudflare (in front since 2026-12-09) drops the request after 100s
      // with a 524, so the real budget is ~85s: past that the user got nothing
      // (a 6.9 MB PDF to 200 KB took 150s and was aborted 3 times).
      const compressDeadline = Date.now() + 85000
      const passBudget = (capMs) => Math.min(capMs, compressDeadline - Date.now() - 10000)

      // Target mode: one quality knob q in [0,1]. 1 = near-original images
      // (300 dpi, JPEG 95), 0 = the harshest we allow (30 dpi, JPEG 10). We
      // binary-search q for the LARGEST file that still fits under the target,
      // so a 200 KB target lands at ~190-199 KB with the best possible quality
      // instead of overshooting down to 70 KB. Each try starts from the
      // lossless pass output, so quality loss never stacks between tries.
      const qualityAt = (q) => ({
        ...gsSettings.extreme,
        // Without this, JPEGs at/below the chosen DPI are copied untouched and
        // the JPEG quality knob does nothing (a 200-dpi scan jumped 280 KB -> 600 KB).
        extraFlags: [...gsSettings.extreme.extraFlags, "-dPassThroughJPEGImages=false"],
        downsampleType: "/Bicubic",
        colorDPI: Math.round(30 + q * 270),
        grayDPI: Math.round(30 + q * 270),
        monoDPI: Math.round(72 + q * 228),
        jpegQuality: Math.round(10 + q * 85),
      })

      const targetResults = []
      const targetMinSizes = [] // floors of files that could not reach the target

      for (const [i, file] of req.files.entries()) {
        req.reportProgress?.('file', i + 1, req.files.length)
        totalOriginalSize += file.size

        // Target mode: the normal passes stay lossless (pikepdf + qpdf); all
        // image downsampling is done by the target search below.
        if (targetBytes) compressionLevel = "balanced"
        const fileSettings = gsSettings[compressionLevel] || settings

        const ts             = Date.now()
        const outputFilename  = `${ts}-compressed-${file.originalname}`
        const finalOutputPath = path.join(compressedDir, outputFilename)
        const pass1Path       = path.join(compressedDir, `${ts}-p1-${file.originalname}`)
        const pass2Path       = path.join(compressedDir, `${ts}-p2-${file.originalname}`)
        const pass3Path       = path.join(compressedDir, `${ts}-p3-${file.originalname}`)
        const ladderTmp       = []

        console.log(`\n  ⏳ ${file.originalname} (${formatFileSize(file.size)})`)

        try {
          // ── Pass 1: pikepdf — stream recompression + metadata strip ──
          let pass1Size = Infinity
          let pass1OK   = false
          try {
            const pyCmd = `"${pythonCmd}" "${pythonScript}" "${file.path}" "${pass1Path}" ${compressionLevel}`
            const t1 = passBudget(120000)
            if (t1 < 5000) throw new Error("skipped - request time budget used up")
            const { stdout } = await execPromise(pyCmd, { timeout: t1, maxBuffer: 200 * 1024 * 1024 })
            if (fs.existsSync(pass1Path) && fs.statSync(pass1Path).size > 0) {
              pass1OK   = true
              pass1Size = fs.statSync(pass1Path).size
              console.log(`     Pass1 pikepdf: ${formatFileSize(file.size)} → ${formatFileSize(pass1Size)} (${Math.round((1 - pass1Size / file.size) * 100)}% saved)`)
            }
          } catch (pyErr) {
            console.log(`     Pass1 pikepdf: FAILED - ${pyErr.message.slice(0, 100)}`)
            console.log(`     💡 Fix: pip install pikepdf  (or: pip3 install pikepdf)`)
          }

          // ── Pass 2: Ghostscript — image downsampling + font subsetting ──
          // Feed GS the smaller of (original, pass1) as input
          const gsInput   = (pass1OK && pass1Size < file.size) ? pass1Path : file.path
          let pass2OK     = false
          let pass2Size   = Infinity
          // Ghostscript's pdfwrite flattens fillable form fields into plain page
          // content, so a compressed form could no longer be filled in. Forms go
          // through the lossless passes only.
          let hasForm = false
          let unreadable = false
          try {
            const probe = await PDFLibDocument.load(fs.readFileSync(file.path), { ignoreEncryption: true, updateMetadata: false })
            hasForm = probe.getForm().getFields().length > 0
          } catch (_) {
            unreadable = true
          }
          if (hasForm) console.log(`     Pass2 GS: skipped - PDF has fillable form fields`)
          if (!hasForm && !targetBytes) try {
            const gsCmd = buildGsCommand(gsInput, pass2Path, fileSettings)
            const t2 = passBudget(180000)
            if (t2 < 5000) throw new Error("skipped - request time budget used up")
            await execPromise(gsCmd, { timeout: t2, maxBuffer: 200 * 1024 * 1024 })
            if (fs.existsSync(pass2Path) && fs.statSync(pass2Path).size > 0) {
              pass2OK   = true
              pass2Size = fs.statSync(pass2Path).size
              console.log(`     Pass2 GS:      ${formatFileSize(fs.statSync(gsInput).size)} → ${formatFileSize(pass2Size)}`)
            }
          } catch (gsErr) {
            console.log(`     Pass2 GS: FAILED - ${gsErr.message.slice(0, 80)}`)
          }

          // ── Pass 3: qpdf — stream recompression for text-heavy PDFs ──
          // Best input: smallest of pass1/pass2/original
          const qpdfInput = pickSmallest([
            pass2OK ? { path: pass2Path, size: pass2Size } : null,
            pass1OK ? { path: pass1Path, size: pass1Size } : null,
            { path: file.path, size: file.size },
          ])
          let pass3OK   = false
          let pass3Size = Infinity
          // Target mode far above the target: the search below re-encodes every
          // image from this input anyway and runs qpdf on each try, so a
          // lossless qpdf pass here only cost time (up to 33 s on big scans,
          // saving ~1%). Kept for unreadable files: it is the corruption probe.
          const searchWillRun = targetBytes && !hasForm && !unreadable && qpdfInput.size > targetBytes * 1.25
          if (searchWillRun) console.log(`     Pass3 qpdf: skipped - target search will run`)
          if (!searchWillRun) try {
            const qpdfCmd = `qpdf --compress-streams=y --object-streams=generate --recompress-flate --compression-level=9 --linearize "${qpdfInput.path}" "${pass3Path}"`
            const t3 = passBudget(60000)
            if (t3 < 5000) throw new Error("skipped - request time budget used up")
            await execPromise(qpdfCmd, { timeout: t3, maxBuffer: 200 * 1024 * 1024 })
            if (fs.existsSync(pass3Path) && fs.statSync(pass3Path).size > 0) {
              pass3OK   = true
              pass3Size = fs.statSync(pass3Path).size
              console.log(`     Pass3 qpdf:    ${formatFileSize(qpdfInput.size)} → ${formatFileSize(pass3Size)} (${Math.round((1 - pass3Size / file.size) * 100)}% saved)`)
            }
          } catch (qpdfErr) {
            console.log(`     Pass3 qpdf: FAILED - ${qpdfErr.message.slice(0, 80)}`)
            console.log(`     💡 Fix: apt-get install -y qpdf`)
          }

          // Neither qpdf (strict) nor pdf-lib (lenient) could read it → not a
          // usable PDF. Pass 1 just copies unreadable input and Ghostscript turns
          // it into a blank page, so their "success" proves nothing. Returning
          // the original as "already optimized" (the old behaviour) was misleading.
          if (!pass3OK && unreadable) {
            const err = new Error("No compression pass could read this PDF")
            err.corrupt = true
            throw err
          }

          // ── Pick smallest of all passes — never inflate the file ──
          let winner = pickSmallest([
            pass3OK ? { path: pass3Path, size: pass3Size } : null,
            pass2OK ? { path: pass2Path, size: pass2Size } : null,
            pass1OK ? { path: pass1Path, size: pass1Size } : null,
            { path: file.path, size: file.size },
          ])

          // ── Target mode: biggest file that still fits under the target ──
          let minSizeBytes = null
          if (targetBytes && winner.size > targetBytes && !hasForm) {
            req.reportProgress?.('optimizing', i + 1, req.files.length)
            const lossless = winner
            const searchInput = winner.path
            const cache = new Map()
            let tryNo = 0
            const tryParams = async (qs) => {
              qs = { ...qs, qFactor: 0.05 + ((100 - qs.jpegQuality) / 90) * 2.0 }
              const key = `${qs.colorDPI}-${qs.jpegQuality}`
              if (cache.has(key)) return cache.get(key)
              const tb = passBudget(90000)
              if (tb < 5000) return undefined // out of time: stop searching
              const stepGs = path.join(compressedDir, `${ts}-t${tryNo}-gs.pdf`)
              const stepQ  = path.join(compressedDir, `${ts}-t${tryNo}-q.pdf`)
              tryNo++
              ladderTmp.push(stepGs, stepQ)
              let res = null
              const tGs0 = Date.now()
              let tQ0 = 0
              try {
                await execPromise(buildGsCommand(searchInput, stepGs, qs), { timeout: tb, maxBuffer: 200 * 1024 * 1024 })
                tQ0 = Date.now()
                const tq = passBudget(30000)
                if (tq >= 5000) {
                  try {
                    await execPromise(`qpdf --compress-streams=y --object-streams=generate --recompress-flate --compression-level=9 "${stepGs}" "${stepQ}"`, { timeout: tq, maxBuffer: 200 * 1024 * 1024 })
                  } catch (_) { /* qpdf exit 3 = warnings, file still written */ }
                }
                res = pickSmallest([{ path: stepQ }, { path: stepGs }])
                if (res) res.qs = qs
                console.log(`     Target try ${qs.colorDPI}dpi jpeg${qs.jpegQuality}: ${res ? formatFileSize(res.size) : "no output"} (gs ${((tQ0 - tGs0) / 1000).toFixed(1)}s + qpdf ${((Date.now() - tQ0) / 1000).toFixed(1)}s)`)
              } catch (stepErr) {
                console.log(`     Target try ${qs.colorDPI}dpi jpeg${qs.jpegQuality}: FAILED - ${stepErr.message.slice(0, 80)}`)
              }
              cache.set(key, res)
              return res
            }
            const tryQuality = (q) => tryParams(qualityAt(q))

            // `limit` starts as the user's target. If even the harshest setting
            // can't reach it, the file has a hard floor (text, tables and fonts
            // don't shrink); crushing the images then saves almost nothing, so
            // the limit is relaxed to floor + 15% and the same search finds the
            // best quality inside that, and the floor is reported to the user.
            let limit = targetBytes
            const fitsIn = (r) => r && r.size <= limit
            let best = null       // largest result that fits
            let smallest = winner // fallback when nothing fits
            const consider = (r) => {
              if (!r) return
              if (r.size < smallest.size) smallest = r
              if (fitsIn(r) && (!best || r.size > best.size)) best = r
            }
            let outOfTime = false
            // Within 3% for a real target (500 KB → 485-500 KB): the last 1.5%
            // cost 3 more full Ghostscript runs, ~20 s on a 19 MB scan. The
            // relaxed floor+15% limit is only a soft bound, so 90% is enough there.
            let closeEnough = 0.97
            // Size grows roughly like DPI^2.3, so log(size) is close to linear
            // in log(DPI): guess the q whose DPI should land just under the
            // limit instead of halving the range. Measured on a 19 MB scan to
            // 500 KB: 10 Ghostscript runs (76 s) with bisection. Each guess is
            // kept inside the middle 80% of the bracket so it always shrinks,
            // and a failed try falls back to plain halving.
            const logDpi = (q) => Math.log(30 + 270 * q)
            const qOfLogDpi = (x) => (Math.exp(x) - 30) / 270
            const qKey = (q) => { const p = qualityAt(q); return `${p.colorDPI}-${p.jpegQuality}` }
            const searchBetween = async (lo, hi, loSize, hiSize) => {
              for (let i = 0; i < 6 && !outOfTime && best && best.size < limit * closeEnough; i++) {
                const guess = (aim) => {
                  if (!(loSize > 0 && hiSize > loSize)) return (lo + hi) / 2
                  const f = Math.min(0.9, Math.max(0.1, Math.log(aim / loSize) / Math.log(hiSize / loSize)))
                  return qOfLogDpi(logDpi(lo) + (logDpi(hi) - logDpi(lo)) * f)
                }
                // Two guesses per round on the 2 cores: one aimed just under the
                // limit, one a little lower, so one round usually brackets it.
                const qs = [guess(limit * (1 + closeEnough) / 2), guess(limit * (closeEnough - 0.03))]
                  .filter((q, j, a) => a.findIndex((o) => qKey(o) === qKey(q)) === j)
                  .sort((a, b) => a - b)
                const rs = await Promise.all(qs.map((q) => tryQuality(q)))
                if (rs.some((r) => r === undefined)) outOfTime = true
                rs.forEach((r, j) => {
                  if (r === undefined) return
                  consider(r)
                  if (fitsIn(r)) { if (qs[j] > lo) { lo = qs[j]; loSize = r.size } }
                  else if (qs[j] < hi) { hi = qs[j]; hiSize = r ? r.size : 0 }
                })
                if (qKey(lo) === qKey(hi) || hi - lo < 1e-4) break
              }
            }

            // Both ends at once: the server has 2 cores and the bottom end is
            // needed whenever the top one does not fit (nearly always).
            const [top, bottomEarly] = await Promise.all([tryQuality(1), tryQuality(0)])
            consider(top)
            if (top === undefined) outOfTime = true
            if (top !== undefined && !fitsIn(top)) {
              const bottom = bottomEarly
              consider(bottom)
              if (bottom === undefined) outOfTime = true
              else if (fitsIn(bottom)) {
                // Fits at q=0 but not q=1: search between. Stop once within 1.5%.
                await searchBetween(0, 1, bottom.size, top ? top.size : 0)
              } else if (bottom) {
                // Unreachable: remember the floor, then aim for quality near it.
                minSizeBytes = smallest.size
                limit = Math.max(smallest.size * 1.15, smallest.size + 30 * 1024)
                best = null
                closeEnough = 0.9
                for (const r of [lossless, ...cache.values()]) consider(r)
                console.log(`     Target unreachable: floor ${formatFileSize(minSizeBytes)}, keeping quality up to ${formatFileSize(limit)}`)
                await searchBetween(0, 1, bottom.size, top ? top.size : 0)
              }
            }
            // Fine-tune: integer DPI/JPEG steps are coarse together, so nudge
            // each one alone (JPEG quality first, then DPI) to creep up to just
            // under the limit. Also runs when even q=1 fits (JPEG can go to 100).
            const nudge = async (field, max) => {
              let lo = best.qs[field], hi = max + 1
              for (let i = 0; i < 5 && !outOfTime && hi - lo > 1 && best.size < limit * 0.97; i++) {
                const mid = Math.floor((lo + hi) / 2)
                const qs = { ...best.qs, [field]: mid }
                if (field === "colorDPI") qs.grayDPI = mid
                const r = await tryParams(qs)
                if (r === undefined) { outOfTime = true; break }
                consider(r)
                if (fitsIn(r)) lo = mid; else hi = mid
              }
            }
            if (best?.qs && !minSizeBytes) {
              await nudge("jpegQuality", Math.min(100, best.qs.jpegQuality + 15))
              await nudge("colorDPI", Math.min(300, best.qs.colorDPI + 30))
            }
            winner = best || smallest
          }

          fs.copyFileSync(winner.path, finalOutputPath)
          if (targetBytes) targetResults.push(winner.size <= targetBytes)
          if (minSizeBytes) targetMinSizes.push(minSizeBytes)

          const finalSize       = winner.size
          const savedBytes      = Math.max(0, file.size - finalSize)
          const savedPercentage = Math.round((savedBytes / file.size) * 100)

          console.log(`     ✅ Winner: ${formatFileSize(finalSize)} - saved ${savedPercentage}%`)

          totalCompressedSize += finalSize
          compressedFiles.push({
            filename: outputFilename,
            originalName: file.originalname,
            originalSize: file.size,
            compressedSize: finalSize,
            savedBytes,
            savedPercentage,
            ...(minSizeBytes ? { minSizeKB: Math.ceil(minSizeBytes / 1024) } : {}),
          })

        } catch (fileErr) {
          console.error(`  ❌ ${file.originalname}: ${fileErr.message}`)
          logActivity({ type: "conversion", action: "compress_pdf_file_failed", tool: "compress-pdf",
            filename: file.originalname, fileSize: file.size, error: fileErr.message, ip: req.clientIP, status: "error" })
          if (fileErr.corrupt) {
            corruptFiles.push(file.originalname)
            totalOriginalSize -= file.size
          } else try {
            fs.copyFileSync(file.path, finalOutputPath)
            totalCompressedSize += file.size
            compressedFiles.push({
              filename: outputFilename, originalName: file.originalname,
              originalSize: file.size, compressedSize: file.size,
              savedBytes: 0, savedPercentage: 0,
              warning: "Compression unavailable - original returned",
            })
          } catch (_) {}

        } finally {
          for (const tmp of [pass1Path, pass2Path, pass3Path, ...ladderTmp]) {
            try { if (fs.existsSync(tmp)) fs.unlinkSync(tmp) } catch (_) {}
          }
          try { if (fs.existsSync(file.path)) fs.unlinkSync(file.path) } catch (_) {}
        }
      }

      if (compressedFiles.length === 0) {
        logActivity({ type: "conversion", action: "compress_pdf_failed", tool: "compress-pdf",
          error: corruptFiles.length ? "Damaged PDF" : "No files compressed", ip: req.clientIP, status: "error" })
        try { fs.rmSync(compressedDir, { recursive: true, force: true }) } catch (_) {}
        if (corruptFiles.length) {
          return res.status(422).json({
            error: "CORRUPT_PDF",
            message: "This PDF appears to be damaged or is not a valid PDF, so it could not be compressed. Try re-saving or re-downloading it and upload again.",
            files: corruptFiles,
          })
        }
        return res.status(500).json({ error: "No files were compressed. Ensure pikepdf is installed: pip install pikepdf" })
      }

      const savedPercentage = totalOriginalSize > 0
        ? Math.max(0, Math.round(((totalOriginalSize - totalCompressedSize) / totalOriginalSize) * 100))
        : 0
      // null = no target asked; true only when every file fit under it.
      const targetReached = targetBytes ? targetResults.length > 0 && targetResults.every(Boolean) : null
      // Smallest size the hardest file can reach (shown when the target was missed).
      const minSizeKB = targetMinSizes.length ? Math.ceil(Math.max(...targetMinSizes) / 1024) : null

      logActivity({ type: "conversion", action: "compress_pdf_complete", tool: "compress-pdf",
        conversionType: "compress-pdf", fileCount: compressedFiles.length,
        savedPercentage, originalSize: totalOriginalSize, compressedSize: totalCompressedSize,
        compressionLevel, ip: req.clientIP, status: "success" })

      console.log(`\n📊 SUMMARY: ${compressedFiles.length} files | ${formatFileSize(totalOriginalSize)} → ${formatFileSize(totalCompressedSize)} (${savedPercentage}% saved)\n`)

      // Sizes for the download page when it is reloaded or opened from a shared
      // link (sessionStorage gone) — compress-meta used to report 0% saved.
      try {
        fs.writeFileSync(path.join(compressedDir, ".meta.json"), JSON.stringify({
          createdAt: Date.now(), compressionLevel, totalOriginalSize, compressedSize: totalCompressedSize,
          savedPercentage, files: compressedFiles,
          targetSizeKB, targetReached, minSizeKB, removedPages,
        }))
      } catch (_) {}

      // Attach compressed outputs to the user's "My Files" history when logged in.
      if (req.user) {
        for (const cf of compressedFiles) {
          await recordUserFile({
            userId: req.user.id,
            plan: req.user.plan,
            tool: "compress-pdf",
            originalName: cf.originalName,
            jobId,
            storedPath: path.join(compressedDir, cf.filename),
            downloadUrl: `/api/download-compressed/${jobId}`,
            fileSize: cf.compressedSize,
          })
        }
      }

      res.json({
        success: true,
        message: `${compressedFiles.length} PDF(s) compressed successfully`,
        jobId, fileCount: compressedFiles.length,
        totalOriginalSize, compressedSize: totalCompressedSize,
        savedPercentage, compressionLevel,
        expectedReduction: settings.expectedReduction,
        targetSizeKB, targetReached, minSizeKB, removedPages,
        files: compressedFiles,
        damagedFiles: corruptFiles,
      })

    } catch (error) {
      console.error("❌ Compress PDF Batch Error:", error)
      if (req.files) {
        for (const file of req.files) {
          try { if (fs.existsSync(file.path)) fs.unlinkSync(file.path) } catch (_) {}
        }
      }
      logActivity({ type: "conversion", action: "compress_pdf_failed", tool: "compress-pdf",
        error: error.message, ip: req.clientIP, status: "error" })
      res.status(500).json({ error: "Failed to compress PDFs", details: error.message })
    }
  })

  // GET /api/compress-meta/:jobId — used by download.js on page refresh / shared link
  app.get("/api/compress-meta/:jobId", async (req, res) => {
    try {
      const { jobId } = req.params
      const compressedDir = path.join(__dirname, "..", "compressed", jobId)
      if (!fs.existsSync(compressedDir)) return res.status(404).json({ error: "Job not found or expired" })
      const files = fs.readdirSync(compressedDir).filter((f) => f.endsWith(".pdf"))
      if (files.length === 0) return res.status(404).json({ error: "No compressed PDFs found" })
      try {
        const meta = JSON.parse(fs.readFileSync(path.join(compressedDir, ".meta.json"), "utf8"))
        return res.json({ success: true, jobId, fileCount: meta.files.length, ...meta,
          fileName: meta.files.length === 1 ? meta.files[0].originalName : undefined })
      } catch (_) {} // older jobs without .meta.json → sizes of the stored files only
      let totalSize = 0
      const fileList = files.map((f) => {
        const size = fs.statSync(path.join(compressedDir, f)).size
        totalSize += size
        return { filename: f, compressedSize: size }
      })
      res.json({ success: true, jobId, fileCount: files.length, compressedSize: totalSize,
        totalOriginalSize: totalSize, savedPercentage: 0, files: fileList })
    } catch (error) {
      res.status(500).json({ error: error.message })
    }
  })
}
