const path = require('path')
const sharp = require('sharp')
const fs = require('fs')
const archiver = require('archiver')
const { genJobId } = require('../services/files')

module.exports = function registerPngToWebp({
  conversionPost, upload, fileSizeLimiter, batchLimiter, dailyConversionLimiter,
  fileValidation, optionalAuth, logActivity, app,
}) {
  // PNG to WEBP conversion endpoint
  conversionPost("/api/png-to-webp", upload.array("files", 500), fileSizeLimiter("png-to-webp"), batchLimiter("png-to-webp"), dailyConversionLimiter(), fileValidation, optionalAuth, async (req, res) => {
    req.reportProgress?.('processing')
    try {
      if (!req.files || req.files.length === 0) {
        return res.status(400).json({ error: "No files uploaded" })
      }

      logActivity({
        type: "upload",
        action: "png_uploaded",
        tool: "png-to-webp",
        fileCount: req.files.length,
        ip: req.clientIP,
        userAgent: req.headers["user-agent"],
        status: "processing",
      })

      console.log(`PNG to WEBP - ${req.files.length} file(s) received`)

      const jobId = genJobId()
      const outputDir = "./uploads"
      const convertedFiles = []
      const failedFiles = []
      const batchStart = Date.now()
      let totalOriginalSize = 0
      let totalCompressedSize = 0

      for (let i = 0; i < req.files.length; i++) {
        req.reportProgress?.('file', i + 1, req.files.length)
        const file = req.files[i]
        totalOriginalSize += file.size

        // Always a real .webp (the old code re-saved PNGs as palette-quantised PNG
        // — and files without a MIME type as JPEG — then named them ".webp").
        const outputFilename = `${jobId}-compressed-${i + 1}.webp`
        const outputPath = path.join(outputDir, outputFilename)

        try {
          // PNG graphics/screenshots/logos (≤ 4 MP) → lossless WebP, pixel-identical.
          // Larger photos → quality 95 (visually identical): lossless on a 12 MP photo
          // took 16–29 s (a 20-file batch would hit nginx's 60 s proxy timeout) vs
          // ~2.6 s, and came out 4–5× bigger. Same once the batch has used 45 s.
          // An already-lossy JPEG source → quality 90. EXIF orientation applied.
          const meta = await sharp(file.path).metadata()
          const px = (meta.width || 0) * (meta.height || 0)
          const lossless = meta.format !== "jpeg" && px <= 4e6 && Date.now() - batchStart < 45000
          await sharp(file.path)
            .rotate()
            .webp(lossless
              ? { lossless: true, effort: 4 }
              : { quality: meta.format === "jpeg" ? 90 : 95, alphaQuality: 100, smartSubsample: true, effort: 4 })
            .toFile(outputPath)

          const stats = fs.statSync(outputPath)
          totalCompressedSize += stats.size

          convertedFiles.push({
            filename: outputFilename,
            originalName: file.originalname,
            originalSize: file.size,
            compressedSize: stats.size,
            savedPercentage: Math.round(((file.size - stats.size) / file.size) * 100),
          })

          console.log(`Converted: ${file.originalname} -> ${outputFilename}`)

          if (fs.existsSync(file.path)) {
            fs.unlinkSync(file.path)
          }
        } catch (compError) {
          console.error(`Error converting ${file.originalname} to WebP:`, compError.message)
          failedFiles.push(file.originalname)
          try { if (fs.existsSync(outputPath)) fs.unlinkSync(outputPath) } catch (_) {}

          if (fs.existsSync(file.path)) {
            fs.unlinkSync(file.path)
          }
        }
      }

      if (convertedFiles.length === 0) {
        logActivity({
          type: "conversion",
          action: "png_to_webp_failed",
          tool: "png-to-webp",
          error: "No files compressed",
          ip: req.clientIP,
          status: "error",
        })

        // Unreadable input, not a server fault → 422 with the file names.
        return res.status(422).json({ error: "UNREADABLE_IMAGES", files: failedFiles, message: "No files were converted successfully" })
      }

      const savedPercentage = Math.round(((totalOriginalSize - totalCompressedSize) / totalOriginalSize) * 100)

      logActivity({
        type: "conversion",
        action: "png_to_webp_complete",
        tool: "png-to-webp",
        conversionType: "png-to-webp",
        fileCount: convertedFiles.length,
        savedPercentage: savedPercentage,
        ip: req.clientIP,
        status: "success",
      })

      // Save download name meta (original name with .webp extension)
      try {
        fs.writeFileSync(
          path.join(outputDir, `${jobId}-names.json`),
          JSON.stringify(convertedFiles.map(f => ({
            stored: f.filename,
            download: path.basename(f.originalName, path.extname(f.originalName)) + ".webp"
          })))
        )
      } catch (_) {}

      res.json({
        success: true,
        message: `${convertedFiles.length} image(s) converted to WebP successfully`,
        skipped: failedFiles.length ? failedFiles : undefined,
        jobId: jobId,
        fileCount: convertedFiles.length,
        totalSize: totalOriginalSize,
        compressedSize: totalCompressedSize,
        savedPercentage: savedPercentage,
        files: convertedFiles,
      })
    } catch (error) {
      console.error("Compress Image Error:", error)

      if (req.files) {
        for (const file of req.files) {
          if (fs.existsSync(file.path)) {
            fs.unlinkSync(file.path)
          }
        }
      }

      logActivity({
        type: "conversion",
        action: "png_to_webp_failed",
        tool: "png-to-webp",
        error: error.message,
        ip: req.clientIP,
        status: "error",
      })

      res.status(500).json({
        error: "Failed to compress images",
        details: error.message,
      })
    }
  })

  // Download endpoint for PNG to WEBP converted files
  app.get("/api/download-webp-converted/:jobId", async (req, res) => {
    try {
      const { jobId } = req.params
      const uploadDir = "./uploads"

      const files = fs.readdirSync(uploadDir)
      const compressedFiles = files
        .filter((f) => f.startsWith(`${jobId}-compressed-`))
        .sort((a, b) => {
          const numA = Number.parseInt(a.match(/-compressed-(\d+)/)?.[1] || "0")
          const numB = Number.parseInt(b.match(/-compressed-(\d+)/)?.[1] || "0")
          return numA - numB
        })

      if (compressedFiles.length === 0) {
        logActivity({
          type: "download",
          action: "download_failed",
          jobId: jobId,
          error: "No files found",
          ip: req.clientIP,
          status: "error",
        })

        return res.status(404).json({ error: "No files found for this job" })
      }

      if (compressedFiles.length === 1) {
        const filePath = path.join(uploadDir, compressedFiles[0])

        // Read meta for original download name
        const metaPath = path.join(uploadDir, `${jobId}-names.json`)
        let downloadName = `converted-image${path.extname(compressedFiles[0])}`
        try {
          if (fs.existsSync(metaPath)) {
            const meta = JSON.parse(fs.readFileSync(metaPath, "utf8"))
            downloadName = meta[0]?.download || downloadName
          }
        } catch (_) {}

        logActivity({
          type: "download",
          action: "file_downloaded",
          jobId: jobId,
          filename: compressedFiles[0],
          ip: req.clientIP,
          status: "success",
        })

        return res.download(filePath, downloadName, (err) => {
          // kept so the user can download again — sweepOldFiles() deletes it after 1h
          // kept so the user can download again — sweepOldFiles() deletes it after 1h
        })
      }

      const zipFilename = `compressed-images-${jobId}.zip`
      const zipPath = path.join(uploadDir, zipFilename)

      const output = fs.createWriteStream(zipPath)
      const archive = archiver("zip", { zlib: { level: 9 } })

      archive.on("error", (err) => {
        throw err
      })

      archive.pipe(output)

      const usedEntries = new Set()
      for (let i = 0; i < compressedFiles.length; i++) {
        const compressedFilePath = path.join(uploadDir, compressedFiles[i])
        if (fs.existsSync(compressedFilePath)) {
          const ext = path.extname(compressedFiles[i])
          // Original names (photo.webp …) instead of "compressed-image-N"
          let entry = `compressed-image-${i + 1}${ext}`
          try {
            const meta = JSON.parse(fs.readFileSync(path.join(uploadDir, `${jobId}-names.json`), "utf8"))
            entry = (meta.find((m) => m.stored === compressedFiles[i]) || {}).download || entry
          } catch (_) {}
          if (usedEntries.has(entry)) entry = entry.replace(/(\.[^.]+)$/, `-${i + 1}$1`)
          usedEntries.add(entry)
          archive.file(compressedFilePath, { name: entry })
        }
      }

      await archive.finalize()

      await new Promise((resolve, reject) => {
        output.on("close", resolve)
        output.on("error", reject)
      })

      logActivity({
        type: "download",
        action: "zip_downloaded",
        jobId: jobId,
        fileCount: compressedFiles.length,
        ip: req.clientIP,
        status: "success",
      })

      res.download(zipPath, `png-to-webp-${compressedFiles.length}-images.zip`, (err) => {
        if (fs.existsSync(zipPath)) {
          fs.unlinkSync(zipPath)
        }
        for (const compressedFile of compressedFiles) {
          const compressedFilePath = path.join(uploadDir, compressedFile)
          if (fs.existsSync(compressedFilePath)) {
            // kept so the user can download again — sweepOldFiles() deletes it after 1h
          }
        }
      })
    } catch (error) {
      console.error("Download compressed error:", error)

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
