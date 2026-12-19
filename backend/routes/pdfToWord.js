const path = require('path')
const fs = require('fs')
const archiver = require('archiver')
const { genJobId } = require('../services/files')
const { getLibreOfficePath, runLibreOffice } = require('../services/office')
const { execPromise } = require('../services/processRunner')
const { PDFDocument: PDFLibDocument } = require('pdf-lib')

module.exports = function registerPdfToWord({
  conversionPost, upload, fileSizeLimiter, batchLimiter, dailyConversionLimiter,
  fileValidation, virusScan, optionalAuth, logActivity, recordUserFile, app,
}) {
  // ── PDF TO WORD CONVERSION ENDPOINT ──────────────────────────────────────────
  conversionPost("/api/pdf-to-word", upload.array("files", 500), fileSizeLimiter("pdf-to-word"), batchLimiter("pdf-to-word"), dailyConversionLimiter(), fileValidation, virusScan, optionalAuth, async (req, res) => {
    req.reportProgress?.('processing')
    try {
      if (!req.files || req.files.length === 0) {
        return res.status(400).json({ error: "No PDF files uploaded" })
      }

      logActivity({
        type: "upload",
        action: "pdfs_uploaded",
        tool: "pdf-to-word",
        fileCount: req.files.length,
        ip: req.clientIP,
        userAgent: req.headers["user-agent"],
        status: "processing",
      })

      console.log(`PDF to Word - ${req.files.length} file(s) received`)

      const jobId = genJobId()
      const convertedDir = path.join(__dirname, "..", "converted", jobId)
      if (!fs.existsSync(convertedDir)) {
        fs.mkdirSync(convertedDir, { recursive: true })
      }

      // Path to Python converter script (same folder as server.js)
      const PYTHON_SCRIPT = path.join(__dirname, "..", "pdf_to_word_converter.py")
      // Allow override via .env: PYTHON_BIN=python3 or PYTHON_BIN=python
      // Auto-detect: Windows uses "python", Linux/Mac use "python3"
      const PYTHON_BIN = process.env.PYTHON_BIN || (process.platform === "win32" ? "python" : "python3")

      const libreOfficePath = getLibreOfficePath()
      const convertedFiles = []
      const errors = []

      for (const [i, file] of req.files.entries()) {
        req.reportProgress?.('file', i + 1, req.files.length)
        if (file.mimetype !== "application/pdf") {
          console.log(`Skipping non-PDF: ${file.originalname}`)
          if (fs.existsSync(file.path)) fs.unlinkSync(file.path)
          continue
        }

        // originalname is already made shell-safe by safeUploadName(), so keep
        // non-Latin names (the old [^\w] filter turned "請求書" into "___").
        // Suffix duplicates so two files with the same name in one batch don't
        // overwrite each other.
        const rawBase = path.basename(file.originalname, path.extname(file.originalname))
        let baseName = rawBase.replace(/["`$\\]/g, "_").trim() || "converted"
        for (let n = 2; convertedFiles.some((c) => c.filename === `${baseName}.docx`); n++) {
          baseName = `${rawBase} (${n})`
        }
        const outputFilename = `${baseName}.docx`
        const outputPath = path.join(convertedDir, outputFilename)

        let converted = false
        let engine = ""

        // ── Strategy 1: Python pdf2docx (best layout preservation) ──────────
        if (fs.existsSync(PYTHON_SCRIPT)) {
          try {
            console.log(`[pdf2docx] Converting: ${file.originalname}`)

            // FIX #3: Use forward slashes for cross-platform shell safety
            const safePdfPath = file.path.replace(/\\/g, "/")
            const safeDocxPath = outputPath.replace(/\\/g, "/")
            const pyCmd = `"${PYTHON_BIN}" "${PYTHON_SCRIPT}" "${safePdfPath}" "${safeDocxPath}"`

            const { stdout, stderr } = await execPromise(pyCmd, {
              // 3 min, NOT 5: nginx cuts the request at 300s (proxy_read_timeout),
              // so a 5-minute wait here meant the LibreOffice fallback below
              // could never answer before the visitor got a gateway error.
              timeout: 180000,
              maxBuffer: 100 * 1024 * 1024,
            })

            // Log warnings from Python (e.g. scanned PDF notice)
            if (stderr && stderr.includes("WARNING:scanned_pdf")) {
              console.warn(`[pdf2docx] ⚠ Scanned PDF detected: ${file.originalname} - text extraction may be limited`)
            }
            if (stderr && !stderr.includes("WARNING:scanned_pdf")) {
              console.warn(`[pdf2docx] stderr: ${stderr}`)
            }

            if (stdout.includes("SUCCESS") && fs.existsSync(outputPath) && fs.statSync(outputPath).size > 1000) {
              converted = true
              engine = stdout.includes("pdf2docx") ? "pdf2docx" : "pdfplumber"
              console.log(`✓ [${engine}] Converted: ${file.originalname}`)
            } else {
              console.warn(`[pdf2docx] Script ran but output invalid. stdout: ${stdout}`)
            }
          } catch (pyErr) {
            console.warn(`[pdf2docx] Python conversion failed: ${pyErr.message}`)
          }
        } else {
          console.warn(`Python script not found at: ${PYTHON_SCRIPT}`)
        }

        // ── Strategy 2: LibreOffice fallback ────────────────────────────────
        if (!converted) {
          try {
            console.log(`[LibreOffice] Fallback conversion: ${file.originalname}`)

            // --infilter=writer_pdf_import is REQUIRED: without it LibreOffice opens a
            // PDF in Draw, which has no .docx export, and every fallback died with
            // "Error: no export filter" (so "all engines exhausted" for any PDF the
            // Python engine could not finish). No spaces/quotes inside the filter name.
            const loCmd = `"${libreOfficePath}" --headless --infilter=writer_pdf_import --convert-to docx --outdir "${convertedDir}" "${file.path}"`

            await runLibreOffice(loCmd, {
              timeout: 100000,
              maxBuffer: 100 * 1024 * 1024,
            })

            // FIX #2: LibreOffice names output after the INPUT file's basename (the temp upload name),
            // not the original filename. We must search for what LibreOffice actually created.
            // Use path.win32.basename to correctly handle both Windows and Unix paths.
            const tempBaseName = path.basename(file.path).replace(/\.[^.]+$/, "")
            const loOutputPath = path.join(convertedDir, `${tempBaseName}.docx`)

            if (fs.existsSync(loOutputPath)) {
              // Rename to our desired output filename (original name without timestamp prefix)
              if (loOutputPath !== outputPath) {
                fs.renameSync(loOutputPath, outputPath)
              }
              converted = true
              engine = "libreoffice"
              console.log(`✓ [LibreOffice] Converted: ${file.originalname}`)
            } else {
              // Also scan the directory for any newly created .docx (safety net)
              const allDocx = fs.readdirSync(convertedDir).filter(f => f.endsWith(".docx"))
              const newest = allDocx
                .map(f => ({ f, mt: fs.statSync(path.join(convertedDir, f)).mtimeMs }))
                .sort((a, b) => b.mt - a.mt)[0]

              if (newest && newest.mt > Date.now() - 30000) {
                const foundPath = path.join(convertedDir, newest.f)
                if (foundPath !== outputPath) fs.renameSync(foundPath, outputPath)
                converted = true
                engine = "libreoffice"
                console.log(`✓ [LibreOffice] Converted (found by scan): ${file.originalname}`)
              } else {
                console.error(`[LibreOffice] Output file not found. Expected: ${loOutputPath}`)
              }
            }
          } catch (loErr) {
            console.error(`[LibreOffice] Failed: ${loErr.message}`)
          }
        }

        // ── Final check ──────────────────────────────────────────────────────
        if (converted && fs.existsSync(outputPath)) {
          const stats = fs.statSync(outputPath)

          let pageCount = 1
          try {
            const pdfBytes = fs.readFileSync(file.path)
            const pdfDoc = await PDFLibDocument.load(pdfBytes, { ignoreEncryption: true })
            pageCount = pdfDoc.getPageCount()
          } catch (_) {}

          convertedFiles.push({
            filename: outputFilename,
            originalName: file.originalname,
            fileSize: stats.size,
            pageCount,
            engine,
          })

          console.log(`   Pages: ${pageCount}, Size: ${(stats.size / 1024).toFixed(1)} KB, Engine: ${engine}`)
        } else {
          console.error(`✗ All strategies failed for: ${file.originalname}`)
          errors.push({ file: file.originalname, error: "Conversion failed - all engines exhausted" })
        }

        // Cleanup uploaded PDF
        try {
          if (fs.existsSync(file.path)) fs.unlinkSync(file.path)
        } catch (_) {}
      }

      // All files failed
      if (convertedFiles.length === 0) {
        try {
          if (fs.existsSync(convertedDir)) fs.rmSync(convertedDir, { recursive: true, force: true })
        } catch (_) {}

        // No engine errors means nothing was extractable — almost always a
        // scanned/image PDF. Treat that as a "warning" (not a server error) and
        // point the user at OCR. A real engine failure stays an error.
        const isScannedInput = errors.length === 0

        logActivity({
          type: "conversion",
          action: isScannedInput ? "pdf_to_word_no_content" : "pdf_to_word_failed",
          tool: "pdf-to-word",
          error: isScannedInput
            ? "No extractable text (likely scanned PDF)"
            : errors.map(e => e.error).join("; "),
          ip: req.clientIP,
          status: isScannedInput ? "warning" : "error",
        })

        if (isScannedInput) {
          return res.status(422).json({
            error: "We couldn't find any selectable text in this PDF.",
            code: "NO_EXTRACTABLE_CONTENT",
            details: "This looks like a scanned or image-based PDF. Run it through our OCR PDF tool first to make the text selectable, then convert again.",
          })
        }

        return res.status(500).json({
          error: "No files were converted successfully.",
          details: errors.map(e => e.error).join("; "),
        })
      }

      logActivity({
        type: "conversion",
        action: "pdf_to_word_complete",
        tool: "pdf-to-word",
        conversionType: "pdf-to-word",
        fileCount: convertedFiles.length,
        jobId,
        ip: req.clientIP,
        status: "success",
      })

      if (req.user) {
        for (const cf of convertedFiles) {
          await recordUserFile({
            userId: req.user.id, plan: req.user.plan, tool: "pdf-to-word",
            originalName: cf.filename, jobId,
            storedPath: path.join(convertedDir, cf.filename),
            downloadUrl: `/api/download-word/${jobId}`,
            fileSize: cf.fileSize,
          }).catch(() => {})
        }
      }

      res.json({
        success: true,
        message: `${convertedFiles.length} PDF(s) converted to Word`,
        jobId,
        fileCount: convertedFiles.length,
        files: convertedFiles,
        errors: errors.length > 0 ? errors : undefined,
      })
    } catch (error) {
      console.error("PDF to Word Error:", error)

      if (req.files) {
        for (const file of req.files) {
          try {
            if (fs.existsSync(file.path)) fs.unlinkSync(file.path)
          } catch (_) {}
        }
      }

      logActivity({
        type: "conversion",
        action: "pdf_to_word_failed",
        tool: "pdf-to-word",
        error: error.message,
        ip: req.clientIP,
        status: "error",
      })

      res.status(500).json({
        error: "Failed to convert PDF to Word",
        details: error.message,
      })
    }
  })

  // ── DOWNLOAD ENDPOINT FOR PDF TO WORD ────────────────────────────────────────
  app.get("/api/download-word/:jobId", async (req, res) => {
    try {
      const { jobId } = req.params
      const convertedDir = path.join(__dirname, "..", "converted", jobId)

      if (!fs.existsSync(convertedDir)) {
        logActivity({
          type: "download",
          action: "download_failed",
          jobId: jobId,
          error: "Files not found or expired",
          ip: req.clientIP,
          status: "warning",
        })
        return res.status(404).json({ error: "Files not found or expired. Please convert again." })
      }

      const files = fs.readdirSync(convertedDir).filter(f => f.endsWith(".docx"))

      if (files.length === 0) {
        return res.status(404).json({ error: "No converted Word files available" })
      }

      // ── Single file: direct download ──
      if (files.length === 1) {
        const filePath = path.join(convertedDir, files[0])
        const originalName = files[0]

        logActivity({
          type: "download",
          action: "file_downloaded",
          jobId: jobId,
          filename: originalName,
          ip: req.clientIP,
          userAgent: req.headers["user-agent"],
          status: "success",
        })

        res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.wordprocessingml.document")
        res.setHeader("Content-Disposition", `attachment; filename="${encodeURIComponent(originalName)}"`)

        return res.download(filePath, originalName, (err) => {
          if (err) {
            console.error("Download error:", err)
            if (!res.headersSent) {
              res.status(500).json({ error: "Download failed" })
            }
          }
          setTimeout(() => {
            try {
              if (fs.existsSync(convertedDir)) {
                // kept so the user can download again — sweepOldFiles() deletes it after 1h
              }
            } catch (cleanupErr) {
              console.log("Cleanup error:", cleanupErr)
            }
          }, 5000)
        })
      }

      // ── Multiple files: ZIP ──
      const zipFilename = `converted-word-documents-${jobId}.zip`
      const downloadsDir = path.join(__dirname, "..", "downloads")
      const zipPath = path.join(downloadsDir, zipFilename)

      if (!fs.existsSync(downloadsDir)) {
        fs.mkdirSync(downloadsDir, { recursive: true })
      }

      const output = fs.createWriteStream(zipPath)
      const archive = archiver("zip", { zlib: { level: 9 } })

      await new Promise((resolve, reject) => {
        output.on("close", resolve)
        output.on("error", reject)
        archive.on("error", reject)
        archive.pipe(output)
        files.forEach((file) => {
          archive.file(path.join(convertedDir, file), { name: file })
        })
        archive.finalize()
      })

      logActivity({
        type: "download",
        action: "zip_downloaded",
        jobId: jobId,
        fileCount: files.length,
        ip: req.clientIP,
        userAgent: req.headers["user-agent"],
        status: "success",
      })

      res.download(zipPath, zipFilename, (err) => {
        if (err) console.error("Download error:", err)
        setTimeout(() => {
          try {
            if (fs.existsSync(zipPath)) fs.unlinkSync(zipPath)
            // kept so the user can download again — sweepOldFiles() deletes it after 1h
          } catch (cleanupErr) {
            console.log("Cleanup error:", cleanupErr)
          }
        }, 5000)
      })
    } catch (error) {
      console.error("Download Word Error:", error)

      logActivity({
        type: "download",
        action: "download_failed",
        jobId: req.params.jobId,
        error: error.message,
        ip: req.clientIP,
        status: "error",
      })

      if (!res.headersSent) {
        res.status(500).json({ error: "Failed to download files", details: error.message })
      }
    }
  })
}
