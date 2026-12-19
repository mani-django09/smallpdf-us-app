const fs = require('fs')
const path = require('path')
const archiver = require('archiver')
const { genJobId, safeUnlink } = require('./files')

async function zipOutputs(outputs, zipName) {
  const storedZip = `${genJobId()}-${zipName}`
  const zipPath = path.join("./uploads", storedZip)
  await new Promise((resolve, reject) => {
    const out = fs.createWriteStream(zipPath)
    const archive = archiver("zip", { zlib: { level: 6 } })
    out.on("error", reject)
    out.on("close", resolve)
    archive.on("error", reject)
    archive.pipe(out)
    const used = new Set()
    for (const o of outputs) {
      let name = o.name, n = 2
      while (used.has(name.toLowerCase())) name = o.name.replace(/\.[^.]+$/, `-${n++}$&`)
      used.add(name.toLowerCase())
      archive.file(o.path, { name })
    }
    archive.finalize()
  })
  for (const o of outputs) await safeUnlink(o.path)
  return { storedZip, zipPath }
}

module.exports = zipOutputs
