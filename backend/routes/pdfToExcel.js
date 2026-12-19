const path = require('path')
const fs = require('fs')
const util = require('util')
const archiver = require('archiver')
const { genJobId, safeUnlink } = require('../services/files')
const { ocrPdfWords, PDF_EXCEL_OCR_MAX_PAGES } = require('../services/ocr')

const scriptPath = path.join(__dirname, "..", "pdf_to_excel_converter.py")

// The script exits 1 for "no content" as well as for errors, and
// execPromise rejects on any non-zero exit — so the NO_TABLES_FOUND
// branch never ran and every failure (even crashes) was reported as
// "scanned PDF". Read stdout whatever the exit code.
const { execFile } = require("child_process")
const PY_BIN = process.env.PYTHON_BIN || (process.platform === "win32" ? "python" : "python3")
async function runConverter(args) {
  // UTF-8 stdout: printing a non-Latin file name crashed the script
  // with "'charmap' codec can't encode characters" on non-UTF-8 locales.
  const r = await util.promisify(execFile)(PY_BIN, [scriptPath, ...args], {
    timeout: 180000, maxBuffer: 100 * 1024 * 1024,
    env: { ...process.env, PYTHONIOENCODING: "utf-8", PYTHONUTF8: "1" },
  }).catch((e) => e)
  if (r && r.killed) return "TIMEOUT"
  return String((r && r.stdout) || "")
}


