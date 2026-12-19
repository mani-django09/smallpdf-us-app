const fs = require('fs')

const crypto = require('node:crypto')
// Unguessable job IDs — prevents enumeration/IDOR of other users' converted files.
// Format: <timestamp>-<random hex>. Download endpoints look up by this exact string,
// so generation can change freely without touching any lookup code.
function genJobId() {
  return Date.now().toString() + "-" + crypto.randomBytes(9).toString("hex")
}
// EBUSY/EPERM-safe file delete. On Windows the file is often still locked by
// LibreOffice/AV for a moment after conversion, so retry with backoff instead
// of throwing (the old fs.unlinkSync threw EBUSY and failed the request).
async function safeUnlink(filePath) {
  if (!filePath) return
  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      if (fs.existsSync(filePath)) fs.unlinkSync(filePath)
      return
    } catch (err) {
      if ((err.code === "EBUSY" || err.code === "EPERM") && attempt < 4) {
        await new Promise((r) => setTimeout(r, 200 * (attempt + 1)))
        continue
      }
      console.warn(`safeUnlink: could not delete ${filePath}: ${err.message}`)
      return
    }
  }
}

// Helper function for file size formatting
function formatFileSize(bytes) {
  if (bytes >= 1024 * 1024) {
    return (bytes / (1024 * 1024)).toFixed(2) + " MB"
  }
  return (bytes / 1024).toFixed(1) + " KB"
}

module.exports = {
  genJobId, safeUnlink, formatFileSize,
}
