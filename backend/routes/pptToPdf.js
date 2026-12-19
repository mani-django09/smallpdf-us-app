const path = require('path')
const fs = require('fs')
const archiver = require('archiver')
const { genJobId, safeUnlink } = require('../services/files')
const { getLibreOfficePath, runLibreOffice } = require('../services/office')

module.exports = function registerPptToPdf({
  conversionPost, upload, fileSizeLimiter, batchLimiter, dailyConversionLimiter,
  fileValidation, virusScan, optionalAuth, logActivity, recordUserFile, app,
}) {
  // PPT to PDF Conversion using LibreOffice
  conversionPost("/api/ppt-to-pdf", upload.array("files", 500), fileSizeLimiter("ppt-to-pdf"), batchLimiter("ppt-to-pdf"), dailyConversionLimiter(), fileValidation, virusScan, optionalAuth, async (req, res) => {
    req.reportProgress?.('processing')
    try {
      if (!req.files || req.files.length === 0) {
        return res.status(400).json({ error: "No PowerPoint files uploaded" })
      }

      logActivity({
        type: "upload",
        action: "ppt_uploaded",
        tool: "ppt-to-pdf",
        fileCount: req.files.length,
        ip: req.clientIP,
        userAgent: req.headers["user-agent"],
        status: "processing",
      })

      console.log(`PPT to PDF - ${req.files.length} file(s) received`)
      const protectedFiles = []

      const jobId = genJobId()
      const convertedDir = path.join(__dirname, "..", "converted", jobId)

      if (!fs.existsSync(convertedDir)) {
        fs.mkdirSync(convertedDir, { recursive: true })
      }

      const libreOfficePath = getLibreOfficePath()
      const convertedFiles = []

      for (let i = 0; i < req.files.length; i++) {
        req.reportProgress?.('file', i + 1, req.files.length)
        const file = req.files[i]

        // Get file extension
        const ext = path.extname(file.originalname).toLowerCase()
        const validExtensions = [".pptx", ".ppt", ".odp"]

        if (!validExtensions.includes(ext)) {
          console.log(`Skipping non-PowerPoint file: ${file.originalname}`)
          if (fs.existsSync(file.path)) {
            fs.unlinkSync(file.path)
          }
          continue
        }

        // Suffix duplicates so same-named files in one batch don't overwrite each other.
        const rawBase = path.basename(file.originalname, ext)
        let baseName = rawBase
        for (let n = 2; fs.existsSync(path.join(convertedDir, `${baseName}.pdf`)); n++) baseName = `${rawBase} (${n})`
        const outputFilename = `${baseName}.pdf`
        const expectedOutputPath = path.join(convertedDir, outputFilename)

        // A password-protected .pptx is an encrypted OLE container (D0 CF 11 E0),
        // which LibreOffice can't open headless — it used to end in a generic 500.
        if (ext === ".pptx") {
          let head = ""
          try {
            const fd = fs.openSync(file.path, "r"); const b = Buffer.alloc(4)
            fs.readSync(fd, b, 0, 4, 0); fs.closeSync(fd); head = b.toString("hex")
          } catch (_) {}
          if (head === "d0cf11e0") {
            protectedFiles.push(file.originalname)
            await safeUnlink(file.path)
            continue
          }
        }

        try {
          console.log(`Converting: ${file.originalname} to PDF...`)

          // LibreOffice command for PPT to PDF conversion
          // Simple --convert-to pdf works best for presentations
          const command = `"${libreOfficePath}" --headless --convert-to pdf --outdir "${convertedDir}" "${file.path}"`

          console.log(`Executing: ${command}`)

          await runLibreOffice(command, {
            timeout: 300000, // 5 minutes for large presentations
            maxBuffer: 100 * 1024 * 1024,
          })

          // Check multiple possible output locations
          const possiblePaths = [
            expectedOutputPath,
            path.join(convertedDir, path.basename(file.path).replace(/\.(pptx|ppt|odp)$/i, ".pdf")),
            file.path.replace(/\.(pptx|ppt|odp)$/i, ".pdf"),
            path.join(path.dirname(file.path), path.basename(file.path).replace(/\.(pptx|ppt|odp)$/i, ".pdf"))
          ]

          let foundPath = null
          for (const checkPath of possiblePaths) {
            if (fs.existsSync(checkPath)) {
              foundPath = checkPath
              console.log(`Found converted file at: ${checkPath}`)
              break
            }
          }

          if (foundPath && foundPath !== expectedOutputPath) {
            fs.renameSync(foundPath, expectedOutputPath)
            console.log(`Moved file to: ${expectedOutputPath}`)
          }

          if (fs.existsSync(expectedOutputPath)) {
            const stats = fs.statSync(expectedOutputPath)

            convertedFiles.push({
              filename: outputFilename,
              originalName: file.originalname,
              fileSize: stats.size,
              originalSize: file.size,
            })

            console.log(`✓ Successfully converted: ${file.originalname} -> ${outputFilename}`)
            console.log(`  Original: ${(file.size / 1024).toFixed(1)} KB -> PDF: ${(stats.size / 1024).toFixed(1)} KB`)
          } else {
            console.error(`PDF file not found at expected path: ${expectedOutputPath}`)
            throw new Error("PDF file not created")
          }

          // Cleanup original file
          if (fs.existsSync(file.path)) {
            fs.unlinkSync(file.path)
          }
        } catch (convError) {
          console.error(`✗ Error converting ${file.originalname}:`, convError.message)

          if (fs.existsSync(file.path)) {
            fs.unlinkSync(file.path)
          }
        }
      }

      if (convertedFiles.length === 0) {
        if (fs.existsSync(convertedDir)) {
          fs.rmSync(convertedDir, { recursive: true, force: true })
        }

        const allProtected = protectedFiles.length > 0 && protectedFiles.length === req.files.length
        logActivity({
          type: "conversion",
          action: allProtected ? "ppt_to_pdf_protected" : "ppt_to_pdf_failed",
          tool: "ppt-to-pdf",
          error: allProtected ? "Password-protected presentation" : "No files converted",
          ip: req.clientIP,
          status: allProtected ? "warning" : "error",
        })

        if (allProtected) {
          return res.status(422).json({
            error: "PASSWORD_PROTECTED",
            message: "This presentation is password-protected. Open it in PowerPoint, remove the password (File → Info → Protect Presentation), save, and upload it again.",
          })
        }
        return res.status(500).json({
          error: "CONVERSION_FAILED",
          message: "We couldn't convert this presentation. It may be damaged - open it in PowerPoint, save a new copy as .pptx and try again.",
        })
      }

      if (req.user) {
        for (const cf of convertedFiles) {
          await recordUserFile({
            userId: req.user.id, plan: req.user.plan, tool: "ppt-to-pdf",
            originalName: cf.filename, jobId,
            storedPath: path.join(convertedDir, cf.filename),
            downloadUrl: `/api/download-ppt-pdf/${jobId}`,
            fileSize: cf.fileSize,
          }).catch(() => {})
        }
      }

      logActivity({
        type: "conversion",
        action: "ppt_to_pdf_complete",
        tool: "ppt-to-pdf",
        conversionType: "ppt-to-pdf",
        fileCount: convertedFiles.length,
        jobId: jobId,
        ip: req.clientIP,
        status: "success",
      })

      res.json({
        success: true,
        message: `${convertedFiles.length} PowerPoint file(s) converted to PDF successfully`,
        jobId: jobId,
        fileCount: convertedFiles.length,
        files: convertedFiles,
      })
    } catch (error) {
      console.error("PPT to PDF Error:", error)

      if (req.files) {
        for (const file of req.files) {
          if (fs.existsSync(file.path)) {
            fs.unlinkSync(file.path)
          }
        }
      }

      logActivity({
        type: "conversion",
        action: "ppt_to_pdf_failed",
        tool: "ppt-to-pdf",
        error: error.message,
        ip: req.clientIP,
        status: "error",
      })

      res.status(500).json({
        error: "Failed to convert PowerPoint to PDF",
        details: error.message,
      })
    }
  })

  // Download endpoint for PPT to PDF
  app.get("/api/download-ppt-pdf/:jobId", async (req, res) => {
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

        return res.status(404).json({ error: "Files not found or expired" })
      }

      const files = fs.readdirSync(convertedDir).filter(f => f.endsWith('.pdf'))

      if (files.length === 0) {
        return res.status(404).json({ error: "No converted PDF files available" })
      }

      // Single file - direct download
      if (files.length === 1) {
        const filePath = path.join(convertedDir, files[0])

        logActivity({
          type: "download",
          action: "file_downloaded",
          jobId: jobId,
          filename: files[0],
          ip: req.clientIP,
          status: "success",
        })

        res.setHeader('Content-Type', 'application/pdf')

        return res.download(filePath, files[0], (err) => {
          if (err) {
            console.error("Download error:", err)
          }

          // Cleanup after download
          setTimeout(() => {
            try {
              if (fs.existsSync(convertedDir)) {
                // kept so the user can download again — sweepOldFiles() deletes it after 1h
                // kept so the user can download again — sweepOldFiles() deletes it after 1h
              }
            } catch (cleanupErr) {
              console.log("Cleanup error:", cleanupErr)
            }
          }, 5000)
        })
      }

      // Multiple files - create ZIP
      const zipFilename = `converted-pdfs-${jobId}.zip`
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

        files.forEach((file) => {
          const filePath = path.join(convertedDir, file)
          archive.file(filePath, { name: file })
        })

        archive.finalize()
      })

      logActivity({
        type: "download",
        action: "zip_downloaded",
        jobId: jobId,
        fileCount: files.length,
        ip: req.clientIP,
        status: "success",
      })

      res.download(zipPath, zipFilename, (err) => {
        if (err) {
          console.error("Download error:", err)
        }

        setTimeout(() => {
          try {
            if (fs.existsSync(zipPath)) {
              fs.unlinkSync(zipPath)
            }
            if (fs.existsSync(convertedDir)) {
              // kept so the user can download again — sweepOldFiles() deletes it after 1h
            }
          } catch (cleanupErr) {
            console.log("Cleanup error:", cleanupErr)
          }
        }, 5000)
      })
    } catch (error) {
      console.error("Download PPT PDF Error:", error)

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
