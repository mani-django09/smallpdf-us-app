const fs = require('fs')
const path = require('path')
const archiver = require('archiver')

module.exports = function registerImageDownload({ app, logActivity }) {
  app.get("/api/download/:jobId", async (req, res) => {
    try {
      const { jobId } = req.params
      const uploadDir = "./uploads"

      console.log(`Download request for jobId: ${jobId}`)

      if (!fs.existsSync(uploadDir)) {
        console.error("Uploads directory not found")

        logActivity({
          type: "download",
          action: "download_failed",
          jobId: jobId,
          error: "Upload directory not found",
          ip: req.clientIP,
          status: "error",
        })

        return res.status(404).json({ error: "Upload directory not found" })
      }

      const files = fs.readdirSync(uploadDir)

      let convertedFiles = files
        .filter((f) => f.startsWith(`${jobId}-page-`) && f.endsWith(".png"))
        .sort((a, b) => {
          const numA = parseInt(a.match(/-page-(\d+)/)?.[1] || "0")
          const numB = parseInt(b.match(/-page-(\d+)/)?.[1] || "0")
          return numA - numB
        })

      // Readable names written by the converters (webp-to-png, pdf-to-png).
      let meta = []
      try {
        const mp = path.join(uploadDir, `${jobId}-names.json`)
        if (fs.existsSync(mp)) meta = JSON.parse(fs.readFileSync(mp, "utf8"))
      } catch (_) {}
      const nameFor = (stored, fallback) => (meta.find((m) => m.stored === stored) || {}).download || fallback

      // ?pages=1,3 — the pdf-to-png preview lets the user pick pages, but the
      // selection used to be ignored and every page was downloaded.
      if (req.query.pages) {
        const wanted = new Set(String(req.query.pages).split(",").map((p) => parseInt(p, 10)).filter((p) => p > 0))
        const picked = convertedFiles.filter((f) => wanted.has(parseInt(f.match(/-page-(\d+)/)?.[1] || "0")))
        if (picked.length) convertedFiles = picked
      }

      console.log(`Found ${convertedFiles.length} converted files for job ${jobId}`)

      if (convertedFiles.length === 0) {
        console.error(`No files found with pattern: ${jobId}-page-*.png`)

        logActivity({
          type: "download",
          action: "download_failed",
          jobId: jobId,
          error: "No files found for this job",
          ip: req.clientIP,
          status: "error",
        })

        return res.status(404).json({
          error: "No files found for this job",
          jobId: jobId,
          pattern: `${jobId}-page-*.png`
        })
      }

      if (convertedFiles.length === 1) {
        const filePath = path.join(uploadDir, convertedFiles[0])
        console.log(`Downloading single file: ${filePath}`)

        const downloadName = nameFor(convertedFiles[0], (meta[0] && meta[0].download) || "converted-image.png")

        logActivity({
          type: "download",
          action: "file_downloaded",
          jobId: jobId,
          filename: convertedFiles[0],
          fileCount: 1,
          ip: req.clientIP,
          userAgent: req.headers["user-agent"],
          status: "success",
        })

        return res.download(filePath, downloadName, (err) => {
          if (err) {
            console.error("Download error:", err)
          }
          setTimeout(() => {
            if (fs.existsSync(filePath)) {
              // kept so the user can download again — sweepOldFiles() deletes it after 1h
              // kept so the user can download again — sweepOldFiles() deletes it after 1h
            }
            // kept so the user can download again — sweepOldFiles() deletes it after 1h
          }, 1000)
        })
      }

      console.log(`Creating ZIP archive for ${convertedFiles.length} files`)

      // Per-request zip path: two quick clicks used to write the same file at once.
      const zipFilename = `converted-images-${jobId}-${Date.now()}.zip`
      const zipPath = path.join(uploadDir, zipFilename)
      let zipDownloadName = "converted-images.zip"
      try {
        const zp = path.join(uploadDir, `${jobId}-zipname.txt`)
        if (fs.existsSync(zp)) zipDownloadName = fs.readFileSync(zp, "utf8").trim() || zipDownloadName
      } catch (_) {}

      const output = fs.createWriteStream(zipPath)
      const archive = archiver("zip", { zlib: { level: 9 } })

      archive.on("error", (err) => {
        console.error("Archiver error:", err)
        throw err
      })

      archive.pipe(output)

      const used = new Set()
      for (let i = 0; i < convertedFiles.length; i++) {
        const filePath = path.join(uploadDir, convertedFiles[i])
        if (fs.existsSync(filePath)) {
          // Readable, unique entry names (was "converted-image-N.png" for everything).
          let filename = nameFor(convertedFiles[i], `converted-image-${i + 1}.png`)
          if (used.has(filename)) filename = filename.replace(/\.png$/i, `-${i + 1}.png`)
          used.add(filename)
          archive.file(filePath, { name: filename })
          console.log(`Added to ZIP: ${filename}`)
        }
      }

      await archive.finalize()

      await new Promise((resolve, reject) => {
        output.on("close", () => {
          console.log(`ZIP created: ${archive.pointer()} bytes`)
          resolve()
        })
        output.on("error", reject)
      })

      logActivity({
        type: "download",
        action: "zip_downloaded",
        jobId: jobId,
        filename: zipFilename,
        fileCount: convertedFiles.length,
        size: archive.pointer(),
        ip: req.clientIP,
        userAgent: req.headers["user-agent"],
        status: "success",
      })

      res.download(zipPath, zipDownloadName, (err) => {
        if (err) {
          console.error("ZIP download error:", err)
        }

        setTimeout(() => {
          try {
            if (fs.existsSync(zipPath)) {
              fs.unlinkSync(zipPath)
              console.log(`Cleaned up ZIP: ${zipPath}`)
            }

            for (const file of convertedFiles) {
              const filePath = path.join(uploadDir, file)
              if (fs.existsSync(filePath)) {
                // kept so the user can download again — sweepOldFiles() deletes it after 1h
                // kept so the user can download again — sweepOldFiles() deletes it after 1h
              }
            }
          } catch (cleanupError) {
            console.error("Cleanup error:", cleanupError)
          }
        }, 1000)
      })
    } catch (error) {
      console.error("Download endpoint error:", error)
      console.error("Stack:", error.stack)

      logActivity({
        type: "download",
        action: "download_failed",
        jobId: req.params.jobId,
        error: error.message,
        ip: req.clientIP,
        status: "error",
      })

      if (!res.headersSent) {
        res.status(500).json({
          error: "Failed to download files",
          details: error.message
        })
      }
    }
  })
}
