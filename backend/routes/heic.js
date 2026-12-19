const fs = require('fs')
const path = require('path')
const archiver = require('archiver')
const { genJobId } = require('../services/files')
const { mapLimit, convertHeicImage } = require('../services/images')

module.exports = function registerHeic({
  conversionPost, upload, fileSizeLimiter, batchLimiter, dailyConversionLimiter,
  fileValidation, optionalAuth, logActivity, app,
}) {
  // ============================================
  // HEIC to JPG endpoint
  // Decodes iPhone/iPad HEIC/HEIF photos to JPG.
  // Uses heic-convert (pure JS, bundles libheif with HEVC decode) because the
  // prebuilt sharp binary only ships AVIF support, not the HEVC codec real HEIC uses.
  // ============================================
  conversionPost("/api/heic-to-jpg", upload.array("files", 50), fileSizeLimiter("heic-to-jpg"), batchLimiter("heic-to-jpg"), dailyConversionLimiter(), fileValidation, optionalAuth, async (req, res) => {
    req.reportProgress?.('processing')
    try {
      if (!req.files || req.files.length === 0) {
        return res.status(400).json({ error: "No files uploaded" })
      }

      logActivity({
        type: "upload",
        action: "heic_uploaded",
        tool: "heic-to-jpg",
        fileCount: req.files.length,
        ip: req.clientIP,
        userAgent: req.headers["user-agent"],
        status: "processing",
      })

      console.log(`HEIC to JPG - ${req.files.length} file(s) received`)

      const jobId = genJobId()
      const outputDir = "./uploads"
      const convertedFiles = []
      const failedFiles = []
      let totalOriginalSize = 0
      let totalConvertedSize = 0
      // [{ rotation, filterId }, …] in the same order as the uploaded files
      let transforms = []
      try { transforms = JSON.parse(req.body.transforms || "[]"); if (!Array.isArray(transforms)) transforms = [] } catch (_) { transforms = [] }

      // Convert 2 files at a time (HEIC decode runs on worker threads). Each
      // slot holds the output buffer or the Error; the loop below writes and
      // reports them in upload order.
      const converted = mapLimit(req.files, 2, (f, i) =>
        convertHeicImage(fs.readFileSync(f.path), "jpeg", transforms[i] || {}).catch((e) => e))
      for (let i = 0; i < req.files.length; i++) {
        req.reportProgress?.('file', i + 1, req.files.length)
        const file = req.files[i]
        totalOriginalSize += file.size

        const outputFilename = `${jobId}-heicjpg-${i + 1}.jpg`
        const outputPath = path.join(outputDir, outputFilename)
        const baseName = path.basename(file.originalname, path.extname(file.originalname))

        try {
          const result = (await converted)[i]
          if (result instanceof Error) throw result
          const outputBuffer = result
          if (!outputBuffer) throw new Error("Unreadable image")

          fs.writeFileSync(outputPath, outputBuffer)

          const stats = fs.statSync(outputPath)
          totalConvertedSize += stats.size

          convertedFiles.push({
            filename: outputFilename,
            originalName: file.originalname,
            downloadName: `${baseName}.jpg`,
            originalSize: file.size,
            convertedSize: stats.size,
          })

          console.log(`Converted: ${file.originalname} -> ${outputFilename}`)
        } catch (convError) {
          console.error(`Error converting ${file.originalname}:`, convError.message)
          failedFiles.push(file.originalname)
        } finally {
          if (fs.existsSync(file.path)) {
            fs.unlinkSync(file.path)
          }
        }
      }

      if (convertedFiles.length === 0) {
        logActivity({
          type: "conversion",
          action: "heic_to_jpg_failed",
          tool: "heic-to-jpg",
          error: "No files converted",
          ip: req.clientIP,
          status: "error",
        })

        // Unreadable input, not a server fault → 422 with the file names.
        return res.status(422).json({ error: "UNREADABLE_IMAGES", files: failedFiles, message: "Could not convert the HEIC file(s). The file may be corrupted or not a valid HEIC image." })
      }

      logActivity({
        type: "conversion",
        action: "heic_to_jpg_complete",
        tool: "heic-to-jpg",
        conversionType: "heic-to-jpg",
        fileCount: convertedFiles.length,
        ip: req.clientIP,
        status: "success",
      })

      // Save download name meta so the download endpoint can send the right filename
      try {
        fs.writeFileSync(
          path.join(outputDir, `${jobId}-names.json`),
          JSON.stringify(convertedFiles.map(f => ({ stored: f.filename, download: f.downloadName })))
        )
      } catch (_) {}

      res.json({
        success: true,
        message: `${convertedFiles.length} image(s) converted successfully`,
        jobId: jobId,
        fileCount: convertedFiles.length,
        totalSize: totalOriginalSize,
        convertedSize: totalConvertedSize,
        files: convertedFiles,
        skipped: failedFiles.length ? failedFiles : undefined,
      })
    } catch (error) {
      console.error("HEIC to JPG Error:", error)

      if (req.files) {
        for (const file of req.files) {
          if (fs.existsSync(file.path)) {
            fs.unlinkSync(file.path)
          }
        }
      }

      logActivity({
        type: "conversion",
        action: "heic_to_jpg_failed",
        tool: "heic-to-jpg",
        error: error.message,
        ip: req.clientIP,
        status: "error",
      })

      res.status(500).json({
        error: "Failed to convert HEIC images",
        details: error.message,
      })
    }
  })

  // Download endpoint for HEIC to JPG converted files
  app.get("/api/download-heic-jpg/:jobId", async (req, res) => {
    try {
      const { jobId } = req.params

      // Guard against path traversal — jobId is server-generated (alphanumeric)
      if (!/^[A-Za-z0-9_-]+$/.test(jobId)) {
        return res.status(400).json({ error: "Invalid job id" })
      }

      const uploadDir = "./uploads"
      const files = fs.readdirSync(uploadDir)
      const jpgFiles = files
        .filter((f) => f.startsWith(`${jobId}-heicjpg-`))
        .sort((a, b) => {
          const numA = Number.parseInt(a.match(/-heicjpg-(\d+)/)?.[1] || "0")
          const numB = Number.parseInt(b.match(/-heicjpg-(\d+)/)?.[1] || "0")
          return numA - numB
        })

      if (jpgFiles.length === 0) {
        logActivity({
          type: "download",
          action: "download_failed",
          jobId: jobId,
          error: "No files found",
          ip: req.clientIP,
          status: "error",
        })

        return res.status(404).json({ error: "No files found for this job. They may have expired." })
      }

      // Single file → direct JPG download
      if (jpgFiles.length === 1) {
        const filePath = path.join(uploadDir, jpgFiles[0])

        // Read meta for original download name
        const metaPath = path.join(uploadDir, `${jobId}-names.json`)
        let downloadName = "converted-image.jpg"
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
          filename: jpgFiles[0],
          ip: req.clientIP,
          status: "success",
        })

        return res.download(filePath, downloadName, (err) => {
          // kept so the user can download again — sweepOldFiles() deletes it after 1h
          // kept so the user can download again — sweepOldFiles() deletes it after 1h
        })
      }

      // Multiple files → ZIP archive
      const zipFilename = `heic-to-jpg-${jobId}-${Date.now()}.zip`
      // Original photo names (IMG_4346.jpg …) instead of "converted-image-N.jpg"
      let zipMeta = []
      try { zipMeta = JSON.parse(fs.readFileSync(path.join(uploadDir, `${jobId}-names.json`), "utf8")) } catch (_) {}
      const zipUsed = new Set()
      const zipDownloadName = `heic-to-jpg-${jpgFiles.length}-images.zip`
      const zipPath = path.join(uploadDir, zipFilename)

      const output = fs.createWriteStream(zipPath)
      const archive = archiver("zip", { zlib: { level: 9 } })

      archive.on("error", (err) => {
        throw err
      })

      archive.pipe(output)

      for (let i = 0; i < jpgFiles.length; i++) {
        const jpgPath = path.join(uploadDir, jpgFiles[i])
        if (fs.existsSync(jpgPath)) {
          let entry = (zipMeta.find((m) => m.stored === jpgFiles[i]) || {}).download || `converted-image-${i + 1}.jpg`
          if (zipUsed.has(entry)) entry = entry.replace(/\.jpg$/i, `-${i + 1}.jpg`)
          zipUsed.add(entry)
          archive.file(jpgPath, { name: entry })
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
        fileCount: jpgFiles.length,
        ip: req.clientIP,
        status: "success",
      })

      res.download(zipPath, zipDownloadName, (err) => {
        if (fs.existsSync(zipPath)) {
          fs.unlinkSync(zipPath)
        }
        for (const jpgFile of jpgFiles) {
          const jpgPath = path.join(uploadDir, jpgFile)
          if (fs.existsSync(jpgPath)) {
            // kept so the user can download again — sweepOldFiles() deletes it after 1h
          }
        }
      })
    } catch (error) {
      console.error("Download HEIC JPG error:", error)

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

  // ============================================
  // HEIC to PNG endpoint
  // Same heic-convert library, format: "PNG" (lossless)
  // ============================================
  conversionPost("/api/heic-to-png", upload.array("files", 50), fileSizeLimiter("heic-to-png"), batchLimiter("heic-to-png"), dailyConversionLimiter(), fileValidation, optionalAuth, async (req, res) => {
    req.reportProgress?.('processing')
    try {
      if (!req.files || req.files.length === 0) {
        return res.status(400).json({ error: "No files uploaded" })
      }

      logActivity({
        type: "upload",
        action: "heic_uploaded",
        tool: "heic-to-png",
        fileCount: req.files.length,
        ip: req.clientIP,
        userAgent: req.headers["user-agent"],
        status: "processing",
      })

      console.log(`HEIC to PNG - ${req.files.length} file(s) received`)

      const jobId = genJobId()
      const outputDir = "./uploads"
      const convertedFiles = []
      const failedFiles = []
      let totalOriginalSize = 0
      let totalConvertedSize = 0
      // [{ rotation, filterId }, …] in the same order as the uploaded files
      let transforms = []
      try { transforms = JSON.parse(req.body.transforms || "[]"); if (!Array.isArray(transforms)) transforms = [] } catch (_) { transforms = [] }

      // Convert 2 files at a time (HEIC decode runs on worker threads). Each
      // slot holds the output buffer or the Error; the loop below writes and
      // reports them in upload order.
      const converted = mapLimit(req.files, 2, (f, i) =>
        convertHeicImage(fs.readFileSync(f.path), "png", transforms[i] || {}).catch((e) => e))
      for (let i = 0; i < req.files.length; i++) {
        req.reportProgress?.('file', i + 1, req.files.length)
        const file = req.files[i]
        totalOriginalSize += file.size

        const outputFilename = `${jobId}-heicpng-${i + 1}.png`
        const outputPath = path.join(outputDir, outputFilename)
        const baseName = path.basename(file.originalname, path.extname(file.originalname))

        try {
          const result = (await converted)[i]
          if (result instanceof Error) throw result
          const outputBuffer = result
          if (!outputBuffer) throw new Error("Unreadable image")

          fs.writeFileSync(outputPath, outputBuffer)

          const stats = fs.statSync(outputPath)
          totalConvertedSize += stats.size

          convertedFiles.push({
            filename: outputFilename,
            originalName: file.originalname,
            downloadName: `${baseName}.png`,
            originalSize: file.size,
            convertedSize: stats.size,
          })

          console.log(`Converted: ${file.originalname} -> ${outputFilename}`)
        } catch (convError) {
          console.error(`Error converting ${file.originalname}:`, convError.message)
          failedFiles.push(file.originalname)
        } finally {
          if (fs.existsSync(file.path)) {
            fs.unlinkSync(file.path)
          }
        }
      }

      if (convertedFiles.length === 0) {
        logActivity({
          type: "conversion",
          action: "heic_to_png_failed",
          tool: "heic-to-png",
          error: "No files converted",
          ip: req.clientIP,
          status: "error",
        })
        // Unreadable input, not a server fault → 422 with the file names.
        return res.status(422).json({ error: "UNREADABLE_IMAGES", files: failedFiles, message: "Could not convert the HEIC file(s). The file may be corrupted or not a valid HEIC image." })
      }

      logActivity({
        type: "conversion",
        action: "heic_to_png_complete",
        tool: "heic-to-png",
        conversionType: "heic-to-png",
        fileCount: convertedFiles.length,
        ip: req.clientIP,
        status: "success",
      })

      // Save download name meta so the download endpoint can send the right filename
      try {
        fs.writeFileSync(
          path.join(outputDir, `${jobId}-names.json`),
          JSON.stringify(convertedFiles.map(f => ({ stored: f.filename, download: f.downloadName })))
        )
      } catch (_) {}

      res.json({
        success: true,
        message: `${convertedFiles.length} image(s) converted successfully`,
        jobId: jobId,
        fileCount: convertedFiles.length,
        totalSize: totalOriginalSize,
        convertedSize: totalConvertedSize,
        files: convertedFiles,
        skipped: failedFiles.length ? failedFiles : undefined,
      })
    } catch (error) {
      console.error("HEIC to PNG Error:", error)
      if (req.files) {
        for (const file of req.files) {
          if (fs.existsSync(file.path)) fs.unlinkSync(file.path)
        }
      }
      logActivity({ type: "conversion", action: "heic_to_png_failed", tool: "heic-to-png", error: error.message, ip: req.clientIP, status: "error" })
      res.status(500).json({ error: "Failed to convert HEIC images", details: error.message })
    }
  })

  // Download endpoint for HEIC to PNG converted files
  app.get("/api/download-heic-png/:jobId", async (req, res) => {
    try {
      const { jobId } = req.params
      if (!/^[A-Za-z0-9_-]+$/.test(jobId)) {
        return res.status(400).json({ error: "Invalid job id" })
      }

      const uploadDir = "./uploads"
      const files = fs.readdirSync(uploadDir)
      const pngFiles = files
        .filter((f) => f.startsWith(`${jobId}-heicpng-`))
        .sort((a, b) => {
          const numA = Number.parseInt(a.match(/-heicpng-(\d+)/)?.[1] || "0")
          const numB = Number.parseInt(b.match(/-heicpng-(\d+)/)?.[1] || "0")
          return numA - numB
        })

      if (pngFiles.length === 0) {
        return res.status(404).json({ error: "No files found for this job. They may have expired." })
      }

      if (pngFiles.length === 1) {
        const filePath = path.join(uploadDir, pngFiles[0])

        // Read meta for original download name
        const metaPath = path.join(uploadDir, `${jobId}-names.json`)
        let downloadName = "converted-image.png"
        try {
          if (fs.existsSync(metaPath)) {
            const meta = JSON.parse(fs.readFileSync(metaPath, "utf8"))
            downloadName = meta[0]?.download || downloadName
          }
        } catch (_) {}

        logActivity({ type: "download", action: "file_downloaded", jobId, ip: req.clientIP, status: "success" })
        return res.download(filePath, downloadName, (err) => {
          // kept so the user can download again — sweepOldFiles() deletes it after 1h
          // kept so the user can download again — sweepOldFiles() deletes it after 1h
        })
      }

      const zipFilename = `heic-to-png-${jobId}-${Date.now()}.zip`
      // Original photo names (IMG_4346.jpg …) instead of "converted-image-N.png"
      let zipMeta = []
      try { zipMeta = JSON.parse(fs.readFileSync(path.join(uploadDir, `${jobId}-names.json`), "utf8")) } catch (_) {}
      const zipUsed = new Set()
      const zipDownloadName = `heic-to-png-${pngFiles.length}-images.zip`
      const zipPath = path.join(uploadDir, zipFilename)
      const output = fs.createWriteStream(zipPath)
      const archive = archiver("zip", { zlib: { level: 9 } })
      archive.on("error", (err) => { throw err })
      archive.pipe(output)

      for (let i = 0; i < pngFiles.length; i++) {
        const pngPath = path.join(uploadDir, pngFiles[i])
        if (fs.existsSync(pngPath)) {
          let entry = (zipMeta.find((m) => m.stored === pngFiles[i]) || {}).download || `converted-image-${i + 1}.png`
          if (zipUsed.has(entry)) entry = entry.replace(/\.png$/i, `-${i + 1}.png`)
          zipUsed.add(entry)
          archive.file(pngPath, { name: entry })
        }
      }

      await archive.finalize()
      await new Promise((resolve, reject) => { output.on("close", resolve); output.on("error", reject) })

      logActivity({ type: "download", action: "zip_downloaded", jobId, fileCount: pngFiles.length, ip: req.clientIP, status: "success" })

      res.download(zipPath, zipDownloadName, (err) => {
        if (fs.existsSync(zipPath)) fs.unlinkSync(zipPath)
        for (const pngFile of pngFiles) {
          const pngPath = path.join(uploadDir, pngFile)
          // kept so the user can download again — sweepOldFiles() deletes it after 1h
        }
      })
    } catch (error) {
      console.error("Download HEIC PNG error:", error)
      res.status(500).json({ error: error.message })
    }
  })
}