module.exports = function registerPdfToExcel({
  conversionPost, upload, fileSizeLimiter, batchLimiter, dailyConversionLimiter,
  fileValidation, virusScan, optionalAuth, logActivity, recordUserFile, app,
}) {
  // PDF to Excel Conversion using pdfplumber
  conversionPost("/api/pdf-to-excel", upload.array("files", 500), fileSizeLimiter("pdf-to-excel"), batchLimiter("pdf-to-excel"), dailyConversionLimiter(), fileValidation, virusScan, optionalAuth, async (req, res) => {
    req.reportProgress?.('processing')
    try {
      if (!req.files || req.files.length === 0) {
        return res.status(400).json({ error: "No PDF files uploaded" })
      }

      logActivity({
        type: "upload",
        action: "pdf_uploaded",
        tool: "pdf-to-excel",
        fileCount: req.files.length,
        ip: req.clientIP,
        userAgent: req.headers["user-agent"],
        status: "processing",
      })

      console.log(`PDF to Excel - ${req.files.length} file(s) received`)

      const noContentFiles = []
      const failedFiles = []

      const jobId = genJobId()
      const convertedDir = path.join(__dirname, "..", "converted", jobId)

      if (!fs.existsSync(convertedDir)) {
        fs.mkdirSync(convertedDir, { recursive: true })
      }

      const convertedFiles = []

      for (let i = 0; i < req.files.length; i++) {
        req.reportProgress?.('file', i + 1, req.files.length)
        const file = req.files[i]
        const ext = path.extname(file.originalname).toLowerCase()

        if (ext !== ".pdf") {
          console.log(`Skipping non-PDF file: ${file.originalname}`)
          if (fs.existsSync(file.path)) {
            fs.unlinkSync(file.path)
          }
          continue
        }

        // Suffix duplicates so same-named PDFs in one batch don't overwrite each other.
        const rawBase = path.basename(file.originalname, ext)
        let baseName = rawBase
        for (let n = 2; fs.existsSync(path.join(convertedDir, `${baseName}.xlsx`)); n++) baseName = `${rawBase} (${n})`
        const outputFilename = `${baseName}.xlsx`
        const expectedOutputPath = path.join(convertedDir, outputFilename)

        try {
          console.log(`Converting: ${file.originalname} to Excel...`)

          const inputPath = file.path.replace(/\\/g, '/')
          const outputPath = expectedOutputPath.replace(/\\/g, '/')

          // Ensure temp directory exists
          const tempDir = path.join(__dirname, "..", 'temp')
          if (!fs.existsSync(tempDir)) {
            fs.mkdirSync(tempDir, { recursive: true })
          }

          let stdout = await runConverter([inputPath, outputPath])
          let usedOcr = false

          // Scanned PDF (no text layer): OCR the pages and lay the recognised
          // words out on a grid — used to be a flat "not supported" for ~27%
          // of all PDF→Excel requests.
          if (stdout.includes("NO_TABLES_FOUND")) {
            const pages = await ocrPdfWords(file.path, PDF_EXCEL_OCR_MAX_PAGES)
            if (pages.some((p) => p.length)) {
              const wordsPath = path.join(tempDir, `words_${jobId}_${i}.json`)
              fs.writeFileSync(wordsPath, JSON.stringify(pages))
              try {
                stdout = await runConverter([inputPath, outputPath, wordsPath])
              } finally {
                await safeUnlink(wordsPath)
              }
              usedOcr = stdout.includes("SUCCESS")
            }
          }

          if (stdout.includes("SUCCESS") && fs.existsSync(expectedOutputPath)) {
            const stats = fs.statSync(expectedOutputPath)
            convertedFiles.push({
              filename: outputFilename,
              originalName: file.originalname,
              fileSize: stats.size,
              originalSize: file.size,
              ocr: usedOcr,
            })
            console.log(`✓ Converted${usedOcr ? " (OCR)" : ""}: ${file.originalname} -> ${outputFilename}`)
          } else if (stdout.includes("NO_TABLES_FOUND")) {
            noContentFiles.push(file.originalname)
            console.log(`⚠ No text found (even with OCR): ${file.originalname}`)
          } else {
            failedFiles.push(file.originalname)
            console.error(`✗ PDF→Excel failed for ${file.originalname}: ${stdout.slice(-400)}`)
          }

          // Cleanup original file
          if (fs.existsSync(file.path)) {
            fs.unlinkSync(file.path)
          }

        } catch (convError) {
          console.error(`✗ Error converting ${file.originalname}:`, convError.message)
          failedFiles.push(file.originalname)

          if (fs.existsSync(file.path)) {
            fs.unlinkSync(file.path)
          }
        }
      }

      if (convertedFiles.length === 0) {
        if (fs.existsSync(convertedDir)) {
          fs.rmSync(convertedDir, { recursive: true, force: true })
        }

        // Only "nothing readable, even after OCR" is the user's input problem
        // (422, logged as a warning); anything else is our failure (500).
        const noContent = noContentFiles.length > 0 && failedFiles.length === 0
        logActivity({
          type: "conversion",
          action: noContent ? "pdf_to_excel_no_content" : "pdf_to_excel_failed",
          tool: "pdf-to-excel",
          error: noContent ? "No text found, even with OCR" : `Conversion failed: ${failedFiles.join(", ")}`,
          ip: req.clientIP,
          status: noContent ? "warning" : "error",
        })

        if (noContent) {
          return res.status(422).json({
            error: "NO_EXTRACTABLE_CONTENT",
            code: "NO_EXTRACTABLE_CONTENT",
            message: "We couldn't find any text in this PDF, even with OCR. It may be blank, a photo, or handwritten.",
          })
        }
        return res.status(500).json({
          error: "CONVERSION_FAILED",
          message: "We couldn't convert this PDF. It may be damaged or password-protected - please try another file.",
        })
      }

      logActivity({
        type: "conversion",
        action: "pdf_to_excel_complete",
        tool: "pdf-to-excel",
        conversionType: "pdf-to-excel",
        fileCount: convertedFiles.length,
        jobId: jobId,
        ip: req.clientIP,
        status: "success",
      })

      if (req.user) {
        for (const cf of convertedFiles) {
          await recordUserFile({
            userId: req.user.id, plan: req.user.plan, tool: "pdf-to-excel",
            originalName: cf.filename, jobId,
            storedPath: path.join(convertedDir, cf.filename),
            downloadUrl: `/api/download-excel/${jobId}`,
            fileSize: cf.fileSize,
          }).catch(() => {})
        }
      }

      res.json({
        success: true,
        message: `${convertedFiles.length} PDF file(s) converted to Excel successfully`,
        jobId: jobId,
        fileCount: convertedFiles.length,
        files: convertedFiles,
        ocrUsed: convertedFiles.some((f) => f.ocr),
      })

    } catch (error) {
      console.error("PDF to Excel Error:", error)

      if (req.files) {
        for (const file of req.files) {
          if (fs.existsSync(file.path)) {
            fs.unlinkSync(file.path)
          }
        }
      }

      logActivity({
        type: "conversion",
        action: "pdf_to_excel_failed",
        tool: "pdf-to-excel",
        error: error.message,
        ip: req.clientIP,
        status: "error",
      })

      res.status(500).json({
        error: "Failed to convert PDF to Excel",
        details: error.message,
      })
    }
  })

  // Download endpoint for PDF to Excel
  app.get("/api/download-excel/:jobId", async (req, res) => {
    try {
      const { jobId } = req.params
      const convertedDir = path.join(__dirname, "..", "converted", jobId)

      if (!fs.existsSync(convertedDir)) {
        return res.status(404).json({ error: "Files not found or expired" })
      }

      const files = fs.readdirSync(convertedDir).filter(f => f.endsWith('.xlsx'))

      if (files.length === 0) {
        return res.status(404).json({ error: "No converted Excel files available" })
      }

      if (files.length === 1) {
        const filePath = path.join(convertedDir, files[0])

        res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')

        return res.download(filePath, files[0], (err) => {
          if (err) console.error("Download error:", err)

          setTimeout(() => {
            try {
              if (fs.existsSync(convertedDir)) {
                // kept so the user can download again — sweepOldFiles() deletes it after 1h
              }
            } catch (e) {}
          }, 5000)
        })
      }

      // Multiple files - ZIP
      const zipFilename = `excel-files-${jobId}.zip`
      const zipPath = path.join(__dirname, "..", "downloads", zipFilename)

      if (!fs.existsSync(path.join(__dirname, "..", "downloads"))) {
        fs.mkdirSync(path.join(__dirname, "..", "downloads"), { recursive: true })
      }

      const output = fs.createWriteStream(zipPath)
      const archive = archiver("zip", { zlib: { level: 9 } })

      await new Promise((resolve, reject) => {
        output.on("close", resolve)
        output.on("error", reject)
        archive.on("error", reject)
        archive.pipe(output)
        files.forEach(file => archive.file(path.join(convertedDir, file), { name: file }))
        archive.finalize()
      })

      res.download(zipPath, zipFilename, (err) => {
        setTimeout(() => {
          try {
            if (fs.existsSync(zipPath)) fs.unlinkSync(zipPath)
            // kept so the user can download again — sweepOldFiles() deletes it after 1h
          } catch (e) {}
        }, 5000)
      })

    } catch (error) {
      console.error("Download error:", error)
      if (!res.headersSent) {
        res.status(500).json({ error: "Download failed", details: error.message })
      }
    }
  })
}
