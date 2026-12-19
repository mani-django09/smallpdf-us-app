const fs = require('fs')
const path = require('path')
const { execPromise } = require('./processRunner')

// Find LibreOffice executable
function getLibreOfficePath() {
  const possiblePaths = [
    "C:\\Program Files\\LibreOffice\\program\\soffice.exe",
    "C:\\Program Files (x86)\\LibreOffice\\program\\soffice.exe",
    "/usr/bin/soffice",
    "/usr/bin/libreoffice",
    "/Applications/LibreOffice.app/Contents/MacOS/soffice",
  ]

  for (const p of possiblePaths) {
    if (fs.existsSync(p)) {
      return p
    }
  }

  return "soffice"
}

// Run a LibreOffice command with an isolated, per-call user profile so that
// concurrent conversions don't fight over the same profile lock (a major
// cause of "soffice exited with code 1" under load). Retries once on failure.
// `command` must be the full command string starting with the soffice path.
async function runLibreOffice(command, options = {}) {
  const os = require("os")
  const profileDir = path.join(
    os.tmpdir(),
    `lo-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2)}`,
  )
  // Build a valid file:// URI on both Windows (C:/...) and Linux (/tmp/...)
  const profilePath = profileDir.replace(/\\/g, "/")
  const profileUri = `file://${profilePath.startsWith("/") ? "" : "/"}${profilePath}`
  const profileArg = `-env:UserInstallation=${profileUri}`
  // Inject the isolated profile right after the soffice executable (first token,
  // which may be a quoted path on Windows).
  const injected = command.replace(/^("[^"]+"|\S+)/, `$1 ${profileArg}`)
  const execOpts = { timeout: 120000, maxBuffer: 100 * 1024 * 1024, ...options }
  try {
    try {
      return await execPromise(injected, execOpts)
    } catch (err) {
      // One retry — LibreOffice intermittently fails under concurrency / profile locks.
      // Not after a timeout: that just doubled the wait (excel-to-pdf: 2 × 180 s).
      if (err && (err.killed || /timed out/i.test(String(err.message)))) throw err
      await new Promise((r) => setTimeout(r, 1000))
      return await execPromise(injected, execOpts)
    }
  } finally {
    try {
      fs.rmSync(profileDir, { recursive: true, force: true })
    } catch {}
  }
}

module.exports = {
  getLibreOfficePath, runLibreOffice,
}
