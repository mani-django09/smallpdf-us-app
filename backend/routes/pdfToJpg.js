const fs = require('fs')
const path = require('path')
const archiver = require('archiver')
const { pdfRequiresPassword, decryptPdfInPlace, pdfRasterDpi, getGhostscriptPath, rasterizePdfPages } = require('../services/pdf')

module.exports = function registerPdfToJpg({
  conversionPost, upload, fileSizeLimiter, dailyConversionLimiter, fileValidation,
  optionalAuth, logActivity,
}) {
  //api/pdf-to-jpg endpoint

  conversionPost("/api/pdf-to-jpg", upload.single("file"), fileSizeLimiter("pdf-to-jpg"), dailyConversionLimiter(), fileValidation, optionalAuth, async (req, res) => {
    req.reportProgress?.('processing')
    try {
      if (!req.file) {
        return res.status(400).json({ error: "No file uploaded" })
      }

      if (await pdfRequiresPassword(req.file.path)) {
        if (fs.existsSync(req.file.path)) fs.unlinkSync(req.file.path)
        return res.status(422).json({ error: "PASSWORD_PROTECTED", message: req.file.originalname, fileName: req.file.originalname })
      }
      await decryptPdfInPlace(req.file.path)

      logActivity({
        type: "upload",
        action: "pdf_uploaded",
        tool: "pdf-to-jpg",
        filename: req.file.originalname,
        fileSize: req.file.size,
        ip: req.clientIP,
        userAgent: req.headers["user-agent"],
        status: "processing",
      })

      console.log("PDF to JPG - File received:", req.file.originalname)

      const inputPath = req.file.path
      const outputDir = path.dirname(inputPath)
      const baseName = path.basename(req.file.filename, path.extname(req.file.filename))

      // multer's stored name is "<timestamp>-<name>"; users must never see that prefix
      // in the names they download (zip name / entries inside the zip).
      const cleanBase = path.basename(req.file.originalname, path.extname(req.file.originalname))

      const quality = req.body.quality || "standard"
      let dpi = 150
      if (quality === "high") dpi = 300
      if (quality === "maximum") dpi = 600
      dpi = await pdfRasterDpi(inputPath, dpi)

      console.log(`Converting PDF to JPG with DPI: ${dpi}...`)

      const gsPath = getGhostscriptPath()
      const outputPattern = path.join(outputDir, `${baseName}-page-%d.jpg`)

      const command = `"${gsPath}" -dNOPAUSE -dBATCH -dSAFER -sDEVICE=jpeg -dJPEGQ=95 -r${dpi} -sOutputFile="${outputPattern}" "${inputPath}"`

      try {
        req.reportProgress?.('rendering')
        await rasterizePdfPages(command, inputPath, outputDir, baseName, "jpeg", dpi)

        const files = fs.readdirSync(outputDir)
        const jpgFiles = files
          .filter((f) => f.startsWith(baseName + "-page-") && f.endsWith(".jpg"))
          .sort((a, b) => {
            const numA = Number.parseInt(a.match(/-page-(\d+)/)?.[1] || "0")
            const numB = Number.parseInt(b.match(/-page-(\d+)/)?.[1] || "0")
            return numA - numB
          })

        if (jpgFiles.length === 0) {
          throw new Error("No JPG files were created.")
        }

        // Clean up the input PDF
        if (fs.existsSync(inputPath)) {
          fs.unlinkSync(inputPath)
        }

        logActivity({
          type: "conversion",
          action: "pdf_to_jpg_complete",
          tool: "pdf-to-jpg",
          conversionType: "pdf-to-jpg",
          filename: req.file.originalname,
          pageCount: jpgFiles.length,
          ip: req.clientIP,
          status: "success",
        })

        // SINGLE PAGE - Return direct JPG download (NO ZIP)
        if (jpgFiles.length === 1) {
          const singleFile = jpgFiles[0]
          const singleFilePath = path.join(outputDir, singleFile)
          const stats = fs.statSync(singleFilePath)

          console.log(`Single page PDF - returning direct JPG: ${singleFile}`)

          res.json({
            success: true,
            message: "PDF converted to JPG successfully",
            pageCount: 1,
            downloadUrl: `/uploads/${singleFile}`,
            originalName: req.file.originalname,
            convertedName: `${cleanBase}.jpg`,
            isZip: false,  // Important: indicate this is NOT a zip
            fileSize: stats.size,
            files: [`/uploads/${singleFile}`],
          })
        }
        // MULTIPLE PAGES - Create ZIP
        else {
          const zipFilename = `${baseName}-images.zip` // unique on disk; display name below
          const zipPath = path.join(outputDir, zipFilename)

          const output = fs.createWriteStream(zipPath)
          const archive = archiver("zip", { zlib: { level: 9 } })

          archive.on("error", (err) => {
            throw err
          })

          archive.pipe(output)

          for (const jpgFile of jpgFiles) {
            const jpgFilePath = path.join(outputDir, jpgFile)
            if (fs.existsSync(jpgFilePath)) {
              // Zero-pad the page number so file managers sort page-2 before page-10.
              const pageNo = jpgFile.match(/-page-(\d+)\.jpg$/)?.[1] || ""
              const padded = pageNo.padStart(String(jpgFiles.length).length, "0")
              archive.file(jpgFilePath, { name: `${cleanBase}-page-${padded}.jpg` })
            }
          }

          await archive.finalize()

          await new Promise((resolve, reject) => {
            output.on("close", resolve)
            output.on("error", reject)
          })

          // Clean up individual JPG files after zipping
          for (const jpgFile of jpgFiles) {
            const jpgFilePath = path.join(outputDir, jpgFile)
            if (fs.existsSync(jpgFilePath)) {
              fs.unlinkSync(jpgFilePath)
            }
          }

          const stats = fs.statSync(zipPath)

          console.log(`Multi-page PDF - created ZIP with ${jpgFiles.length} images: ${zipFilename}`)

          res.json({
            success: true,
            message: `PDF converted to ${jpgFiles.length} JPG images successfully`,
            pageCount: jpgFiles.length,
            downloadUrl: `/uploads/${zipFilename}`,
            originalName: req.file.originalname,
            convertedName: `${cleanBase}-images.zip`,
            isZip: true,  // Important: indicate this IS a zip
            fileSize: stats.size,
          })
        }
      } catch (conversionError) {
        console.error("PDF to JPG conversion error:", conversionError)

        if (fs.existsSync(inputPath)) {
          fs.unlinkSync(inputPath)
        }
        // A timeout / crash part-way leaves the pages already rendered on disk.
        try {
          for (const f of fs.readdirSync(outputDir)) {
            if (f.startsWith(baseName + "-page-") && f.endsWith(".jpg")) fs.unlinkSync(path.join(outputDir, f))
          }
        } catch (_) {}

        logActivity({
          type: "conversion",
          action: "pdf_to_jpg_failed",
          tool: "pdf-to-jpg",
          filename: req.file.originalname,
          error: conversionError.message,
          ip: req.clientIP,
          status: "error",
        })

        // Nothing rendered → the PDF itself is unreadable (not a server fault). GS
        // failing outright ("Command failed", e.g. a macOS "._" file) counts too.
        if (/No JPG files were created|Command failed/.test(conversionError.message)) {
          return res.status(422).json({ error: "CORRUPT_PDF", message: req.file.originalname, fileName: req.file.originalname })
        }
        res.status(500).json({
          error: "PDF to JPG conversion failed.",
          details: conversionError.message,
        })
      }
    } catch (error) {
      console.error("Error:", error)

      logActivity({
        type: "conversion",
        action: "pdf_to_jpg_failed",
        tool: "pdf-to-jpg",
        error: error.message,
        ip: req.clientIP,
        status: "error",
      })

      res.status(500).json({ error: error.message })
    }
  })
}
