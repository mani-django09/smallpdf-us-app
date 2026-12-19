// Copy source only. Never run integration tests against the development DB or uploads.
const fs = require('node:fs')
const path = require('node:path')

module.exports = function copyBackend(root, dir) {
  for (const folder of ['.', 'middleware', 'api', 'admin', 'payments', 'auth', 'routes', 'services']) {
    fs.mkdirSync(path.join(dir, folder), { recursive: true })
    for (const file of fs.readdirSync(path.join(root, folder))) {
      if (/\.(js|py)$/.test(file)) fs.copyFileSync(path.join(root, folder, file), path.join(dir, folder, file))
    }
  }
}
