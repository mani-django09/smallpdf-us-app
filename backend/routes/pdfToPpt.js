const path = require('path')
const fs = require('fs')
const archiver = require('archiver')
const { genJobId } = require('../services/files')
const { getLibreOfficePath, runLibreOffice } = require('../services/office')
const { PDFDocument: PDFLibDocument } = require('pdf-lib')

module.exports = function registerPdfToPpt({
  conversionPost, upload, fileSizeLimiter, batchLimiter, dailyConversionLimiter,
  fileValidation, virusScan, optionalAuth, logActivity, recordUserFile, app,
}) {
  // PDF to PowerPoint Conversion using LibreOffice
  conversionPost("/api/pdf-to-ppt", upload.array("files", 500), fileSizeLimiter("pdf-to-ppt"), batchLimiter("pdf-to-ppt"), dailyConversionLimiter(), fileValidation, virusScan, optionalAuth, async (req, res) => {
    req.reportProgress?.('processing')
    try {
      if (!req.files || req.files.length === 0) {
        return res.status(400).json({ error: "No PDF files uploaded" })
      }

      logActivity({
        type: "upload",
        action: "pdf_uploaded_for_ppt",
        tool: "pdf-to-ppt",
        fileCount: req.files.length,
        ip: req.clientIP,
        userAgent: req.headers["user-agent"],
        status: "processing",
      })

      console.log(`PDF to PPT - ${req.files.length} file(s) received`)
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
        for (let n = 2; fs.existsSync(path.join(convertedDir, `${baseName}.pptx`)); n++) baseName = `${rawBase} (${n})`
        const outputFilename = `${baseName}.pptx`
        const expectedOutputPath = path.join(convertedDir, outputFilename)

        // Encrypted PDF? Only counts as "password-protected" if the conversion
        // then fails — permissions-only encryption opens fine and converts.
        let isEncrypted = false
        try {
          await PDFLibDocument.load(fs.readFileSync(file.path))
        } catch (e) {
          isEncrypted = /encrypt/i.test(e.message)
        }

        try {
          console.log(`Converting: ${file.originalname} to PPTX...`)

          let conversionSuccess = false

          // Method 1: Direct PDF to PPTX with impress_pdf_import filter
          try {
            const command = `"${libreOfficePath}" --headless --infilter="impress_pdf_import" --convert-to pptx --outdir "${convertedDir}" "${file.path}"`
            console.log(`Executing Method 1: ${command}`)

            await runLibreOffice(command, {
              timeout: 300000,
              maxBuffer: 100 * 1024 * 1024,
            })

            // Check if output was created
            const possiblePaths = [
              expectedOutputPath,
              path.join(convertedDir, path.basename(file.path).replace(/\.pdf$/i, ".pptx")),
            ]

            for (const checkPath of possiblePaths) {
              if (fs.existsSync(checkPath)) {
                if (checkPath !== expectedOutputPath) {
                  fs.renameSync(checkPath, expectedOutputPath)
                }
                conversionSuccess = true
                break
              }
            }
          } catch (method1Error) {
            console.log(`Method 1 failed: ${method1Error.message}`)
          }

          // Method 2: Try via draw_pdf_import filter
          if (!conversionSuccess) {
            try {
              console.log(`Trying Method 2: draw_pdf_import filter...`)
              const command2 = `"${libreOfficePath}" --headless --infilter="draw_pdf_import" --convert-to pptx --outdir "${convertedDir}" "${file.path}"`

              await runLibreOffice(command2, {
                timeout: 300000,
                maxBuffer: 100 * 1024 * 1024,
              })

              const possiblePaths = [
                expectedOutputPath,
                path.join(convertedDir, path.basename(file.path).replace(/\.pdf$/i, ".pptx")),
              ]

              for (const checkPath of possiblePaths) {
                if (fs.existsSync(checkPath)) {
                  if (checkPath !== expectedOutputPath) {
                    fs.renameSync(checkPath, expectedOutputPath)
                  }
                  conversionSuccess = true
                  break
                }
              }
            } catch (method2Error) {
              console.log(`Method 2 failed: ${method2Error.message}`)
            }
          }

          // Method 3: Convert via ODP intermediate format
          if (!conversionSuccess) {
            try {
              console.log(`Trying Method 3: Via ODP intermediate...`)

              const odpOutputName = path.basename(file.path).replace(/\.pdf$/i, ".odp")
              const odpPath = path.join(convertedDir, odpOutputName)

              const command3 = `"${libreOfficePath}" --headless --infilter="impress_pdf_import" --convert-to odp --outdir "${convertedDir}" "${file.path}"`

              await runLibreOffice(command3, {
                timeout: 300000,
                maxBuffer: 100 * 1024 * 1024,
              })

              // Check for ODP file
              let foundOdpPath = null
              const odpPossiblePaths = [
                odpPath,
                path.join(convertedDir, path.basename(file.path).replace(/\.pdf$/i, ".odp")),
              ]

              for (const checkPath of odpPossiblePaths) {
                if (fs.existsSync(checkPath)) {
                  foundOdpPath = checkPath
                  break
                }
              }

              if (foundOdpPath) {
                // Convert ODP to PPTX
                const command4 = `"${libreOfficePath}" --headless --convert-to pptx --outdir "${convertedDir}" "${foundOdpPath}"`

                await runLibreOffice(command4, {
                  timeout: 300000,
                  maxBuffer: 100 * 1024 * 1024,
                })

                // Clean up ODP
                if (fs.existsSync(foundOdpPath)) {
                  fs.unlinkSync(foundOdpPath)
                }

                // Check for PPTX output
                const pptxFromOdp = foundOdpPath.replace(/\.odp$/i, ".pptx")
                if (fs.existsSync(pptxFromOdp)) {
                  if (pptxFromOdp !== expectedOutputPath) {
                    fs.renameSync(pptxFromOdp, expectedOutputPath)
                  }
                  conversionSuccess = true
                }
              }
            } catch (method3Error) {
              console.log(`Method 3 failed: ${method3Error.message}`)
            }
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
            console.log(`  Original: ${(file.size / 1024).toFixed(1)} KB -> PPTX: ${(stats.size / 1024).toFixed(1)} KB`)
          } else {
            console.error(`PPTX file not found at expected path: ${expectedOutputPath}`)
            throw new Error("PPTX file not created")
          }

          // Cleanup original file
          if (fs.existsSync(file.path)) {
            fs.unlinkSync(file.path)
          }
        } catch (convError) {
          console.error(`✗ Error converting ${file.originalname}:`, convError.message)
          if (isEncrypted) protectedFiles.push(file.originalname)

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
          action: allProtected ? "pdf_to_ppt_protected" : "pdf_to_ppt_failed",
          tool: "pdf-to-ppt",
          error: allProtected ? "Password-protected PDF" : "No files converted",
          ip: req.clientIP,
          status: allProtected ? "warning" : "error",
        })

        if (allProtected) {
          return res.status(422).json({
            error: "PASSWORD_PROTECTED",
            message: "This PDF is password-protected. Remove the password with our Unlock PDF tool first, then convert it again.",
          })
        }
        return res.status(500).json({
          error: "CONVERSION_FAILED",
          message: "We couldn't convert this PDF. It may be damaged - please try another file.",
        })
      }

      if (req.user) {
        for (const cf of convertedFiles) {
          await recordUserFile({
            userId: req.user.id, plan: req.user.plan, tool: "pdf-to-ppt",
            originalName: cf.filename, jobId,
            storedPath: path.join(convertedDir, cf.filename),
            downloadUrl: `/api/download-ppt/${jobId}`,
            fileSize: cf.fileSize,
          }).catch(() => {})
        }
      }

      logActivity({
        type: "conversion",
        action: "pdf_to_ppt_complete",
        tool: "pdf-to-ppt",
        conversionType: "pdf-to-ppt",
        fileCount: convertedFiles.length,
        jobId: jobId,
        ip: req.clientIP,
        status: "success",
      })

      res.json({
        success: true,
        message: `${convertedFiles.length} PDF file(s) converted to PowerPoint successfully`,
        jobId: jobId,
        fileCount: convertedFiles.length,
        files: convertedFiles,
      })
    } catch (error) {
      console.error("PDF to PPT Error:", error)

      if (req.files) {
        for (const file of req.files) {
          if (fs.existsSync(file.path)) {
            fs.unlinkSync(file.path)
          }
        }
      }

      logActivity({
        type: "conversion",
        action: "pdf_to_ppt_failed",
        tool: "pdf-to-ppt",
        error: error.message,
        ip: req.clientIP,
        status: "error",
      })

      res.status(500).json({
        error: "Failed to convert PDF to PowerPoint",
        details: error.message,
      })
    }
  })

  // Download endpoint for PDF to PPT
  app.get("/api/download-ppt/:jobId", async (req, res) => {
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

      const files = fs.readdirSync(convertedDir).filter(f => f.endsWith('.pptx'))

      if (files.length === 0) {
        return res.status(404).json({ error: "No converted PowerPoint files available" })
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

        res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.presentationml.presentation')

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
      const zipFilename = `converted-presentations-${jobId}.zip`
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
      console.error("Download PPT Error:", error)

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
