const path = require('path')
const fs = require('fs')
const { genJobId } = require('../services/files')
const { loadPdfForEditing, decryptPdfInPlace, getGhostscriptPath } = require('../services/pdf')
const { execPromise } = require('../services/processRunner')
const { PDFDocument: PDFLibDocument } = require('pdf-lib')

module.exports = function registerSplitPdf({
  conversionPost, upload, fileSizeLimiter, fileValidation, optionalAuth, logActivity,
  dailyConversionLimiter, virusScan, recordUserFile, app,
}) {

  // ============================================
  // SPLIT PDF ENDPOINTS
  // ============================================

  // Analyze PDF and generate thumbnails
  conversionPost("/api/analyze-pdf", upload.single("file"), fileSizeLimiter("split-pdf"), fileValidation, optionalAuth, async (req, res) => {
    req.reportProgress?.('processing')
    try {
      if (!req.file) {
        return res.status(400).json({ error: "No PDF file uploaded" })
      }

      logActivity({
        type: "upload",
        action: "pdf_uploaded",
        tool: "split-pdf",
        filename: req.file.originalname,
        fileSize: req.file.size,
        ip: req.clientIP,
        userAgent: req.headers["user-agent"],
        status: "processing",
      })

      console.log("Analyze PDF - File received:", req.file.originalname)

      const inputPath = req.file.path
      const jobId = genJobId()
      const thumbnailDir = path.join(__dirname, "..", "uploads", "thumbnails", jobId)

      if (!fs.existsSync(thumbnailDir)) {
        fs.mkdirSync(thumbnailDir, { recursive: true })
      }

      try {
        // Throws PASSWORD_PROTECTED / CORRUPT_PDF (was: garbage "success" for locked files).
        const pdfDoc = await loadPdfForEditing(inputPath, req.file.originalname)
        const pageCount = pdfDoc.getPageCount()

        console.log(`PDF has ${pageCount} pages`)

        // Owner-locked AES-256 (R5) files: Ghostscript renders nothing, so the
        // Split page showed blank thumbnails. Real open passwords were already
        // rejected by loadPdfForEditing above.
        await decryptPdfInPlace(inputPath)

        const gsPath = getGhostscriptPath()
        const thumbnails = []

        try {
          const outputPattern = path.join(thumbnailDir, `page-%d.png`)
          const command = `"${gsPath}" -dNOPAUSE -dBATCH -dSAFER -sDEVICE=png16m -r36 -dFirstPage=1 -dLastPage=${Math.min(pageCount, 50)} -sOutputFile="${outputPattern}" "${inputPath}"`

          await execPromise(command, {
            timeout: 60000,
            maxBuffer: 50 * 1024 * 1024,
          })

          for (let i = 1; i <= Math.min(pageCount, 50); i++) {
            const thumbPath = path.join(thumbnailDir, `page-${i}.png`)
            if (fs.existsSync(thumbPath)) {
              thumbnails.push({
                pageNumber: i,
                url: `/uploads/thumbnails/${jobId}/page-${i}.png`,
              })
            }
          }

          console.log(`Generated ${thumbnails.length} thumbnails`)
        } catch (gsError) {
          console.error("Ghostscript thumbnail generation failed:", gsError)
        }

        // (No "-original.pdf" copy any more: nothing ever read it, it only kept
        // the user's document on disk.)
        if (fs.existsSync(inputPath)) {
          fs.unlinkSync(inputPath)
        }

        logActivity({
          type: "conversion",
          action: "pdf_analyzed",
          tool: "split-pdf",
          filename: req.file.originalname,
          pageCount: pageCount,
          jobId: jobId,
          ip: req.clientIP,
          status: "success",
        })

        res.json({
          success: true,
          jobId: jobId,
          pageCount: pageCount,
          thumbnails: thumbnails,
        })
      } catch (pdfError) {
        console.error("PDF analysis error:", pdfError)

        if (fs.existsSync(inputPath)) {
          fs.unlinkSync(inputPath)
        }

        logActivity({
          type: "conversion",
          action: "pdf_analyze_failed",
          tool: "split-pdf",
          filename: req.file.originalname,
          error: pdfError.message,
          ip: req.clientIP,
          status: "error",
        })

        if (pdfError.code) {
          return res.status(422).json({ error: pdfError.code, message: pdfError.message, fileName: pdfError.fileName })
        }
        res.status(500).json({
          error: "Failed to analyze PDF",
          details: pdfError.message,
        })
      }
    } catch (error) {
      console.error("Error:", error)

      logActivity({
        type: "conversion",
        action: "pdf_analyze_failed",
        tool: "split-pdf",
        error: error.message,
        ip: req.clientIP,
        status: "error",
      })

      res.status(500).json({ error: error.message })
    }
  })

  // Split PDF - Extract specific pages
  conversionPost("/api/split-pdf", upload.single("file"), fileSizeLimiter("split-pdf"), dailyConversionLimiter(), fileValidation, virusScan, optionalAuth, async (req, res) => {
    req.reportProgress?.('processing')
    try {
      if (!req.file) {
        return res.status(400).json({ error: "No PDF file uploaded" })
      }

      logActivity({
        type: "upload",
        action: "pdf_uploaded",
        tool: "split-pdf",
        filename: req.file.originalname,
        fileSize: req.file.size,
        ip: req.clientIP,
        userAgent: req.headers["user-agent"],
        status: "processing",
      })

      console.log("Split PDF - File received:", req.file.originalname)

      let selectedPages = []
      try {
        selectedPages = JSON.parse(req.body.pages || "[]")
      } catch (e) {
        if (fs.existsSync(req.file.path)) fs.unlinkSync(req.file.path)
        return res.status(400).json({ error: "Invalid pages parameter" })
      }
      // Whole numbers only, no repeats: a crafted list like [1,1,1,…×100000] used
      // to be copied page by page (CPU/memory abuse) and 1.5 / "x" crashed with a 500.
      if (!Array.isArray(selectedPages)) selectedPages = []
      selectedPages = [...new Set(selectedPages.map(Number).filter((p) => Number.isInteger(p) && p >= 1))]

      if (selectedPages.length === 0) {
        if (fs.existsSync(req.file.path)) fs.unlinkSync(req.file.path)
        return res.status(400).json({ error: "No pages selected for extraction" })
      }

      console.log(`Extracting pages: ${selectedPages.join(", ")}`)

      const inputPath = req.file.path
      const jobId = genJobId()
      const outputDir = path.join(__dirname, "..", "uploads")
      const baseName = path.basename(req.file.originalname, path.extname(req.file.originalname))
      const outputFilename = `${jobId}-split-${baseName}.pdf`
      const outputPath = path.join(outputDir, outputFilename)

      try {
        const pdfDoc = await loadPdfForEditing(inputPath, req.file.originalname)

        const newPdfDoc = await PDFLibDocument.create()

        const totalPages = pdfDoc.getPageCount()

        const validPages = selectedPages.filter(p => p >= 1 && p <= totalPages)

        if (validPages.length === 0) {
          const e = new Error("None of the selected pages exist in this PDF.")
          e.code = "NO_VALID_PAGES"
          throw e
        }

        const pageIndices = validPages.map(p => p - 1)
        const copiedPages = await newPdfDoc.copyPages(pdfDoc, pageIndices)

        copiedPages.forEach(page => {
          newPdfDoc.addPage(page)
        })

        req.reportProgress?.('saving')
        const newPdfBytes = await newPdfDoc.save()
        fs.writeFileSync(outputPath, newPdfBytes)

        console.log(`Split PDF created: ${outputFilename} with ${validPages.length} pages`)

        if (fs.existsSync(inputPath)) {
          fs.unlinkSync(inputPath)
        }

        const stats = fs.statSync(outputPath)

        // Attach to the user's "My Files" history when logged in (optionalAuth).
        if (req.user) {
          await recordUserFile({
            userId: req.user.id,
            plan: req.user.plan,
            tool: "split-pdf",
            originalName: `split-${baseName}.pdf`,
            jobId,
            storedPath: path.resolve(outputPath),
            downloadUrl: `/uploads/${outputFilename}`,
            fileSize: stats.size,
          })
        }

        logActivity({
          type: "conversion",
          action: "split_pdf_complete",
          tool: "split-pdf",
          conversionType: "split-pdf",
          filename: req.file.originalname,
          pageCount: validPages.length,
          jobId: jobId,
          ip: req.clientIP,
          status: "success",
        })

        res.json({
          success: true,
          message: `Successfully extracted ${validPages.length} page(s) from PDF`,
          jobId: jobId,
          downloadUrl: `/uploads/${outputFilename}`,
          convertedName: outputFilename,
          pageCount: validPages.length,
          extractedPages: validPages,
          originalPages: totalPages,
          fileSize: stats.size,
        })
      } catch (splitError) {
        console.error("PDF split error:", splitError)

        if (fs.existsSync(inputPath)) {
          fs.unlinkSync(inputPath)
        }

        logActivity({
          type: "conversion",
          action: "split_pdf_failed",
          tool: "split-pdf",
          filename: req.file.originalname,
          error: splitError.message,
          ip: req.clientIP,
          status: "error",
        })

        if (splitError.code) {
          return res.status(splitError.code === "NO_VALID_PAGES" ? 400 : 422).json({ error: splitError.code, message: splitError.message, fileName: splitError.fileName })
        }
        res.status(500).json({
          error: "Failed to split PDF",
          details: splitError.message,
        })
      }
    } catch (error) {
      console.error("Error:", error)

      logActivity({
        type: "conversion",
        action: "split_pdf_failed",
        tool: "split-pdf",
        error: error.message,
        ip: req.clientIP,
        status: "error",
      })

      res.status(500).json({ error: error.message })
    }
  })

  // Download endpoint for split PDF
  app.get("/api/download-split/:jobId", async (req, res) => {
    try {
      const { jobId } = req.params
      const uploadDir = "./uploads"

      const files = fs.readdirSync(uploadDir)
      const splitFile = files.find(f => f.startsWith(`${jobId}-split-`) && f.endsWith(".pdf"))

      if (!splitFile) {
        logActivity({
          type: "download",
          action: "download_failed",
          jobId: jobId,
          error: "Split PDF not found or expired",
          ip: req.clientIP,
          status: "warning",
        })

        return res.status(404).json({ error: "Split PDF not found or expired" })
      }

      const filePath = path.join(uploadDir, splitFile)
      const downloadName = splitFile.replace(`${jobId}-split-`, "split-")

      logActivity({
        type: "download",
        action: "file_downloaded",
        jobId: jobId,
        filename: splitFile,
        ip: req.clientIP,
        userAgent: req.headers["user-agent"],
        status: "success",
      })

      res.download(filePath, downloadName, (err) => {
        if (err) {
          console.error("Download error:", err)
          if (!res.headersSent) {
            res.status(500).json({ error: "Download failed" })
          }
        }

        setTimeout(() => {
          try {
            if (fs.existsSync(filePath)) {
              // kept so the user can download again — sweepOldFiles() deletes it after 1h
            }
          } catch (cleanupErr) {
            console.log("Cleanup error:", cleanupErr)
          }
        }, 5000)
      })
    } catch (error) {
      console.error("Download split error:", error)

      logActivity({
        type: "download",
        action: "download_failed",
        jobId: req.params.jobId,
        error: error.message,
        ip: req.clientIP,
        status: "error",
      })

      res.status(500).json({ error: error.message })
    }
  })
}
