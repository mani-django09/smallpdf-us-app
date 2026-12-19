const fs = require('node:fs')
const path = require('node:path')

module.exports = function createFileValidation(logActivity) {
  return function fileValidation(req, res, next) {
    if (!req.files && !req.file) {
      return next()
    }

    const files = req.files || [req.file]
    const validationErrors = []

    for (const file of files) {
      // Check file size (max 100MB)
      if (file.size > 100 * 1024 * 1024) {
        validationErrors.push({
          file: file.originalname,
          error: "File size exceeds 100MB limit",
        })
        continue
      }

      // Check file extension - UPDATED WITH EXCEL FORMATS
      const ext = path.extname(file.originalname).toLowerCase()
      const allowedExtensions = [
        // .jfif/.jpe are plain JPEGs (Windows names images saved from a browser
        // ".jfif") — ~45 compress-image uploads a fortnight were rejected here.
        ".pdf", ".doc", ".docx", ".png", ".jpg", ".jpeg", ".jfif", ".jpe", ".webp",
        ".heic", ".heif",
        ".xlsx", ".xls", ".ods", ".csv",
        ".pptx", ".ppt", ".odp"

      ]

      if (!allowedExtensions.includes(ext)) {
        validationErrors.push({
          file: file.originalname,
          error: `Invalid file type: ${ext}`,
        })
        continue
      }

      // Check MIME type - UPDATED WITH EXCEL FORMATS
      const allowedMimeTypes = [
        "application/pdf",
        "application/msword",
        "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        "image/png",
        "image/jpeg",
        "image/jpg",
        "image/webp",
        "image/heic",
        "image/heif",
        "image/heic-sequence",
        "image/heif-sequence",
        "application/vnd.ms-excel",
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "application/vnd.oasis.opendocument.spreadsheet",
        "text/csv",
        "application/csv",
        "application/vnd.ms-powerpoint",
        "application/vnd.openxmlformats-officedocument.presentationml.presentation",
        "application/vnd.oasis.opendocument.presentation"

      ]

      // Some browsers/OSes send an empty or generic MIME type for HEIC/HEIF.
      // Trust the extension in that case since it already passed the allow-list above.
      const isHeicByExt = ext === ".heic" || ext === ".heif"
      const genericMime = !file.mimetype || file.mimetype === "application/octet-stream"
      // Same for office files: devices without Office installed send no MIME type
      // (→ application/octet-stream) for .docx/.xlsx/..., and CSV often arrives as
      // text/plain. The executable-signature check below still applies.
      // (.pdf too: Android pickers / Windows without a PDF app send no MIME type.)
      // (Images too: some browsers/OSes send an empty type for .jpg/.png — the
      // jpg-to-pdf preview then failed with "File validation failed".)
      const isOfficeByExt = [".jpg", ".jpeg", ".jfif", ".jpe", ".png", ".webp", ".pdf", ".csv", ".ods", ".doc", ".docx", ".xls", ".xlsx", ".ppt", ".pptx", ".odp"].includes(ext)
      const sheetMimeOk = isOfficeByExt && (genericMime || (ext === ".csv" && file.mimetype === "text/plain"))
      if (!allowedMimeTypes.includes(file.mimetype) && !(isHeicByExt && genericMime) && !sheetMimeOk) {
        validationErrors.push({
          file: file.originalname,
          error: `Invalid MIME type: ${file.mimetype}`,
        })
        continue
      }

      // Check for executable signatures (basic malware detection)
      try {
        const fileBuffer = fs.readFileSync(file.path)
        const header = fileBuffer.slice(0, 4).toString("hex")

        // Check for executable signatures
        const executableSignatures = [
          "4d5a9000", // EXE
          "7f454c46", // ELF
          "cafebabe", // Mach-O
          "feedface", // Mach-O
        ]

        if (executableSignatures.some((sig) => header.startsWith(sig))) {
          validationErrors.push({
            file: file.originalname,
            error: "Executable file detected - blocked for security",
          })

          if (fs.existsSync(file.path)) {
            fs.unlinkSync(file.path)
          }
          continue
        }

        // Verify file header matches extension - UPDATED WITH EXCEL FORMATS
        const fileSignatures = {
          pdf: ["25504446"], // %PDF
          png: ["89504e47"], // PNG signature
          jpg: [
            "ffd8ffe0", "ffd8ffe1", "ffd8ffe2", "ffd8ffe3",
            "ffd8ffe8", "ffd8ffdb", "ffd8ffed",
          ],
          jpeg: [
            "ffd8ffe0", "ffd8ffe1", "ffd8ffe2", "ffd8ffe3",
            "ffd8ffe8", "ffd8ffdb", "ffd8ffed",
          ],
          webp: ["52494646"], // RIFF (WEBP)
          xlsx: ["504b0304"], // ZIP-based (XLSX files are ZIP archives)
          xls: ["d0cf11e0"],  // OLE compound document (older Excel)
          ods: ["504b0304"],  // ZIP-based (ODS files are ZIP archives)
          docx: ["504b0304"], // ZIP-based
          doc: ["d0cf11e0"],  // OLE compound document
          pptx: ["504b0304"],
          odp: ["504b0304"]

        }

        const detectedType = Object.keys(fileSignatures).find((type) =>
          fileSignatures[type].some((sig) => header.startsWith(sig))
        )

        // Allow .jpg/.jpeg interchangeably, skip validation for complex formats
        if (detectedType) {
          const isJpegFile = ext === ".jpg" || ext === ".jpeg" || ext === ".jfif" || ext === ".jpe"
          const isJpegDetected = detectedType === "jpg" || detectedType === "jpeg"
          const isWebpFile = ext === ".webp"
          const isCsvFile = ext === ".csv"
          const isZipBased = ext === ".xlsx" || ext === ".ods" || ext === ".docx"
          const isOleBased = ext === ".xls" || ext === ".doc"

          // Allow JPEG variants
          if (isJpegFile && isJpegDetected) {
            // This is fine
          }
          // Skip strict validation for WEBP and CSV (complex/text formats)
          else if (isWebpFile || isCsvFile) {
            // Allow to pass
          }
          // ZIP-based formats (xlsx, ods, docx) all have same signature
          else if (isZipBased && detectedType === "xlsx") {
            // Allow - they're all ZIP archives
          }
          // OLE-based formats (xls, doc) have same signature
          else if (isOleBased && (detectedType === "xls" || detectedType === "doc")) {
            // Allow - they're all OLE compound documents
          }
          // Check other mismatches
          else if (!ext.includes(detectedType) && !(isJpegFile && isJpegDetected)) {
            // For non-matching, only warn in console, don't block
            console.log(`Note: File ${file.originalname} extension ${ext} detected as ${detectedType}`)
          }
        }
      } catch (validationError) {
        console.error("File validation error:", validationError)
      }
    }

    if (validationErrors.length > 0) {
      logActivity({
        type: "security_incident",
        action: "file_validation_failed",
        ip: req.clientIP,
        userAgent: req.headers["user-agent"],
        errors: validationErrors,
        status: "blocked",
      })

      return res.status(400).json({
        error: "File validation failed",
        details: validationErrors,
      })
    }

    next()
  }
}
