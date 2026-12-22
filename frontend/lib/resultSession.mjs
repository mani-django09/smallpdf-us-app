const keys = {
  "compress-image": "compressResult",
  "edit-pdf": "editResult",
  "excel-to-pdf": "excelToPdfResult",
  "heic-to-jpg": "heicConvertResult",
  "heic-to-png": "heicPngConvertResult",
  "jpg-to-pdf": "jpgConvertResult",
  "merge-pdf": "mergeResult",
  "ocr-pdf": "ocrPdfResult",
  "pdf-to-excel": "pdfToExcelConvertResult",
  "pdf-to-jpg": "jpgConversionResult",
  "pdf-to-png": "pdfToPngDownload",
  "pdf-to-ppt": "pdfToPptConvertResult",
  "pdf-to-word": "pdfWordConvertResult",
  "png-to-pdf": "pngToPdfResult",
  "png-to-webp": "pngConvertResult",
  "ppt-to-pdf": "pptConvertResult",
  "protect-pdf": "protectResult",
  "redact-pdf": "redactResult",
  "split-pdf": "splitPdfResult",
  "unlock-pdf": "unlockPdfResult",
  "webp-to-png": "webpConvertResult",
  "word-to-pdf": "conversionResult",
  "rotate-pdf": "rotateResult",
  "pdf-to-text": "pdfTextResult",
  "add-page-numbers": "pageNumbersResult"
}

// Bind tab-only downloads (no jobId/file in the URL) to their own history
// entry. A later conversion replaces the stored result, not this identifier.
export function bindResult(path) {
  const key = keys[path.split('/')[1]]
  if (!key || path.includes('?')) return path
  try {
    const result = JSON.parse(sessionStorage.getItem(key))
    if (!result) return path
    const ref = Array.from(crypto.getRandomValues(new Uint32Array(3))).join('-')
    sessionStorage.setItem(key, JSON.stringify({ ...result, resultRef: ref }))
    return path + '?resultRef=' + ref
  } catch { return path }
}

// Compress PDF restores shared jobs from its metadata endpoint. Local-only
// tools own their blob lifecycle and do not use these session keys.
export function validResult(tool, query) {
  const key = keys[tool]
  if (!key) return true
  try {
    const raw = sessionStorage.getItem(key)
    if (!raw) {
      // Some download routes support direct links without a tab session.
      if (['pdf-to-jpg', 'pdf-to-png'].includes(tool)) return false
      return Boolean((typeof query.jobId === 'string' && query.jobId) ||
        (typeof query.file === 'string' && query.file))
    }
    const result = JSON.parse(raw)
    if (!result || typeof result !== 'object' || Array.isArray(result)) return false
    if (query.resultRef !== result.resultRef) return false
    if (query.jobId != null && query.jobId !== result.jobId) return false
    if (query.file != null && query.file !== result.downloadUrl) return false
    if (tool === 'pdf-to-jpg') return typeof result.downloadUrl === 'string' && !!result.downloadUrl
    if (tool === 'ocr-pdf') return !!result.pdfUrl
    if (tool === 'pdf-to-png') return !!result.jobId && Array.isArray(result.selectedPages)
    return Boolean((typeof result.jobId === 'string' && result.jobId) ||
      (typeof result.downloadUrl === 'string' && result.downloadUrl))
  } catch {
    return false
  }
}
