const path = require('path')
const fs = require('fs')
const util = require('util')
const archiver = require('archiver')
const { execPromise } = require('../services/processRunner')
const { genJobId } = require('../services/files')
const { PDFDocument: PDFLibDocument } = require('pdf-lib')

module.exports = function registerUnlockPdf({
  conversionPost, upload, fileSizeLimiter, batchLimiter, dailyConversionLimiter,
  fileValidation, virusScan, optionalAuth, logActivity, safeUploadName, recordUserFile,
  app,
}) {
  // Helper function to check if qpdf is installed
  async function checkQpdfInstalled() {
    try {
      await execPromise('qpdf --version')
      return true
    } catch (error) {
      return false
    }
  }

  // Unlock PDF - Remove password and restrictions while preserving ALL content
  conversionPost("/api/unlock-pdf", upload.array("files", 20), fileSizeLimiter("unlock-pdf"), batchLimiter("unlock-pdf"), dailyConversionLimiter(), fileValidation, virusScan, optionalAuth, async (req, res) => {
    req.reportProgress?.('processing')
    try {
      if (!req.files || req.files.length === 0) {
        return res.status(400).json({ error: "No PDF files uploaded" })
      }

      logActivity({
        type: "upload",
        action: "pdf_uploaded_for_unlock",
        tool: "unlock-pdf",
        fileCount: req.files.length,
        ip: req.clientIP,
        userAgent: req.headers["user-agent"],
        status: "processing",
      })

      console.log(`Unlock PDF - ${req.files.length} file(s) received`)

      // Parse passwords JSON
      let passwords = {}
      try {
        if (req.body.passwords) {
          passwords = JSON.parse(req.body.passwords)
        }
      } catch (e) {
        console.log("No passwords provided")
      }
      // The browser keys passwords by the file's real name, but multer's upload
      // step rewrote file.originalname through safeUploadName() — key the map
      // the same way so the lookup below still matches.
      if (passwords && typeof passwords === "object") {
        for (const [k, v] of Object.entries(passwords)) {
          const safeKey = safeUploadName(k)
          if (!(safeKey in passwords)) passwords[safeKey] = v
        }
      }

      const jobId = genJobId()
      const unlockedDir = path.join(__dirname, "..", "unlocked", jobId)

      if (!fs.existsSync(unlockedDir)) {
        fs.mkdirSync(unlockedDir, { recursive: true })
      }

      // Check if qpdf is available
      const hasQpdf = await checkQpdfInstalled()

      if (!hasQpdf) {
        console.log("⚠️  WARNING: qpdf not installed. Install it for best results:")
        console.log("   Ubuntu/Debian: sudo apt-get install qpdf")
        console.log("   macOS: brew install qpdf")
        console.log("   Falling back to pdf-lib (may not fully remove all restrictions)")
      }

      const unlockedFiles = []
      const errors = []

      for (let i = 0; i < req.files.length; i++) {
        req.reportProgress?.('file', i + 1, req.files.length)
        const file = req.files[i]
        const ext = path.extname(file.originalname).toLowerCase()

        if (ext !== ".pdf") {
          console.log(`Skipping non-PDF file: ${file.originalname}`)
          if (fs.existsSync(file.path)) {
            fs.unlinkSync(file.path)
          }
          continue
        }

        const baseName = path.basename(file.originalname, ext)
        const outputFilename = `unlocked-${baseName}.pdf`
        const expectedOutputPath = path.join(unlockedDir, outputFilename)

        try {
          console.log(`\n🔓 Unlocking: ${file.originalname}...`)

          // Get password for this file if provided
          const filePassword = passwords[file.originalname] || ""

          let unlockSuccess = false
          // Set when qpdf says the open password is missing/wrong — then the
          // pdf-lib fallback is pointless (it can't decrypt; with ignoreEncryption
          // it just copies still-encrypted streams → blank/garbage pages).
          let passwordProblem = false

          // =========================================
          // METHOD 1: QPDF (BEST - Preserves everything perfectly)
          // =========================================
          if (hasQpdf && !unlockSuccess) {
            try {
              console.log(`   Trying qpdf...`)

              // No shell: the password is user input, passed as a plain argv
              // entry (the old shell quoting also broke on Windows). Without a
              // password, --decrypt still removes owner-only restrictions.
              const qpdfArgs = filePassword
                ? [`--password=${filePassword}`, "--decrypt", file.path, expectedOutputPath]
                : ["--decrypt", file.path, expectedOutputPath]
              try {
                await util.promisify(require("child_process").execFile)("qpdf", qpdfArgs, {
                  timeout: 90000,
                  maxBuffer: 200 * 1024 * 1024,
                })
              } catch (e) {
                // Exit code 3 = succeeded with warnings (common on slightly broken files).
                if (e.code !== 3) throw e
              }

              // Verify output exists and has content
              if (fs.existsSync(expectedOutputPath)) {
                const stats = fs.statSync(expectedOutputPath)

                if (stats.size > 0) {
                  unlockSuccess = true
                  console.log(`   ✅ qpdf succeeded - ${(stats.size / 1024).toFixed(1)} KB`)
                } else {
                  console.log(`   ❌ qpdf created empty file`)
                  fs.unlinkSync(expectedOutputPath)
                }
              }
            } catch (qpdfError) {
              // The error message echoes the full command line — never log the
              // user's PDF password (these are often bank-statement passwords).
              const safeMsg = filePassword ? String(qpdfError.message).split(filePassword).join('***') : qpdfError.message
              console.log(`   ❌ qpdf failed: ${safeMsg}`)

              // Check for specific error messages
              if (qpdfError.message.includes('invalid password')) passwordProblem = true

              // Clean up failed output
              if (fs.existsSync(expectedOutputPath)) {
                fs.unlinkSync(expectedOutputPath)
              }
            }
          }

          // =========================================
          // METHOD 2: pdf-lib CAREFUL COPY (Good - Preserves content)
          // =========================================
          if (!unlockSuccess && !passwordProblem) {
            try {
              console.log(`   Trying pdf-lib...`)

              const pdfBytes = fs.readFileSync(file.path)

              // Load the encrypted PDF
              let srcDoc
              if (filePassword) {
                try {
                  srcDoc = await PDFLibDocument.load(pdfBytes, {
                    password: filePassword,
                    ignoreEncryption: false // Try with password first
                  })
                } catch (pwError) {
                  // If password fails, try ignoring encryption
                  srcDoc = await PDFLibDocument.load(pdfBytes, {
                    ignoreEncryption: true
                  })
                }
              } else {
                srcDoc = await PDFLibDocument.load(pdfBytes, {
                  ignoreEncryption: true
                })
              }

              const pageCount = srcDoc.getPageCount()
              console.log(`   PDF has ${pageCount} pages`)

              // Create a completely new PDF document
              const destDoc = await PDFLibDocument.create()

              // Copy METADATA first
              try {
                const title = srcDoc.getTitle()
                const author = srcDoc.getAuthor()
                const subject = srcDoc.getSubject()
                const keywords = srcDoc.getKeywords()

                if (title) destDoc.setTitle(title)
                if (author) destDoc.setAuthor(author)
                if (subject) destDoc.setSubject(subject)
                if (keywords) destDoc.setKeywords(keywords)
              } catch (metaError) {
                console.log(`   ⚠️  Could not copy metadata: ${metaError.message}`)
              }

              // Copy ALL pages with ALL content
              const pageIndices = Array.from({ length: pageCount }, (_, i) => i)
              const copiedPages = await destDoc.copyPages(srcDoc, pageIndices)

              // Add each page to the new document
              for (const page of copiedPages) {
                destDoc.addPage(page)
              }

              // Save the new PDF WITHOUT any encryption
              const unlockedBytes = await destDoc.save({
                useObjectStreams: false,
                addDefaultPage: false,
                objectsPerTick: 50,
              })

              fs.writeFileSync(expectedOutputPath, unlockedBytes)

              // Verify output
              if (fs.existsSync(expectedOutputPath)) {
                const stats = fs.statSync(expectedOutputPath)

                if (stats.size > 1000) { // At least 1KB
                  // Verify the PDF can be read
                  try {
                    const testBytes = fs.readFileSync(expectedOutputPath)
                    const testDoc = await PDFLibDocument.load(testBytes)
                    const testPageCount = testDoc.getPageCount()

                    if (testPageCount === pageCount) {
                      unlockSuccess = true
                      console.log(`   ✅ pdf-lib succeeded - ${pageCount} pages, ${(stats.size / 1024).toFixed(1)} KB`)
                    } else {
                      console.log(`   ❌ Page count mismatch: ${testPageCount} vs ${pageCount}`)
                      fs.unlinkSync(expectedOutputPath)
                    }
                  } catch (verifyError) {
                    console.log(`   ❌ Output verification failed: ${verifyError.message}`)
                    fs.unlinkSync(expectedOutputPath)
                  }
                } else {
                  console.log(`   ❌ Output too small: ${stats.size} bytes`)
                  fs.unlinkSync(expectedOutputPath)
                }
              }
            } catch (pdfLibError) {
              console.log(`   ❌ pdf-lib failed: ${pdfLibError.message}`)

              if (/password|encrypt/i.test(pdfLibError.message)) passwordProblem = true

              if (fs.existsSync(expectedOutputPath)) {
                fs.unlinkSync(expectedOutputPath)
              }
            }
          }


          if (unlockSuccess && fs.existsSync(expectedOutputPath)) {
            const stats = fs.statSync(expectedOutputPath)

            unlockedFiles.push({
              filename: outputFilename,
              originalName: file.originalname,
              unlockedName: outputFilename,
              fileSize: stats.size,
              originalSize: file.size,
            })

            console.log(`✅ Successfully unlocked: ${file.originalname}`)
          } else {
            // One error per file, with a code the page can localize.
            const code = passwordProblem ? (filePassword ? "WRONG_PASSWORD" : "NEEDS_PASSWORD") : "UNREADABLE"
            errors.push({
              filename: file.originalname,
              code,
              error: code === "WRONG_PASSWORD" ? "Wrong password. Please check it and try again."
                : code === "NEEDS_PASSWORD" ? "This PDF needs its open password. Enter it and try again."
                : "Could not read this PDF. The file may be damaged."
            })

            console.error(`❌ Failed to unlock: ${file.originalname}`)
          }

          // Cleanup original file
          if (fs.existsSync(file.path)) {
            fs.unlinkSync(file.path)
          }
        } catch (unlockError) {
          console.error(`❌ Error unlocking ${file.originalname}:`, unlockError.message)

          errors.push({
            filename: file.originalname,
            error: unlockError.message
          })

          if (fs.existsSync(file.path)) {
            fs.unlinkSync(file.path)
          }
        }
      }

      // Check if any files were unlocked
      if (unlockedFiles.length === 0) {
        if (fs.existsSync(unlockedDir)) {
          fs.rmSync(unlockedDir, { recursive: true, force: true })
        }

        logActivity({
          type: "conversion",
          action: "unlock_pdf_failed",
          tool: "unlock-pdf",
          error: "No files unlocked",
          ip: req.clientIP,
          status: errors.length && errors.every(e => e.code !== "UNREADABLE") ? "warning" : "error",
        })

        const errorDetails = errors.length > 0
          ? errors.map(e => `${e.filename}: ${e.error}`).join('; ')
          : 'Could not unlock any files. Check passwords and try again.'

        // User-input problem (password / damaged file), not a server fault.
        return res.status(422).json({
          error: "No files were unlocked.",
          details: errorDetails,
          errors: errors
        })
      }

      logActivity({
        type: "conversion",
        action: "unlock_pdf_complete",
        tool: "unlock-pdf",
        conversionType: "unlock-pdf",
        fileCount: unlockedFiles.length,
        jobId: jobId,
        ip: req.clientIP,
        status: "success",
      })

      console.log(`\n✅ UNLOCK COMPLETE: ${unlockedFiles.length}/${req.files.length} files`)

      // If single file, return direct download URL
      if (unlockedFiles.length === 1) {
        const singleFile = unlockedFiles[0]
        // jobId prefix: the bare "unlocked-<name>.pdf" was shared by everyone who
        // unlocked a same-named file (e.g. statement.pdf), so one user's download
        // could serve another user's document. The page names the download from
        // unlockedName, so the stored name can be unique.
        const storedName = `${jobId}-${singleFile.filename}`
        const uploadPath = path.join(__dirname, "..", "uploads", storedName)
        fs.copyFileSync(path.join(unlockedDir, singleFile.filename), uploadPath)

        if (req.user) {
          await recordUserFile({
            userId: req.user.id,
            plan: req.user.plan,
            tool: "unlock-pdf",
            originalName: singleFile.filename,
            storedPath: path.resolve(uploadPath),
            downloadUrl: `/uploads/${storedName}`,
            fileSize: singleFile.fileSize,
          })
        }

        res.json({
          success: true,
          message: "PDF unlocked - all restrictions removed",
          jobId: jobId,
          fileCount: 1,
          downloadUrl: `/uploads/${storedName}`,
          files: unlockedFiles,
          errors: errors.length > 0 ? errors : undefined
        })
      } else {
        res.json({
          success: true,
          message: `${unlockedFiles.length} PDFs unlocked - all restrictions removed`,
          jobId: jobId,
          fileCount: unlockedFiles.length,
          files: unlockedFiles,
          errors: errors.length > 0 ? errors : undefined
        })
      }
    } catch (error) {
      console.error("❌ Unlock PDF Error:", error)

      if (req.files) {
        for (const file of req.files) {
          if (fs.existsSync(file.path)) {
            fs.unlinkSync(file.path)
          }
        }
      }

      logActivity({
        type: "conversion",
        action: "unlock_pdf_failed",
        tool: "unlock-pdf",
        error: error.message,
        ip: req.clientIP,
        status: "error",
      })

      res.status(500).json({
        error: "Failed to unlock PDF",
        details: error.message,
      })
    }
  })

  // Download endpoint (unchanged)
  app.get("/api/download-unlocked/:jobId", async (req, res) => {
    try {
      const { jobId } = req.params
      const unlockedDir = path.join(__dirname, "..", "unlocked", jobId)

      if (!fs.existsSync(unlockedDir)) {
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

      const files = fs.readdirSync(unlockedDir).filter(f => f.endsWith('.pdf'))

      if (files.length === 0) {
        return res.status(404).json({ error: "No unlocked PDF files available" })
      }

      // Single file - direct download
      if (files.length === 1) {
        const filePath = path.join(unlockedDir, files[0])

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

          setTimeout(() => {
            try {
              if (fs.existsSync(unlockedDir)) {
                // kept so the user can download again — sweepOldFiles() deletes it after 1h
              }
            } catch (cleanupErr) {
              console.log("Cleanup error:", cleanupErr)
            }
          }, 5000)
        })
      }

      // Multiple files - create ZIP
      const zipFilename = `unlocked-pdfs-${jobId}.zip`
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
          const filePath = path.join(unlockedDir, file)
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
            if (fs.existsSync(unlockedDir)) {
              // kept so the user can download again — sweepOldFiles() deletes it after 1h
            }
          } catch (cleanupErr) {
            console.log("Cleanup error:", cleanupErr)
          }
        }, 5000)
      })
    } catch (error) {
      console.error("Download error:", error)

      logActivity({
        type: "download",
        action: "download_failed",
        jobId: req.params.jobId,
        error: error.message,
        ip: req.clientIP,
        status: "error",
      })

      if (!res.headersSent) {
        res.status(500).json({ error: "Failed to download", details: error.message })
      }
    }
  })
}
