const path = require('path')
const fs = require('fs')
const util = require('util')
const archiver = require('archiver')
const { genJobId, safeUnlink } = require('../services/files')
const { getLibreOfficePath, runLibreOffice } = require('../services/office')

module.exports = function registerExcelToPdf({
  conversionPost, upload, fileSizeLimiter, dailyConversionLimiter, fileValidation,
  virusScan, optionalAuth, logActivity, recordUserFile, app,
}) {
    // EXCEL TO PDF ENDPOINTS

  // Excel to PDF Conversion
  conversionPost("/api/excel-to-pdf", upload.single("file"), fileSizeLimiter("excel-to-pdf"), dailyConversionLimiter(), fileValidation, virusScan, optionalAuth, async (req, res) => {
    req.reportProgress?.('processing')
    try {
      if (!req.file) {
        return res.status(400).json({ error: "No Excel file uploaded" })
      }

      // Normalize to array for the rest of the processing logic
      req.files = [req.file]

      logActivity({
        type: "upload",
        action: "excel_uploaded",
        tool: "excel-to-pdf",
        fileCount: req.files.length,
        ip: req.clientIP,
        userAgent: req.headers["user-agent"],
        status: "processing",
      })

      console.log(`Excel to PDF - ${req.files.length} file(s) received`)

      const jobId = genJobId()
      const convertedDir = path.join(__dirname, "..", "converted", jobId)

      if (!fs.existsSync(convertedDir)) {
        fs.mkdirSync(convertedDir, { recursive: true })
      }

      const libreOfficePath = getLibreOfficePath()
      const convertedFiles = []
      let lastConvError = ""

      for (let i = 0; i < req.files.length; i++) {
        req.reportProgress?.('file', i + 1, req.files.length)
        const file = req.files[i]

        // Get file extension
        const ext = path.extname(file.originalname).toLowerCase()
        const validExtensions = [".xlsx", ".xls", ".ods", ".csv"]

        if (!validExtensions.includes(ext)) {
          console.log(`Skipping non-Excel file: ${file.originalname}`)
          if (fs.existsSync(file.path)) {
            fs.unlinkSync(file.path)
          }
          continue
        }

        const baseName = path.basename(file.originalname, ext)
        const outputFilename = `${baseName}.pdf`
        const expectedOutputPath = path.join(convertedDir, outputFilename)

        try {
          console.log(`Converting: ${file.originalname} to PDF...`)

          const orientation = (req.body && req.body.orientation === "landscape") ? "landscape" : "portrait"
          const fitToPage = !(req.body && req.body.fitToPage === "false")

          // ── Step 1: Pre-process Excel with Python to fix layout before LibreOffice renders ──
          // This fixes: truncated text, scientific notation, misaligned columns, print scaling
          const pythonBin = process.env.PYTHON_BIN || (process.platform === "win32" ? "python" : "python3")
          const preparedPath = file.path + ".prepared.xlsx"

          // Page setup only — the user's own formatting is left alone. The old
          // script reset every cell's alignment (wrapped text became one long
          // line, rotated headers went flat), re-sized every column, forced A4
          // and printed gridlines over charts and bordered invoices, and ignored
          // the "Fit to page" option. CSV files are loaded into a workbook here
          // too, so they get the same page setup and no longer print
          // LibreOffice's default header (the internal temp file name) + "Page 1".
          const prepScript = `
import sys, csv, datetime
try:
    # Hard memory cap: a 1 MB xlsx once took this script to 2.4 GB and the
    # kernel OOM-killed it inside the backend's cgroup, restarting the whole
    # backend. Over the cap Python raises MemoryError → PREP_SKIP instead.
    import resource
    resource.setrlimit(resource.RLIMIT_AS, (900 * 1024 * 1024, 900 * 1024 * 1024))
except Exception:
    pass
try:
    from openpyxl import Workbook, load_workbook
    from openpyxl.utils import get_column_letter

    src, dst, orientation, fit, title = sys.argv[1], sys.argv[2], sys.argv[3], sys.argv[4] == "1", sys.argv[5]

    def num(v):
        s = v.strip()
        if not s or len(s) > 15 or (s[0] == "0" and len(s) > 1 and s[1] != "."):
            return v  # keep IDs / phone numbers with leading zeros as text
        try:
            return int(s)
        except ValueError:
            try:
                return float(s)
            except ValueError:
                return v

    if src.lower().endswith(".csv"):
        raw = open(src, "rb").read()
        for enc in ("utf-8-sig", "cp1252", "latin-1"):
            try:
                text = raw.decode(enc)
                break
            except UnicodeDecodeError:
                continue
        try:
            dialect = csv.Sniffer().sniff(text[:20000], delimiters=",;\\t|")
        except csv.Error:
            dialect = csv.excel
        wb = Workbook()
        ws = wb.active
        ws.title = (title or "Sheet1")[:31]
        for row in csv.reader(text.splitlines(), dialect):
            ws.append([num(v) for v in row])
        for col in ws.columns:
            longest = max((len(str(c.value)) for c in col if c.value is not None), default=0)
            ws.column_dimensions[get_column_letter(col[0].column)].width = min(max(longest + 2, 8), 60)
    else:
        wb = load_workbook(src)

    for ws in wb.worksheets:
        ws.page_setup.orientation = orientation
        # No paper size in the file → LibreOffice picked A4 for portrait but
        # Letter for landscape. Keep a size the user set; otherwise A4.
        if not ws.page_setup.paperSize:
            ws.page_setup.paperSize = 9
        if fit:
            ws.page_setup.fitToWidth = 1   # every column on one page width
            ws.page_setup.fitToHeight = 0  # as many pages tall as needed
            ws.sheet_properties.pageSetUpPr.fitToPage = True

        # Widen (never shrink) columns whose NUMBERS would not fit and print as ###.
        # Only cells stored in the file are visited: iter_rows() built a cell
        # for EVERY position of the used range (200k rows x 220 cols = 44 M
        # objects when one stray format sat far away).
        need = {}
        has_border = False
        last_r = last_c = 0
        for c in list(getattr(ws, "_cells", {}).values()):
                v0 = c.value
                if v0 is not None and not (isinstance(v0, str) and not v0.strip()):
                    last_r = max(last_r, c.row)
                    last_c = max(last_c, c.column)
                b = c.border
                if b and any(getattr(s, "style", None) for s in (b.left, b.right, b.top, b.bottom)):
                    has_border = True
                v = c.value
                if isinstance(v, (int, float)) and not isinstance(v, bool):
                    need[c.column] = max(need.get(c.column, 0), len(f"{v:,.2f}") + 2)
                elif isinstance(v, (datetime.date, datetime.datetime)):
                    need[c.column] = max(need.get(c.column, 0), 12)
        for col, w in need.items():
            dim = ws.column_dimensions[get_column_letter(col)]
            if (dim.width or 8.43) < w:
                dim.width = min(w, 40)

        # Formatting / blank cells far past the data (whole-column borders,
        # a stray space at XFD1048576) made LibreOffice lay out thousands of
        # empty pages, past 3 minutes. No print area of the user's own →
        # print just the data. Skipped when charts/images could sit outside it.
        has_drawings = bool(getattr(ws, "_charts", None) or getattr(ws, "_images", None))
        if last_r and not ws.print_area and not has_drawings and (ws.max_row > last_r + 20 or ws.max_column > last_c + 5):
            ws.print_area = "A1:%s%d" % (get_column_letter(last_c), last_r)

        # Gridlines only for plain tables - never over bordered layouts or charts.
        if not has_border and not has_drawings:
            ws.print_options.gridLines = True

    wb.save(dst)
    print("PREP_OK")
except ImportError:
    print("PREP_SKIP")  # openpyxl not installed - skip prep, use original
except Exception as e:
    print(f"PREP_SKIP:{e}")
`
          const tempScriptPath = file.path + ".prep.py"
          fs.writeFileSync(tempScriptPath, prepScript)

          let sourceForLibreOffice = file.path
          try {
            // execFile (no shell): the sheet title comes from the user's file name.
            const { execFile } = require("child_process")
            // (multer keeps the original extension, so the script can tell CSV apart)
            const { stdout: prepOut } = await util.promisify(execFile)(pythonBin,
              [tempScriptPath, file.path, preparedPath, orientation, fitToPage ? "1" : "0", baseName.slice(0, 31)],
              { timeout: 20000, maxBuffer: 10 * 1024 * 1024 })
            if (prepOut.includes("PREP_OK") && fs.existsSync(preparedPath)) {
              sourceForLibreOffice = preparedPath
              console.log(`[prep] Excel pre-processed successfully`)
            } else {
              console.warn(`[prep] Skipped: ${prepOut.trim()}`)
            }
          } catch (prepErr) {
            console.warn(`[prep] Pre-processing failed, using original: ${prepErr.message}`)
          } finally {
            if (fs.existsSync(tempScriptPath)) fs.unlinkSync(tempScriptPath)
          }

          // ── Step 2: LibreOffice converts the prepared (or original) file ──────
          const pageOrientation = orientation === "landscape" ? 1 : 0
          const pdfFilter = [
            `PageOrientation=${pageOrientation}`,
            "IsSkipEmptyPages=true",
            "ExportFormFields=false",
          ].join(";")

          const command = `"${libreOfficePath}" --headless --convert-to "pdf:calc_pdf_Export:{${pdfFilter}}" --outdir "${convertedDir}" "${sourceForLibreOffice}"`
          console.log(`Executing LibreOffice: ${command}`)

          // 70 s: Cloudflare drops the request at 100 s (the user saw its error
          // page after a 6-minute wait), so stop in time to say why.
          await runLibreOffice(command, { timeout: 70000, maxBuffer: 100 * 1024 * 1024 })

          // Clean up prepared file
          await safeUnlink(preparedPath)

          // ── LibreOffice names output after INPUT basename — find it ───────────
          const tempBaseName = path.basename(sourceForLibreOffice).replace(/\.[^.]+$/, "")
          const loOutputPath = path.join(convertedDir, `${tempBaseName}.pdf`)

          let foundPath = null
          if (fs.existsSync(loOutputPath)) {
            foundPath = loOutputPath
          } else {
            // Safety net: newest .pdf created in last 30s
            const allPdfs = fs.readdirSync(convertedDir).filter(f => f.endsWith(".pdf"))
            const newest = allPdfs
              .map(f => ({ f, mt: fs.statSync(path.join(convertedDir, f)).mtimeMs }))
              .sort((a, b) => b.mt - a.mt)[0]
            if (newest && newest.mt > Date.now() - 30000) {
              foundPath = path.join(convertedDir, newest.f)
            }
          }

          if (!foundPath) {
            throw new Error("LibreOffice did not produce a PDF. Ensure LibreOffice is installed correctly.")
          }

          if (foundPath !== expectedOutputPath) {
            fs.renameSync(foundPath, expectedOutputPath)
          }

          const stats = fs.statSync(expectedOutputPath)
          convertedFiles.push({
            filename: outputFilename,
            originalName: file.originalname,
            fileSize: stats.size,
            originalSize: file.size,
          })
          console.log(`✓ Converted: ${file.originalname} → ${outputFilename} (${stats.size} bytes)`)

          if (fs.existsSync(file.path)) fs.unlinkSync(file.path)

        } catch (convError) {
          console.error(`✗ Error converting ${file.originalname}:`, convError.message)
          lastConvError = `${file.originalname}: ${/timed out/i.test(String(convError.message)) ? "LibreOffice timed out" : String(convError.message || "").trim().split("\n").pop()}`.slice(0, 300)
          if (fs.existsSync(file.path)) fs.unlinkSync(file.path)
          const preparedPath = file.path + ".prepared.xlsx"
          if (fs.existsSync(preparedPath)) fs.unlinkSync(preparedPath)
        }
      }

      if (convertedFiles.length === 0) {
        if (fs.existsSync(convertedDir)) {
          fs.rmSync(convertedDir, { recursive: true, force: true })
        }

        logActivity({
          type: "conversion",
          action: "excel_to_pdf_failed",
          tool: "excel-to-pdf",
          error: lastConvError ? `No files converted (${lastConvError})` : "No files converted",
          ip: req.clientIP,
          status: "error",
        })

        if (/timed out/.test(lastConvError)) {
          return res.status(422).json({
            error: "CONVERSION_TIMEOUT",
            message: "This spreadsheet is too large to convert in one go. Set a print area in Excel (or delete unused rows and columns), save it and try again.",
          })
        }
        return res.status(422).json({
          error: "CONVERSION_FAILED",
          message: "We couldn't convert this spreadsheet. It may be damaged or password-protected - open it in Excel, save a new copy and try again.",
        })
      }

      logActivity({
        type: "conversion",
        action: "excel_to_pdf_complete",
        tool: "excel-to-pdf",
        conversionType: "excel-to-pdf",
        fileCount: convertedFiles.length,
        jobId: jobId,
        ip: req.clientIP,
        status: "success",
      })

      // Copy first converted file to /uploads/ so it can be statically served
      const singleFile = convertedFiles[0]
      const destFilename = `excel-${jobId}-${singleFile.filename}`
      const destPath = path.join(__dirname, "..", "uploads", destFilename)
      fs.copyFileSync(path.join(convertedDir, singleFile.filename), destPath)

      if (req.user) {
        // Logged-in users get the PDF in "My Files" for their plan's retention
        // window — the sweep protects recorded files, so no 1 h timer for them.
        await recordUserFile({
          userId: req.user.id,
          plan: req.user.plan,
          tool: "excel-to-pdf",
          originalName: singleFile.filename,
          jobId,
          storedPath: path.join(convertedDir, singleFile.filename),
          downloadUrl: `/api/download-excel-pdf/${jobId}`,
          fileSize: singleFile.fileSize,
        }).catch(() => {})
      } else {
        // Auto-cleanup after 1 hour
        setTimeout(() => {
          try {
            if (fs.existsSync(destPath)) fs.unlinkSync(destPath)
            if (fs.existsSync(convertedDir)) fs.rmSync(convertedDir, { recursive: true, force: true })
          } catch (e) {}
        }, 60 * 60 * 1000)
      }

      res.json({
        success: true,
        message: `${convertedFiles.length} Excel file(s) converted to PDF successfully`,
        jobId: jobId,
        fileCount: convertedFiles.length,
        files: convertedFiles,
        downloadUrl: `/uploads/${destFilename}`,
        convertedName: singleFile.filename,        // clean "MyFile.pdf" not the prefixed upload name
        originalName: singleFile.originalName,
        fileSize: singleFile.fileSize,
      })
    } catch (error) {
      console.error("Excel to PDF Error:", error)

      if (req.files) {
        for (const file of req.files) {
          if (fs.existsSync(file.path)) {
            fs.unlinkSync(file.path)
          }
        }
      }

      logActivity({
        type: "conversion",
        action: "excel_to_pdf_failed",
        tool: "excel-to-pdf",
        error: error.message,
        ip: req.clientIP,
        status: "error",
      })

      res.status(500).json({
        error: "Failed to convert Excel to PDF",
        details: error.message,
      })
    }
  })

  // Download endpoint for Excel to PDF
  app.get("/api/download-excel-pdf/:jobId", async (req, res) => {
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

        return res.download(filePath, files[0], (err) => {
          if (err) {
            console.error("Download error:", err)
          }

          setTimeout(() => {
            try {
              if (fs.existsSync(convertedDir)) {
                // kept so the user can download again — sweepOldFiles() deletes it after 1h
              }
            } catch (cleanupErr) {
              console.log("Cleanup error:", cleanupErr)
            }
          }, 5000)
        })
      }

      // Multiple files - create ZIP
      const zipFilename = `converted-excel-pdfs-${jobId}.zip`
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
      console.error("Download Excel PDF Error:", error)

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
