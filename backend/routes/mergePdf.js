const fs = require('fs')
const util = require('util')
const path = require('path')
const { PDFDocument: PDFLibDocument } = require('pdf-lib')
const { safeUnlink, genJobId } = require('../services/files')

module.exports = function registerMergePdf({
  conversionPost, upload, fileSizeLimiter, batchLimiter, dailyConversionLimiter,
  fileValidation, virusScan, optionalAuth, logActivity, recordUserFile,
}) {
  conversionPost("/api/merge-pdf", upload.array("files", 500), fileSizeLimiter("merge-pdf"), batchLimiter("merge-pdf"), dailyConversionLimiter(), fileValidation, virusScan, optionalAuth, async (req, res) => {
    const started = performance.now()
    req.reportProgress?.('processing')
    try {
      if (!req.files || req.files.length < 2) {
        return res.status(400).json({ error: "At least 2 PDF files required for merging" })
      }

      logActivity({
        type: "upload",
        action: "pdfs_uploaded",
        tool: "merge-pdf",
        fileCount: req.files.length,
        ip: req.clientIP,
        userAgent: req.headers["user-agent"],
        status: "processing",
      })

      console.log(`Merge PDF - ${req.files.length} files received`)

      const mergedPdf = await PDFLibDocument.create()

      for (let i = 0; i < req.files.length; i++) {
        req.reportProgress?.('file', i + 1, req.files.length)
        const file = req.files[i]
        console.log(`Processing file ${i + 1}/${req.files.length}: ${file.originalname}`)

        // pdf-lib is lenient on load, so a damaged file can "load" and then blow
        // up in copyPages — touching the page tree here surfaces that early.
        const loadPdf = async (p) => { const d = await PDFLibDocument.load(fs.readFileSync(p)); d.getPages(); return d }
        let pdf
        try {
          pdf = await loadPdf(file.path)
        } catch (loadErr) {
          // Encrypted (e-tickets, bank/utility bills often carry a permissions-
          // only lock) or damaged. pdf-lib can't decrypt, and `ignoreEncryption`
          // just copies still-encrypted streams — so let qpdf rewrite the file:
          // --decrypt removes permissions-only encryption (no password needed)
          // and qpdf's rewrite also repairs broken xref tables.
          const fixed = file.path + ".fixed.pdf"
          try {
            await util.promisify(require("child_process").execFile)("qpdf", ["--decrypt", file.path, fixed], { timeout: 90000 })
          } catch (_) { /* exit 3 = warnings, output still written */ }
          if (fs.existsSync(fixed) && fs.statSync(fixed).size > 0) {
            try { pdf = await loadPdf(fixed) } catch (_) {}
          }
          await safeUnlink(fixed)
          if (!pdf) {
            const needsPassword = /encrypt/i.test(loadErr.message)
            const err = new Error(needsPassword
              ? `"${file.originalname}" is protected with an open password. Remove it with our Unlock PDF tool first, then merge again.`
              : `Could not read "${file.originalname}". The file may be damaged - try re-saving or re-downloading it.`)
            err.code = needsPassword ? "PASSWORD_PROTECTED" : "CORRUPT_PDF"
            err.fileName = file.originalname
            throw err
          }
          console.log(`Decrypted/repaired with qpdf: ${file.originalname}`)
        }
        const pages = await mergedPdf.copyPages(pdf, pdf.getPageIndices())
        pages.forEach((page) => {
          mergedPdf.addPage(page)
        })
        console.log(`Added ${pages.length} pages from ${file.originalname}`)
      }

      req.reportProgress?.('saving')
      const mergedPdfBytes = await mergedPdf.save()
      // Unguessable: uploads/ is public — "merged-<ms>.pdf" could be enumerated by timestamp.
      const outputFilename = `merged-${genJobId()}.pdf`
      const outputPath = path.join("./uploads", outputFilename)

      fs.writeFileSync(outputPath, mergedPdfBytes)

      console.log(`Merged PDF created: ${outputFilename}`)

      for (const file of req.files) {
        if (fs.existsSync(file.path)) {
          fs.unlinkSync(file.path)
        }
      }

      const totalPages = mergedPdf.getPageCount()

      logActivity({
        type: "conversion",
        action: "merge_pdf_complete",
        tool: "merge-pdf",
        conversionType: "merge-pdf",
        fileCount: req.files.length,
        pageCount: totalPages,
        ip: req.clientIP,
        status: "success",
      })

      // Attach to the user's "My Files" history when logged in (optionalAuth).
      if (req.user) {
        await recordUserFile({
          userId: req.user.id,
          plan: req.user.plan,
          tool: "merge-pdf",
          originalName: outputFilename,
          storedPath: path.resolve(outputPath),
          downloadUrl: `/uploads/${outputFilename}`,
          fileSize: mergedPdfBytes.length,
        })
      }

      res.json({
        success: true,
        message: `${req.files.length} PDF files merged successfully`,
        downloadUrl: `/uploads/${outputFilename}`,
        convertedName: outputFilename,
        pageCount: totalPages,
        outputBytes: mergedPdfBytes.length,
        processingMs: Math.round(performance.now() - started),
        fileCount: req.files.length,
      })
    } catch (error) {
      console.error("Merge PDF Error:", error)

      if (req.files) {
        for (const file of req.files) {
          if (fs.existsSync(file.path)) {
            fs.unlinkSync(file.path)
          }
        }
      }

      logActivity({
        type: "conversion",
        action: "merge_pdf_failed",
        tool: "merge-pdf",
        error: error.message,
        ip: req.clientIP,
        status: error.code ? "warning" : "error",
      })

      // Input problems (password / damaged file) are 422 with a readable message.
      res.status(error.code ? 422 : 500).json({ error: error.code || "MERGE_FAILED", message: error.message, fileName: error.fileName })
    }
  })
}
