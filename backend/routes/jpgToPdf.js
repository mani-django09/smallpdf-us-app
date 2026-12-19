const path = require('path')
const PDFDocument = require('pdfkit')
const fs = require('fs')
const { genJobId } = require('../services/files')
const { prepareImageForPdf } = require('../services/images')

module.exports = function registerJpgToPdf({
  conversionPost, upload, fileSizeLimiter, batchLimiter, dailyConversionLimiter,
  fileValidation, optionalAuth, logActivity, app,
}) {
  // ============================================
  // JPG TO PDF ENDPOINT
  // ============================================

  conversionPost("/api/jpg-to-pdf", upload.array("files", 500), fileSizeLimiter("jpg-to-pdf"), batchLimiter("jpg-to-pdf"), dailyConversionLimiter(), fileValidation, optionalAuth, async (req, res) => {
    req.reportProgress?.('processing')
    try {
      console.log("Files received:", req.files?.length) // ADD THIS LOG
      console.log("Request body:", req.body) // ADD THIS LOG

      if (!req.files || req.files.length === 0) {
        return res.status(400).json({ error: "No files uploaded" })
      }

      logActivity({
        type: "upload",
        action: "jpg_uploaded",
        tool: "jpg-to-pdf",
        fileCount: req.files.length,
        ip: req.clientIP,
        userAgent: req.headers["user-agent"],
        status: "processing",
      })

      console.log(`JPG to PDF - ${req.files.length} file(s) received`)

      const jobId = genJobId()
      const pageSize = req.body.pageSize || "a4"
      const orientation = req.body.orientation || "auto"

      // Use jobId for internal storage (download endpoint needs to find it),
      // but set a meaningful convertedName for the browser download
      const firstBaseName = path.basename(req.files[0].originalname, path.extname(req.files[0].originalname))
      const convertedName = req.files.length === 1
        ? `${firstBaseName}.pdf`
        : `${firstBaseName}-and-more.pdf`
      const outputFilename = `converted-images-${jobId}.pdf`
      const outputPath = path.join("./uploads", outputFilename)

      const pageSizes = {
        a4: { width: 595.28, height: 841.89 },
        letter: { width: 612, height: 792 },
        legal: { width: 612, height: 1008 },
      }

      const doc = new PDFDocument({
        autoFirstPage: false,
        margin: 0,
      })

      const writeStream = fs.createWriteStream(outputPath)
      doc.pipe(writeStream)

      let successCount = 0
      const failedFiles = []

      for (let i = 0; i < req.files.length; i++) {
        req.reportProgress?.('file', i + 1, req.files.length)
        const file = req.files[i]

        const ext = path.extname(file.originalname).toLowerCase()
        if (!file.mimetype.match(/^image\/(jpeg|jpg)$/i) && ext !== '.jpg' && ext !== '.jpeg' && ext !== '.jfif' && ext !== '.jpe') {
          console.log(`Skipping non-JPG file: ${file.originalname}`)
          continue
        }

        try {
          // Decode + validate BEFORE adding a page (a bad image used to leave a
          // blank page behind, or fail the whole job with a 500).
          const prepared = await prepareImageForPdf(file.path)
          if (!prepared) {
            console.error(`Unreadable image: ${file.originalname}`)
            failedFiles.push(file.originalname)
            continue
          }
          let imgWidth = prepared.width
          let imgHeight = prepared.height
          let imgSource = prepared.source

          let pageWidth, pageHeight

          if (pageSize === "fit") {
            pageWidth = imgWidth * 0.75
            pageHeight = imgHeight * 0.75
          } else {
            const size = pageSizes[pageSize] || pageSizes.a4

            if (orientation === "auto") {
              const isLandscape = imgWidth > imgHeight
              pageWidth = isLandscape ? size.height : size.width
              pageHeight = isLandscape ? size.width : size.height
            } else if (orientation === "landscape") {
              pageWidth = size.height
              pageHeight = size.width
            } else {
              pageWidth = size.width
              pageHeight = size.height
            }
          }

          doc.addPage({ size: [pageWidth, pageHeight], margin: 0 })

          const scale = Math.min(pageWidth / imgWidth, pageHeight / imgHeight)
          const scaledWidth = imgWidth * scale
          const scaledHeight = imgHeight * scale

          const x = (pageWidth - scaledWidth) / 2
          const y = (pageHeight - scaledHeight) / 2

          doc.image(imgSource, x, y, { width: scaledWidth, height: scaledHeight })

          successCount++
          console.log(`Added JPG ${successCount}/${req.files.length}: ${file.originalname}`)
        } catch (imgError) {
          console.error(`Error processing JPG ${file.originalname}:`, imgError)
          failedFiles.push(file.originalname)
        }
      }

      if (successCount === 0) {
        for (const file of req.files) {
          if (fs.existsSync(file.path)) {
            fs.unlinkSync(file.path)
          }
        }

        logActivity({
          type: "conversion",
          action: "jpg_to_pdf_failed",
          tool: "jpg-to-pdf",
          error: "No valid JPG images processed",
          ip: req.clientIP,
          status: "error",
        })

        // The images themselves are unreadable (not a server fault) → 422 + names.
        return res.status(422).json({ error: "UNREADABLE_IMAGES", files: failedFiles, message: "No valid JPG images were processed" })
      }

      doc.end()

      await new Promise((resolve, reject) => {
        writeStream.on("finish", resolve)
        writeStream.on("error", reject)
      })

      for (const file of req.files) {
        if (fs.existsSync(file.path)) {
          fs.unlinkSync(file.path)
        }
      }

      console.log(`JPG to PDF - Created PDF with ${successCount} pages`)

      logActivity({
        type: "conversion",
        action: "jpg_to_pdf_complete",
        tool: "jpg-to-pdf",
        conversionType: "jpg-to-pdf",
        pageCount: successCount,
        jobId: jobId,
        ip: req.clientIP,
        status: "success",
      })

      // Save meta so download endpoint can return proper filename
      try {
        fs.writeFileSync(
          path.join("./uploads", `${jobId}-names.json`),
          JSON.stringify([{ stored: outputFilename, download: convertedName }])
        )
      } catch (_) {}

      res.json({
        success: true,
        message: `${successCount} JPG image(s) converted to PDF successfully`,
        jobId: jobId,
        downloadUrl: `/uploads/${outputFilename}`,
        convertedName: convertedName,
        skipped: failedFiles.length ? failedFiles : undefined,
        pageCount: successCount,
        fileCount: successCount,
      })
    } catch (error) {
      console.error("JPG to PDF Error:", error)
      console.error("Error stack:", error.stack)

      if (req.files) {
        for (const file of req.files) {
          if (fs.existsSync(file.path)) {
            fs.unlinkSync(file.path)
          }
        }
      }

      logActivity({
        type: "conversion",
        action: "jpg_to_pdf_failed",
        tool: "jpg-to-pdf",
        error: error.message,
        ip: req.clientIP,
        status: "error",
      })

      res.status(500).json({
        error: "Failed to convert JPG to PDF",
        details: error.message,
      })
    }
  })

  // Download endpoint for JPG to PDF converted files
  app.get("/api/download-jpg-pdf/:jobId", async (req, res) => {
    try {
      const { jobId } = req.params
      const uploadDir = "./uploads"

      const pdfFilename = `converted-images-${jobId}.pdf`
      const pdfPath = path.join(uploadDir, pdfFilename)

      if (!fs.existsSync(pdfPath)) {
        logActivity({
          type: "download",
          action: "download_failed",
          jobId: jobId,
          error: "PDF file not found",
          ip: req.clientIP,
          status: "warning",
        })

        return res.status(404).json({ error: "PDF file not found" })
      }

      logActivity({
        type: "download",
        action: "file_downloaded",
        jobId: jobId,
        filename: pdfFilename,
        ip: req.clientIP,
        userAgent: req.headers["user-agent"],
        status: "success",
      })

      // Read meta for original download name
      const metaPath2 = path.join(uploadDir, `${jobId}-names.json`)
      let downloadName2 = "converted-images.pdf"
      try {
        if (fs.existsSync(metaPath2)) {
          const meta = JSON.parse(fs.readFileSync(metaPath2, "utf8"))
          downloadName2 = meta[0]?.download || downloadName2
        }
      } catch (_) {}

      res.download(pdfPath, downloadName2, (err) => {
        if (err) {
          console.error("Download error:", err)
        }
        if (fs.existsSync(pdfPath)) {
          // kept so the user can download again — sweepOldFiles() deletes it after 1h
        }
        // kept so the user can download again — sweepOldFiles() deletes it after 1h
      })
    } catch (error) {
      console.error("Download JPG PDF error:", error)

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
