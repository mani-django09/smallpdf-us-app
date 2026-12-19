const path = require('path')
const sharp = require('sharp')
const fs = require('fs')
const { genJobId } = require('../services/files')

module.exports = function registerWebpToPng({
  conversionPost, upload, fileSizeLimiter, batchLimiter, dailyConversionLimiter,
  fileValidation, optionalAuth, logActivity,
}) {
  // WEBP to PNG Conversion
  conversionPost("/api/webp-to-png", upload.array("files", 500), fileSizeLimiter("webp-to-png"), batchLimiter("webp-to-png"), dailyConversionLimiter(), fileValidation, optionalAuth, async (req, res) => {
    req.reportProgress?.('processing')
    try {
      if (!req.files || req.files.length === 0) {
        return res.status(400).json({ error: "No files uploaded" })
      }

      logActivity({
        type: "upload",
        action: "webp_uploaded",
        tool: "webp-to-png",
        fileCount: req.files.length,
        ip: req.clientIP,
        userAgent: req.headers["user-agent"],
        status: "processing",
      })

      console.log(`WEBP to PNG - ${req.files.length} file(s) received`)

      const jobId = genJobId()
      const outputDir = "./uploads"
      const convertedFiles = []
      const webpFailed = []

      for (let i = 0; i < req.files.length; i++) {
        req.reportProgress?.('file', i + 1, req.files.length)
        const file = req.files[i]
        const outputFilename = `${jobId}-page-${i + 1}.png`
        const outputPath = path.join(outputDir, outputFilename)

        try {
          // NB: any `quality` option makes sharp write a 256-colour palette PNG —
          // lossy. Truecolor + alpha only when the image actually has transparency.
          const outBuf = await sharp(file.path).rotate().png({ compressionLevel: 6 }).toBuffer()
          let finalBuf = outBuf
          try { if ((await sharp(outBuf).stats()).isOpaque) finalBuf = await sharp(outBuf).removeAlpha().png({ compressionLevel: 6 }).toBuffer() } catch (_) {}
          fs.writeFileSync(outputPath, finalBuf)

          convertedFiles.push({ stored: outputFilename, originalName: file.originalname })
          console.log(`Converted: ${file.originalname} -> ${outputFilename}`)

          if (fs.existsSync(file.path)) {
            fs.unlinkSync(file.path)
          }
        } catch (convError) {
          console.error(`Error converting ${file.originalname}:`, convError.message)
          webpFailed.push(file.originalname)
          try { if (fs.existsSync(file.path)) fs.unlinkSync(file.path) } catch (_) {}
        }
      }

      if (convertedFiles.length === 0) {
        logActivity({
          type: "conversion",
          action: "webp_to_png_failed",
          tool: "webp-to-png",
          error: "No files converted",
          ip: req.clientIP,
          status: "error",
        })

        return res.status(422).json({ error: "UNREADABLE_IMAGES", files: webpFailed, message: "No files were converted successfully" })
      }

      logActivity({
        type: "conversion",
        action: "webp_to_png_complete",
        tool: "webp-to-png",
        conversionType: "webp-to-png",
        fileCount: convertedFiles.length,
        jobId: jobId,
        ip: req.clientIP,
        status: "success",
      })

      // Save meta for proper download filenames
      try {
        fs.writeFileSync(
          path.join(outputDir, `${jobId}-names.json`),
          JSON.stringify(convertedFiles.map(f => ({
            stored: f.stored,
            download: path.basename(f.originalName, path.extname(f.originalName)) + ".png"
          })))
        )
      } catch (_) {}

      res.json({
        success: true,
        message: `${convertedFiles.length} WEBP image(s) converted to PNG successfully`,
        jobId: jobId,
        pageCount: convertedFiles.length,
        fileCount: convertedFiles.length, // the page used its own count → a skipped file made it save a lone PNG as ".zip"
        skipped: webpFailed.length ? webpFailed : undefined,
        files: convertedFiles.map(f => ({ url: `/uploads/${f.stored}`, originalName: f.originalName })),
      })
    } catch (error) {
      console.error("WEBP to PNG Error:", error)

      if (req.files) {
        for (const file of req.files) {
          if (fs.existsSync(file.path)) {
            fs.unlinkSync(file.path)
          }
        }
      }

      logActivity({
        type: "conversion",
        action: "webp_to_png_failed",
        tool: "webp-to-png",
        error: error.message,
        ip: req.clientIP,
        status: "error",
      })

      res.status(500).json({ error: error.message })
    }
  })
}
