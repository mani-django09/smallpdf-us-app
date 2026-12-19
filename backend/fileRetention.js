const fs = require('node:fs/promises')
const path = require('node:path')

module.exports = function fileRetention({ dbAll, dbRun, unlink = fs.unlink }) {
  // Both manual deletion and expiry use this path. Keep the row on I/O
  // failures so a retry still has the path, even after a server restart.
  async function removeRecordedFile(row) {
    try {
      await unlink(row.stored_path)
    } catch (err) {
      if (err.code !== 'ENOENT') throw err
    }
    await dbRun('DELETE FROM user_files WHERE id = ?', [row.id])
    // Only remove empty job directories, never a top-level storage folder.
    const dir = path.dirname(path.resolve(row.stored_path))
    if (path.dirname(path.dirname(dir)) === __dirname) {
      await fs.rmdir(dir).catch(() => {})
    }
  }

  let running = false
  async function sweepExpiredFiles() {
    if (running) return
    running = true
    try {
      const rows = await dbAll('SELECT id, stored_path FROM user_files WHERE expires_at <= ?', [Date.now()])
      for (const row of rows) {
        try {
          await removeRecordedFile(row)
        } catch (err) {
          console.error('[myFiles] Will retry expired file', row.id, err.code || 'unknown')
        }
      }
    } catch (err) {
      console.error('[myFiles] sweep error:', err.code || 'unknown')
    } finally {
      running = false
    }
  }

  return { removeRecordedFile, sweepExpiredFiles }
}
