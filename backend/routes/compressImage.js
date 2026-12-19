const path = require('path')
const fs = require('fs')
const sharp = require('sharp')
const archiver = require('archiver')
const { genJobId } = require('../services/files')
const { BIG_IMAGE_PIXEL_CAP, BIG_IMAGE_MAX_PIXELS, describeBadImage } = require('../services/images')

module.exports = function registerCompressImage({
  conversionPost, upload, fileSizeLimiter, batchLimiter, dailyConversionLimiter,
  fileValidation, optionalAuth, logActivity, app,
}) {
  // Compress Image endpoint
  conversionPost("/api/compress-image", upload.array("files", 500), fileSizeLimiter("compress-image"), batchLimiter("compress-image"), dailyConversionLimiter(), fileValidation, optionalAuth, async (req, res) => {
    req.reportProgress?.('processing')
    try {
      console.log("Compress Image - " + req.files.length + " file(s) received")

      if (!req.files || req.files.length === 0) {
        return res.status(400).json({ error: "No files uploaded" })
      }

      logActivity({
        type: "upload",
        action: "images_uploaded",
        tool: "compress-image",
        fileCount: req.files.length,
        ip: req.clientIP,
        userAgent: req.headers["user-agent"],
        status: "processing",
      })

      const jobId = genJobId()
      const compressedDir = path.join(__dirname, "..", "compressed", jobId)

      if (!fs.existsSync(compressedDir)) {
        fs.mkdirSync(compressedDir, { recursive: true })
      }

      const compressionLevel = req.body.quality || "balanced"
      // Target-size mode: user picked an exact KB target instead of a quality
      // preset (e.g. "under 100KB for a web form upload"). 0/absent disables it
      // and falls back to the preset-based path below.
      const targetSizeKB = parseInt(req.body.targetSizeKB, 10)
      const useTargetSize = Number.isFinite(targetSizeKB) && targetSizeKB > 0

      // ENHANCED COMPRESSION SETTINGS - Up to 90% reduction
      // KEY STRATEGY: PNG is lossless — compressing PNG as PNG gives minimal reduction.
      // Instead, convert PNG/WebP to WebP (lossy) which gives 50-90% smaller files.
      // For JPEG inputs, pick whichever output (WebP or JPEG) is smallest.
      const qualitySettings = {
        maximum: {
          jpeg: { quality: 82, progressive: true, mozjpeg: true, chromaSubsampling: "4:2:0" },
          webp: { quality: 80, effort: 5, smartSubsample: true },
          maxDimension: 4096,
          description: "Maximum Quality",
          expectedReduction: "20-50%",
        },
        balanced: {
          jpeg: { quality: 62, progressive: true, mozjpeg: true, chromaSubsampling: "4:2:0" },
          webp: { quality: 58, effort: 5, smartSubsample: true },
          maxDimension: 3000,
          description: "Balanced",
          expectedReduction: "50-80%",
        },
        light: {
          jpeg: { quality: 78, progressive: true, mozjpeg: true, chromaSubsampling: "4:4:4" },
          webp: { quality: 76, effort: 3 },
          maxDimension: 4096,
          description: "Light",
          expectedReduction: "20-40%",
        },
      }

      const compressionSettings = qualitySettings[compressionLevel] || qualitySettings.balanced

      // Binary-search compression to land just under a target file size. Tries
      // both WebP and JPEG (for JPEG-without-alpha inputs) at each candidate
      // quality, same trade-off logic as the preset path, so the output format
      // choice stays consistent. Falls back to progressively smaller dimensions
      // if even quality=1 still exceeds the target (tiny target vs. large photo).
      // Output keeps the INPUT format (JPEG→JPEG, PNG→PNG, WebP→WebP). We used
      // to switch to WebP whenever it was smaller — but the "compress to 50 KB /
      // 20 KB" pages exist for govt/job form uploads that only accept JPG/PNG.
      // fast: used for the many trial encodes of the target-size search. PNG
      // palette effort 8 + zlib level 9 cost ~1 s per try on a 2000 px card
      // scan, and the search did up to 16 tries (40-70 s for real uploads).
      // The final file is encoded once at full effort (never bigger).
      function encodeSameFormat(pipeline, fmt, q, fast = false) {
        if (fmt === "png") {
          // Palette quantisation (like TinyPNG): 60-80% smaller, stays a PNG.
          const colours = Math.max(8, Math.min(256, Math.round(256 * q / 90)))
          return pipeline.png({ palette: true, quality: Math.max(10, q), colours, effort: fast ? 2 : 8, compressionLevel: fast ? 6 : 9 }).toBuffer()
        }
        if (fmt === "webp") return pipeline.webp({ quality: q, effort: 5, smartSubsample: true }).toBuffer()
        return pipeline.jpeg({ quality: q, progressive: true, mozjpeg: true, chromaSubsampling: q >= 75 ? "4:4:4" : "4:2:0" }).toBuffer()
      }

      async function compressToTargetSize(image, metadata, targetBytes, { fmt, ext }) {
        const fullDim = Math.min(Math.max(metadata.width, metadata.height), compressionSettings.maxDimension || 4096)

        // Decode (+ EXIF-rotate + cap to fullDim) ONCE into raw pixels. The search
        // below runs up to ~16 encodes; each one used to re-read and re-decode the
        // original file from disk, which was most of compress-image's time.
        const { data: rawPixels, info: rawInfo } = await image.clone()
          .resize(fullDim, fullDim, { fit: "inside", withoutEnlargement: true })
          .raw()
          .toBuffer({ resolveWithObject: true })
        const rawOpts = { raw: { width: rawInfo.width, height: rawInfo.height, channels: rawInfo.channels } }

        const pipelineAt = (dim) => {
          let pipeline = sharp(rawPixels, rawOpts)
          if (dim && (rawInfo.width > dim || rawInfo.height > dim)) {
            pipeline = pipeline.resize(dim, dim, { fit: "inside", withoutEnlargement: true })
          }
          return pipeline
        }
        const Q_ANCHOR = 72, QMAX = 92, DIM_MIN = 160

        const tryQuality = async (q, dim) => {
          const buf = await encodeSameFormat(pipelineAt(dim), fmt, q, true)
          return { buf, est: buf.length, ext, q, dim }
        }
        // PNG: a palette PNG's size hardly moves between quality 73 and 92
        // (205 vs 256 colours, measured within 1%), so the "raise quality"
        // pass was ~6 wasted encodes. The fast encode (effort 2, zlib 6) is
        // also the final file: effort 8 + zlib 9 took 4-5x longer for at
        // most ~3% smaller output.
        const finish = async (c) => c
        const raiseQuality = (dim, fallback) =>
          fmt === "png" ? fallback : searchQuality(dim, Q_ANCHOR + 1, QMAX).then((b) => b || fallback)

        // Highest quality in [lo, hi] that fits at this size (binary search).
        const searchQuality = async (dim, lo, hi) => {
          let best = null
          for (let i = 0; i < 6 && lo <= hi; i++) {
            const mid = Math.round((lo + hi) / 2)
            const candidate = await tryQuality(mid, dim)
            if (candidate.est <= targetBytes) {
              if (!best || candidate.est > best.est) best = candidate
              lo = mid + 1
            } else {
              hi = mid - 1
            }
          }
          return best
        }

        // Keep the picture CLEAN and make it smaller in pixels instead. The old
        // search pushed JPEG quality down to ~1-5 at full resolution, so a phone
        // photo "compressed to 50 KB" came out as a blocky 2250×3000 mess —
        // forms want a sharp, smaller photo, not a huge blurry one.

        // 1. Fits at full size with good quality? Then just raise quality.
        const atFull = await tryQuality(Q_ANCHOR, fullDim)
        if (atFull.est <= targetBytes) {
          return finish(await raiseQuality(fullDim, atFull))
        }

        // 2. Largest pixel size that fits at good quality, then the best
        //    quality at that size — uses the target fully instead of
        //    undershooting it. File size grows ~ with pixel count (dim^2), so
        //    each guess is interpolated on log(size) vs log(dim) between the
        //    known fit / no-fit sizes instead of halving [160, fullDim] 9 times.
        let lo = DIM_MIN, hi = fullDim, loSize = 0, hiSize = atFull.est, fitDim = 0, fit = null
        for (let i = 0; i < 7 && hi - lo > Math.max(4, hi * 0.02); i++) {
          const aim = targetBytes * 0.97
          let g = loSize > 0 && hiSize > loSize
            ? Math.exp(Math.log(lo) + (Math.log(hi) - Math.log(lo)) * Math.log(aim / loSize) / Math.log(hiSize / loSize))
            : hi * Math.sqrt(aim / hiSize)
          g = Math.round(Math.min(hi - Math.max(2, (hi - lo) * 0.1), Math.max(lo + Math.max(2, (hi - lo) * 0.1), g)))
          const c = await tryQuality(Q_ANCHOR, g)
          if (c.est <= targetBytes) {
            fitDim = g; fit = c; lo = g; loSize = c.est
            if (c.est >= targetBytes * (fmt === "png" ? 0.95 : 0.92)) break // close enough (JPEG/WebP: quality search fills the rest)
          } else { hi = g; hiSize = c.est }
        }
        if (fit) return finish(await raiseQuality(fitDim, fit))

        // 3. Tiny targets (e.g. 10 KB): accept lower quality at a small size.
        let dim = DIM_MIN
        let best = await searchQuality(dim, 10, Q_ANCHOR - 1)
        while (!best && dim > 48) {
          dim = Math.round(dim * 0.75)
          best = await searchQuality(dim, 10, Q_ANCHOR - 1)
        }
        return finish(best || await tryQuality(10, dim))
      }

      const compressedFiles = []
      const tooBigFiles = []
      const badInputs = []  // why a file could never be compressed: the upload itself, not our bug
      let totalOriginalSize = 0
      let totalCompressedSize = 0

      for (const [i, file] of req.files.entries()) {
        req.reportProgress?.('file', i + 1, req.files.length)
        totalOriginalSize += file.size

        const baseName = path.basename(file.originalname, path.extname(file.originalname))

        try {
          // .rotate() with no angle = apply the EXIF orientation. sharp strips
          // EXIF on output, so without it every phone photo shot in portrait
          // came back sideways.
          let image = sharp(file.path, { failOn: "none", limitInputPixels: BIG_IMAGE_PIXEL_CAP }).rotate()
          let metadata = await image.metadata()
          // Huge canvases (e.g. a 20000×20000 logo PNG — only a few MB on disk) blew sharp's
          // default 268 MP input limit and the user just got a 500. Shrink them first with a
          // streaming (sequential) read, which keeps memory low, then compress as usual.
          if ((metadata.width || 0) * (metadata.height || 0) > BIG_IMAGE_MAX_PIXELS) {
            const scale = Math.sqrt(BIG_IMAGE_MAX_PIXELS / (metadata.width * metadata.height))
            const shrunk = file.path + "-shrunk"
            await sharp(file.path, { failOn: "none", limitInputPixels: BIG_IMAGE_PIXEL_CAP, sequentialRead: true })
              .rotate()
              .resize(Math.max(1, Math.floor(metadata.width * scale)), Math.max(1, Math.floor(metadata.height * scale)), { fit: "inside" })
              .toFormat(metadata.format === "jpeg" ? "jpeg" : "png", metadata.format === "jpeg" ? { quality: 95 } : { compressionLevel: 1 })
              .toFile(shrunk)
            fs.renameSync(shrunk, file.path)
            image = sharp(file.path, { failOn: "none" })
            metadata = await image.metadata()
          }
          const fmt = ["jpeg", "png", "webp"].includes(metadata.format) ? metadata.format : (metadata.hasAlpha ? "png" : "jpeg")
          const sameExt = { jpeg: ".jpg", png: ".png", webp: ".webp" }[fmt]
          const origExt = path.extname(file.originalname).toLowerCase() || sameExt
          const keepExt = fmt === "jpeg" && /^\.jpe?g$/.test(origExt) ? origExt : sameExt

          let outputBuf, outputExt

          if (useTargetSize) {
            const targetBytes = targetSizeKB * 1024
            if (file.size <= targetBytes) {
              // Already under the target — don't degrade it.
              outputBuf = fs.readFileSync(file.path); outputExt = origExt
            } else {
              const result = await compressToTargetSize(image, metadata, targetBytes, { fmt, ext: keepExt })
              outputBuf = result.buf
              outputExt = result.ext
            }
          } else {
            // Resize very large images — this alone cuts 60-80% for high-res photos
            let pipeline = image
            const maxDimension = compressionSettings.maxDimension || 4096
            if (metadata.width > maxDimension || metadata.height > maxDimension) {
              pipeline = pipeline.resize(maxDimension, maxDimension, { fit: "inside", withoutEnlargement: true })
            }
            const q = fmt === "webp" ? compressionSettings.webp.quality : compressionSettings.jpeg.quality
            outputBuf = await encodeSameFormat(pipeline.clone(), fmt, q)
            outputExt = keepExt
            if (fmt === "png") {
              // Flat UI screenshots often shrink MORE with lossless max-compression
              // than with a palette — and lose nothing. Keep whichever is smaller.
              const lossless = await pipeline.clone().png({ compressionLevel: 9, adaptiveFiltering: true }).toBuffer()
              if (lossless.length < outputBuf.length) outputBuf = lossless
            }

            // Never hand back a bigger file (already-optimised inputs).
            if (outputBuf.length >= file.size) {
              outputBuf = fs.readFileSync(file.path); outputExt = origExt
            }
          }

          const outputFilename = `${Date.now()}-compressed-${baseName}${outputExt}`
          const outputPath = path.join(compressedDir, outputFilename)
          fs.writeFileSync(outputPath, outputBuf)

          const stats = fs.statSync(outputPath)
          totalCompressedSize += stats.size

          const savedBytes = file.size - stats.size
          const savedPct = Math.round((savedBytes / file.size) * 100)

          compressedFiles.push({
            filename: outputFilename,
            originalName: file.originalname,
            originalSize: file.size,
            compressedSize: stats.size,
            savedPercentage: savedPct,
          })

          console.log(`Compressed: ${file.originalname} -> ${outputFilename} (saved ${savedPct}%)`)

          try {
            if (fs.existsSync(file.path)) {
              fs.unlinkSync(file.path)
            }
          } catch (unlinkErr) {
            console.log(`Warning: Could not delete ${file.path}, will retry later`)
            setTimeout(() => {
              try {
                if (fs.existsSync(file.path)) {
                  fs.unlinkSync(file.path)
                }
              } catch (e) {
                console.log(`Still locked: ${file.path}`)
              }
            }, 5000)
          }
        } catch (compError) {
          console.error(`Error compressing ${file.originalname}:`, compError)
          if (/pixel limit/i.test(compError.message || "")) tooBigFiles.push(file.originalname)
          // Empty uploads (iCloud placeholders) and non-images renamed to .jpg/.png (e.g. a ZIP)
          // are the user's file, so they get a clear 422 and don't count in "Errors Today".
          const badInput = describeBadImage(file, compError)
          if (badInput) badInputs.push(badInput)
          // Record WHY (the 500s only ever said "No files compressed").
          logActivity({ type: "conversion", action: "compress_image_file_failed", tool: "compress-image",
            filename: file.originalname, fileSize: file.size, error: badInput ? badInput.message : compError.message,
            ip: req.clientIP, status: badInput || /pixel limit/i.test(compError.message || "") ? "warning" : "error" })

          try {
            if (fs.existsSync(file.path)) {
              fs.unlinkSync(file.path)
            }
          } catch (cleanupErr) {
            console.log(`Warning: Could not delete ${file.path} after error`)
          }
        }
      }

      if (compressedFiles.length === 0) {
        const inputProblem = badInputs.length + tooBigFiles.length === req.files.length
        logActivity({
          type: "conversion",
          action: "compress_image_failed",
          tool: "compress-image",
          error: "No files compressed",
          ip: req.clientIP,
          status: inputProblem ? "warning" : "error",
        })

        if (inputProblem && badInputs.length) {
          return res.status(422).json({ error: badInputs[0].message, code: badInputs[0].code })
        }
        if (tooBigFiles.length === req.files.length) {
          return res.status(422).json({ error: "This image is too large to process (over 1,000 megapixels). Please resize it to a smaller width/height and try again.", code: "IMAGE_TOO_LARGE" })
        }
        return res.status(500).json({ error: "No files were compressed successfully" })
      }

      const savedPercentage = Math.round(((totalOriginalSize - totalCompressedSize) / totalOriginalSize) * 100)

      logActivity({
        type: "conversion",
        action: "compress_image_complete",
        tool: "compress-image",
        conversionType: "compress-image",
        fileCount: compressedFiles.length,
        savedPercentage: savedPercentage,
        ip: req.clientIP,
        status: "success",
      })

      res.json({
        success: true,
        message: `${compressedFiles.length} image(s) compressed successfully`,
        jobId: jobId,
        fileCount: compressedFiles.length,
        totalOriginalSize: totalOriginalSize,
        totalCompressedSize: totalCompressedSize,
        compressedSize: totalCompressedSize,
        savedPercentage: savedPercentage,
        targetSizeKB: useTargetSize ? targetSizeKB : null,
        files: compressedFiles,
      })
    } catch (error) {
      console.error("Compress Image Error:", error)

      if (req.files) {
        for (const file of req.files) {
          try {
            if (fs.existsSync(file.path)) {
              fs.unlinkSync(file.path)
            }
          } catch (cleanupErr) {
            console.log(`Warning: Could not delete ${file.path}`)
          }
        }
      }

      logActivity({
        type: "conversion",
        action: "compress_image_failed",
        tool: "compress-image",
        error: error.message,
        ip: req.clientIP,
        status: "error",
      })

      res.status(500).json({
        error: "Failed to compress images",
        details: error.message,
      })
    }
  })

  app.get("/api/download-compressed/:jobId", async (req, res) => {
    try {
      const { jobId } = req.params
      const compressedDir = path.join(__dirname, "..", "compressed", jobId)

      if (!fs.existsSync(compressedDir)) {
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

      // ".meta.json" (compress-pdf's size summary) is not a download.
      const files = fs.readdirSync(compressedDir).filter((f) => !f.startsWith("."))

      if (files.length === 0) {
        return res.status(404).json({ error: "No compressed files available" })
      }

      if (files.length === 1) {
        const filePath = path.join(compressedDir, files[0])
        const originalName = files[0].replace(/^\d+-compressed-/, "")

        logActivity({
          type: "download",
          action: "file_downloaded",
          jobId: jobId,
          filename: originalName,
          ip: req.clientIP,
          status: "success",
        })

        res.download(filePath, originalName, (err) => {
          if (err) {
            console.error("Download error:", err)
            if (!res.headersSent) {
              res.status(500).json({ error: "Download failed" })
            }
          }

          setTimeout(() => {
            try {
              if (fs.existsSync(compressedDir)) {
                // kept so the user can download again — sweepOldFiles() deletes it after 1h
              }
            } catch (cleanupErr) {
              console.log("Cleanup error:", cleanupErr)
            }
          }, 5000)
        })
        return
      }

      const zipFilename = `compressed-images-${jobId}.zip`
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
          const filePath = path.join(compressedDir, file)
          const originalName = file.replace(/^\d+-compressed-/, "")
          archive.file(filePath, { name: originalName })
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
            if (fs.existsSync(compressedDir)) {
              // kept so the user can download again — sweepOldFiles() deletes it after 1h
            }
          } catch (cleanupErr) {
            console.log("Cleanup error:", cleanupErr)
          }
        }, 5000)
      })
    } catch (error) {
      console.error("Download Compressed Error:", error)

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
