const path = require('path')
const PDFDocument = require('pdfkit')
const fs = require('fs')
const { genJobId } = require('../services/files')
const { prepareImageForPdf } = require('../services/images')

module.exports = function registerPngToPdf({
  conversionPost, upload, fileSizeLimiter, batchLimiter, dailyConversionLimiter,
  fileValidation, optionalAuth, logActivity,
}) {
  // PNG to PDF - FIXED VERSION
  conversionPost("/api/png-to-pdf", upload.array("files", 500), fileSizeLimiter("png-to-pdf"), batchLimiter("png-to-pdf"), dailyConversionLimiter(), fileValidation, optionalAuth, async (req, res) => {
    req.reportProgress?.('processing')
    try {
      if (!req.files || req.files.length === 0) {
        return res.status(400).json({ error: "No files uploaded" })
      }

      logActivity({
        type: "upload",
        action: "png_uploaded",
        tool: "png-to-pdf",
        fileCount: req.files.length,
        ip: req.clientIP,
        userAgent: req.headers["user-agent"],
        status: "processing",
      })

      console.log(`PNG to PDF - ${req.files.length} file(s) received`)

      const pageSize = req.body.pageSize || "a4"
      const orientation = req.body.orientation || "portrait"

      const outputFilename = `images-combined-${genJobId()}.pdf`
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
      const errors = []

      for (let i = 0; i < req.files.length; i++) {
        req.reportProgress?.('file', i + 1, req.files.length)
        const file = req.files[i]

        try {
          if (!fs.existsSync(file.path)) {
            throw new Error(`File not found: ${file.path}`)
          }

          // Decode + validate BEFORE addPage (shared with jpg-to-pdf): HEIC saved
          // as .jpg, WebP, EXIF rotation; a truncated PNG used to leave a blank
          // page in the PDF while the response said it was skipped.
          const prepared = await prepareImageForPdf(file.path)
          if (!prepared) throw new Error("Unreadable image")
          let imgWidth = prepared.width
          let imgHeight = prepared.height
          const imgSource = prepared.source

          let pageWidth, pageHeight

          if (pageSize === "fit") {
            pageWidth = (imgWidth * 72) / 96
            pageHeight = (imgHeight * 72) / 96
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

          console.log(`Adding image to PDF: ${file.originalname}`)

          doc.image(imgSource, x, y, {
            width: scaledWidth,
            height: scaledHeight,
            fit: [scaledWidth, scaledHeight],
            align: 'center',
            valign: 'center'
          })

          successCount++
          console.log(`✓ Added image ${successCount}/${req.files.length}: ${file.originalname}`)
        } catch (imgError) {
          console.error(`✗ Error processing image ${file.originalname}:`, imgError.message)
          errors.push({ file: file.originalname, error: imgError.message })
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
          action: "png_to_pdf_failed",
          tool: "png-to-pdf",
          error: "No valid images processed",
          ip: req.clientIP,
          status: "error",
        })

        // The images themselves are unreadable → 422 with their names.
        return res.status(422).json({
          error: "UNREADABLE_IMAGES",
          files: errors.map((e) => e.file),
          message: "No valid images were processed",
          details: errors
        })
      }

      doc.end()

      await new Promise((resolve, reject) => {
        writeStream.on("finish", resolve)
        writeStream.on("error", reject)
      })

      console.log(`✓ PDF created successfully: ${outputFilename}`)
      console.log(`✓ Processed ${successCount}/${req.files.length} images`)

      for (const file of req.files) {
        if (fs.existsSync(file.path)) {
          try {
            fs.unlinkSync(file.path)
          } catch (cleanupError) {
            console.log(`Warning: Could not delete ${file.path}`)
          }
        }
      }

      const stats = fs.statSync(outputPath)
      if (stats.size === 0) {
        logActivity({
          type: "conversion",
          action: "png_to_pdf_failed",
          tool: "png-to-pdf",
          error: "PDF file is empty",
          ip: req.clientIP,
          status: "error",
        })

        return res.status(500).json({
          error: "PDF file is empty",
          details: "No content was written to PDF"
        })
      }

      logActivity({
        type: "conversion",
        action: "png_to_pdf_complete",
        tool: "png-to-pdf",
        conversionType: "png-to-pdf",
        pageCount: successCount,
        ip: req.clientIP,
        status: "success",
      })

      res.json({
        success: true,
        message: `${successCount} image(s) combined into PDF successfully`,
        downloadUrl: `/uploads/${outputFilename}`,
        // Name the download after the user's first image (was "converted-images-<timestamp>.pdf").
        skipped: errors.length ? errors.map((e) => e.file) : undefined,
        convertedName: (() => {
          const first = path.basename(req.files[0].originalname, path.extname(req.files[0].originalname))
          return req.files.length > 1 ? `${first}-and-more.pdf` : `${first}.pdf`
        })(),
        pageCount: successCount,
        errors: errors.length > 0 ? errors : undefined,
        fileSize: stats.size,
      })
    } catch (error) {
      console.error("PNG to PDF Error:", error)
      console.error("Stack:", error.stack)

      if (req.files) {
        for (const file of req.files) {
          if (fs.existsSync(file.path)) {
            try {
              fs.unlinkSync(file.path)
            } catch (cleanupError) {
              console.log(`Warning: Could not delete ${file.path}`)
            }
          }
        }
      }

      logActivity({
        type: "conversion",
        action: "png_to_pdf_failed",
        tool: "png-to-pdf",
        error: error.message,
        ip: req.clientIP,
        status: "error",
      })

      res.status(500).json({
        error: "Failed to create PDF",
        details: error.message
      })
    }
  })
}
