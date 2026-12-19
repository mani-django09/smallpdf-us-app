const fs = require('fs')
const path = require('path')
const { loadPdfForEditing } = require('../services/pdf')
const { genJobId } = require('../services/files')

module.exports = function registerRotatePdf({
  conversionPost, upload, fileSizeLimiter, dailyConversionLimiter, fileValidation,
  virusScan, optionalAuth, logActivity, recordUserFile,
}) {
  // ── Rotate PDF ──────────────────────────────────────────────────────────────
  // Rotates pages by a multiple of 90°. Rotation is ADDITIVE to any rotation the
  // page already has. Optional `pages` (JSON array of 1-based page numbers) limits
  // which pages are rotated; omitted/empty = all pages.
  conversionPost("/api/rotate-pdf", upload.single("file"), fileSizeLimiter("rotate-pdf"), dailyConversionLimiter(), fileValidation, virusScan, optionalAuth, async (req, res) => {
    req.reportProgress?.('processing')
    try {
      if (!req.file) {
        return res.status(400).json({ error: "No PDF file uploaded" })
      }

      const { degrees, PDFName } = require("pdf-lib")

      // Normalise requested angle to one of 0/90/180/270.
      let angle = parseInt(req.body.angle, 10)
      if (isNaN(angle)) angle = 90
      const delta = ((angle % 360) + 360) % 360
      if (delta % 90 !== 0) {
        if (fs.existsSync(req.file.path)) fs.unlinkSync(req.file.path)
        return res.status(400).json({ error: "INVALID_ANGLE", message: "Rotation must be a multiple of 90 degrees." })
      }

      // Optional subset of pages (1-based).
      let targetPages = null
      if (req.body.pages) {
        try {
          const parsed = JSON.parse(req.body.pages)
          if (Array.isArray(parsed) && parsed.length) targetPages = parsed.map(Number)
        } catch (_) { /* ignore - rotate all */ }
      }

      logActivity({
        type: "upload",
        action: "pdf_uploaded_for_rotate",
        tool: "rotate-pdf",
        filename: req.file.originalname,
        fileSize: req.file.size,
        ip: req.clientIP,
        userAgent: req.headers["user-agent"],
        status: "processing",
      })

      const pdf = await loadPdfForEditing(req.file.path, req.file.originalname)

      const pages = pdf.getPages()
      pages.forEach((page, idx) => {
        if (targetPages && !targetPages.includes(idx + 1)) return
        // /Rotate may be inherited from the page tree; reading only the page's own
        // value dropped an inherited 90° (rotating such a page gave 90°, not 180°).
        const inh = page.node.getInheritableAttribute(PDFName.of("Rotate"))
        const current = inh && typeof inh.asNumber === "function" ? inh.asNumber() : (page.getRotation().angle || 0)
        page.setRotation(degrees((((current + delta) % 360) + 360) % 360))
      })

      req.reportProgress?.('saving')
      const outBytes = await pdf.save()
      const baseName = path.basename(req.file.originalname, path.extname(req.file.originalname))
      const outputFilename = `rotated-${baseName}.pdf`
      // Unique stored name: the bare "rotated-<name>.pdf" was shared by every user
      // rotating a same-named file (e.g. scan.pdf), so one could download the
      // other's document. The page names the download from convertedName.
      const storedFilename = `${genJobId()}-${outputFilename}`
      const outputPath = path.join("./uploads", storedFilename)
      fs.writeFileSync(outputPath, outBytes)

      if (fs.existsSync(req.file.path)) fs.unlinkSync(req.file.path)

      // Attach to the user's "My Files" history when logged in (optionalAuth).
      if (req.user) {
        await recordUserFile({
          userId: req.user.id,
          plan: req.user.plan,
          tool: "rotate-pdf",
          originalName: outputFilename,
          storedPath: path.resolve(outputPath),
          downloadUrl: `/uploads/${storedFilename}`,
          fileSize: outBytes.length,
        })
      }

      logActivity({
        type: "conversion",
        action: "rotate_pdf_complete",
        tool: "rotate-pdf",
        conversionType: "rotate-pdf",
        pageCount: pages.length,
        ip: req.clientIP,
        status: "success",
      })

      res.json({
        success: true,
        message: "PDF rotated successfully",
        downloadUrl: `/uploads/${storedFilename}`,
        convertedName: outputFilename,
        pageCount: pages.length,
        angle: delta,
      })
    } catch (error) {
      console.error("Rotate PDF Error:", error)
      if (req.file && fs.existsSync(req.file.path)) {
        try { fs.unlinkSync(req.file.path) } catch (_) {}
      }
      logActivity({
        type: "conversion",
        action: "rotate_pdf_failed",
        tool: "rotate-pdf",
        error: error.message,
        ip: req.clientIP,
        status: error.code ? "warning" : "error",
      })
      if (error.code) return res.status(422).json({ error: error.code, message: error.message, fileName: error.fileName })
      res.status(500).json({ error: error.message })
    }
  })
}
