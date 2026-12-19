const fs = require('fs')
const path = require('path')
const { safeUnlink } = require('../services/files')
const { getLibreOfficePath, runLibreOffice } = require('../services/office')

module.exports = function registerWordToPdf({
  conversionPost, upload, fileSizeLimiter, dailyConversionLimiter, fileValidation,
  virusScan, optionalAuth, logActivity, recordUserFile,
}) {
  // Word to PDF Conversion
  conversionPost("/api/word-to-pdf", upload.single("file"), fileSizeLimiter("word-to-pdf"), dailyConversionLimiter(), fileValidation, virusScan, optionalAuth, async (req, res) => {
    req.reportProgress?.('processing')
    try {
      if (!req.file) {
        return res.status(400).json({ error: "No file uploaded" })
      }

      // A password-protected .docx is not a zip but an encrypted OLE container
      // (D0 CF 11 E0). LibreOffice can't open it headless, and the user used
      // to get "Please ensure LibreOffice is installed" — then retried.
      try {
        const fd = fs.openSync(req.file.path, "r")
        const head = Buffer.alloc(4)
        fs.readSync(fd, head, 0, 4, 0)
        fs.closeSync(fd)
        if (/\.docx$/i.test(req.file.originalname) && head.toString("hex") === "d0cf11e0") {
          await safeUnlink(req.file.path)
          logActivity({ type: "conversion", action: "word_to_pdf_protected", tool: "word-to-pdf",
            filename: req.file.originalname, ip: req.clientIP, status: "warning" })
          return res.status(422).json({
            error: "PASSWORD_PROTECTED",
            message: "This document is password-protected. Open it in Word, remove the password (File → Info → Protect Document), save, and upload it again.",
          })
        }
      } catch (_) {}

      logActivity({
        type: "upload",
        action: "word_uploaded",
        tool: "word-to-pdf",
        filename: req.file.originalname,
        fileSize: req.file.size,
        ip: req.clientIP,
        userAgent: req.headers["user-agent"],
        status: "processing",
      })

      console.log("File received:", req.file.originalname)

      const inputPath = req.file.path
      const outputDir = path.dirname(inputPath)
      const outputFilename = req.file.filename.replace(/\.(doc|docx)$/i, ".pdf")
      const outputPath = path.join(outputDir, outputFilename)

      const libreOfficePath = getLibreOfficePath()

      const command = `"${libreOfficePath}" --headless --convert-to "pdf:writer_pdf_Export:{\\"ReduceImageResolution\\":false,\\"MaxImageResolution\\":600,\\"Quality\\":90,\\"EmbedStandardFonts\\":true}" --outdir "${outputDir}" "${inputPath}"`

      console.log("Converting with LibreOffice (High Quality Mode)...")

      try {
        await runLibreOffice(command, {
          timeout: 180000,
          maxBuffer: 100 * 1024 * 1024,
        })

        const libreOutputPath = inputPath.replace(/\.(doc|docx)$/i, ".pdf")

        if (fs.existsSync(libreOutputPath)) {
          if (libreOutputPath !== outputPath) {
            fs.renameSync(libreOutputPath, outputPath)
          }

          console.log("Conversion successful:", outputFilename)
          await safeUnlink(inputPath)

          if (req.user) {
            await recordUserFile({
              userId: req.user.id,
              plan: req.user.plan,
              tool: "word-to-pdf",
              originalName: req.file.originalname.replace(/\.(doc|docx)$/i, ".pdf"),
              storedPath: path.resolve(outputPath),
              downloadUrl: `/uploads/${outputFilename}`,
              fileSize: fs.statSync(outputPath).size,
            }).catch(() => {})
          }

          logActivity({
            type: "conversion",
            action: "word_to_pdf_complete",
            tool: "word-to-pdf",
            conversionType: "word-to-pdf",
            filename: req.file.originalname,
            ip: req.clientIP,
            status: "success",
          })

          res.json({
            success: true,
            message: "File converted successfully with high quality",
            downloadUrl: `/uploads/${outputFilename}`,
            originalName: req.file.originalname,
            convertedName: outputFilename,
          })
        } else {
          throw new Error("PDF file not created")
        }
      } catch (conversionError) {
        console.error("LibreOffice conversion error:", conversionError)

        await safeUnlink(inputPath)

        logActivity({
          type: "conversion",
          action: "word_to_pdf_failed",
          tool: "word-to-pdf",
          filename: req.file.originalname,
          error: conversionError.message,
          ip: req.clientIP,
          status: "error",
        })

        res.status(500).json({
          error: "CONVERSION_FAILED",
          message: "We couldn't convert this document. It may be damaged or use an unsupported format - open it in Word, save a new copy as .docx and try again.",
        })
      }
    } catch (error) {
      console.error("Error:", error)

      logActivity({
        type: "conversion",
        action: "word_to_pdf_failed",
        tool: "word-to-pdf",
        error: error.message,
        ip: req.clientIP,
        status: "error",
      })

      res.status(500).json({ error: error.message })
    }
  })
}
