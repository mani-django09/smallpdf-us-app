const fs = require('fs')
const path = require('path')
const { pdfRequiresPassword, decryptPdfInPlace, pdfRasterDpi, getGhostscriptPath, rasterizePdfPages } = require('../services/pdf')
const { genJobId } = require('../services/files')

module.exports = function registerPdfToPng({
  conversionPost, upload, fileSizeLimiter, dailyConversionLimiter, fileValidation,
  optionalAuth, logActivity,
}) {
  // PDF to PNG Conversion
  conversionPost("/api/pdf-to-png", upload.single("pdf"), fileSizeLimiter("pdf-to-png"), dailyConversionLimiter(), fileValidation, optionalAuth, async (req, res) => {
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
        tool: "pdf-to-png",
        filename: req.file.originalname,
        fileSize: req.file.size,
        ip: req.clientIP,
        userAgent: req.headers["user-agent"],
        status: "processing",
      })

      console.log("PDF to PNG - File received:", req.file.originalname)

      const inputPath = req.file.path
      const outputDir = path.dirname(inputPath)
      const baseName = path.basename(req.file.filename, path.extname(req.file.filename))
      const jobId = genJobId()

      // Quality → DPI, matching pdf-to-jpg (standard 150 / high 300 / maximum 600).
      const quality = req.body.quality || "standard"
      let dpi = 150
      if (quality === "high") dpi = 300
      if (quality === "maximum") dpi = 600
      dpi = await pdfRasterDpi(inputPath, dpi)

      console.log(`Converting PDF to PNG with DPI: ${dpi} (quality=${quality})...`)

      const gsPath = getGhostscriptPath()
      const outputPattern = path.join(outputDir, `${jobId}-page-%d.png`)

      const command = `"${gsPath}" -dNOPAUSE -dBATCH -dSAFER -sDEVICE=png16m -r${dpi} -sOutputFile="${outputPattern}" "${inputPath}"`

      try {
        req.reportProgress?.('rendering')
        await rasterizePdfPages(command, inputPath, outputDir, jobId, "png", dpi)

        const files = fs.readdirSync(outputDir)
        const pngFiles = files
          .filter((f) => f.startsWith(jobId + "-page-") && f.endsWith(".png"))
          .sort((a, b) => {
            const numA = Number.parseInt(a.match(/-page-(\d+)/)?.[1] || "0")
            const numB = Number.parseInt(b.match(/-page-(\d+)/)?.[1] || "0")
            return numA - numB
          })

        if (pngFiles.length === 0) {
          throw new Error("No PNG files were created.")
        }

        if (fs.existsSync(inputPath)) {
          fs.unlinkSync(inputPath)
        }

        console.log(`PDF to PNG - ${pngFiles.length} pages converted`)

        // Readable names for /api/download (single file / zip entries / zip name).
        // Page numbers are zero-padded so page-2 sorts before page-10.
        try {
          const cleanBase = path.basename(req.file.originalname, path.extname(req.file.originalname))
          const width = String(pngFiles.length).length
          const meta = pngFiles.map((pf) => {
            const n = pf.match(/-page-(\d+)\.png$/)?.[1] || "1"
            return { stored: pf, download: `${cleanBase}-page-${n.padStart(width, "0")}.png` }
          })
          fs.writeFileSync(path.join(outputDir, `${jobId}-names.json`), JSON.stringify(meta))
          fs.writeFileSync(path.join(outputDir, `${jobId}-zipname.txt`), `${cleanBase}-images.zip`)
        } catch (_) {}

        logActivity({
          type: "conversion",
          action: "pdf_to_png_complete",
          tool: "pdf-to-png",
          conversionType: "pdf-to-png",
          filename: req.file.originalname,
          pageCount: pngFiles.length,
          jobId: jobId,
          ip: req.clientIP,
          status: "success",
        })

        res.json({
          success: true,
          message: `PDF converted to ${pngFiles.length} PNG image(s) successfully`,
          jobId: jobId,
          pageCount: pngFiles.length,
          originalName: req.file.originalname,
          files: pngFiles.map((f) => `/uploads/${f}`),
        })
      } catch (conversionError) {
        console.error("PDF to PNG conversion error:", conversionError)

        if (fs.existsSync(inputPath)) {
          fs.unlinkSync(inputPath)
        }

        logActivity({
          type: "conversion",
          action: "pdf_to_png_failed",
          tool: "pdf-to-png",
          filename: req.file.originalname,
          error: conversionError.message,
          ip: req.clientIP,
          status: "error",
        })

        // Nothing rendered: either GS found no pages or exited with an error before
        // the first page (not a PDF, e.g. a macOS "._" file) → unreadable input.
        const renderedAny = (() => { try { return fs.readdirSync(outputDir).some((f) => f.startsWith(jobId + "-page-")) } catch (_) { return false } })()
        try { for (const f of fs.readdirSync(outputDir)) if (f.startsWith(jobId + "-page-")) fs.unlinkSync(path.join(outputDir, f)) } catch (_) {}
        if (!renderedAny || /No PNG files were created/.test(conversionError.message)) {
          return res.status(422).json({ error: "CORRUPT_PDF", message: req.file.originalname, fileName: req.file.originalname })
        }
        res.status(500).json({
          error: "PDF to PNG conversion failed.",
          details: conversionError.message,
        })
      }
    } catch (error) {
      console.error("Error:", error)

      logActivity({
        type: "conversion",
        action: "pdf_to_png_failed",
        tool: "pdf-to-png",
        error: error.message,
        ip: req.clientIP,
        status: "error",
      })

      res.status(500).json({ error: error.message })
    }
  })
}
