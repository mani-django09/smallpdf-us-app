// Phone → PC photo handoff ("Upload from phone" QR).
//
// Flow:
//   1. PC   POST /api/handoff                 → { token, secret, expiresAt }
//      The PC shows a QR for https://smallpdf.us/<locale>/p/<token>/
//   2. Phone GET  /api/handoff/:token          → { ok, expiresAt, maxFiles, maxBytes }
//      Phone POST /api/handoff/:token/upload   (multipart "files") → { received }
//   3. PC   GET  /api/handoff/:token/status?secret=…&since=N   (long-poll, ≤25 s)
//      PC   GET  /api/handoff/:token/file/:id?secret=…        → the file bytes
//      PC   DELETE /api/handoff/:token?secret=…               → wipe now
//
// Two capabilities: the token (in the QR) only lets you ADD files; the secret
// (never leaves the PC tab) is needed to see or download them. Sessions live
// 15 min, are held in memory (single backend process) and their files sit in
// temp/handoff-<token>/ — deleted on expiry, on DELETE, and by the global temp
// sweep as a backstop.

const express = require('express')
const crypto = require('crypto')
const fs = require('fs')
const path = require('path')
const multer = require('multer')

const TTL_MS = 15 * 60 * 1000
const MAX_FILES = 10
const MAX_BYTES = 25 * 1024 * 1024
const MAX_SESSIONS = 2000
const LONG_POLL_MS = 25 * 1000
const TEMP_DIR = path.join(__dirname, 'temp')

const sessions = new Map() // token -> { secret, expiresAt, files: [], waiters: Set }

const B62 = '0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ'
function randomToken(len) {
  // rejection sampling keeps the distribution uniform
  let out = ''
  while (out.length < len) {
    for (const b of crypto.randomBytes(len * 2)) {
      if (b < 248 && out.length < len) out += B62[b % 62]
    }
  }
  return out
}
const TOKEN_RE = /^[0-9a-zA-Z]{12}$/

function sessionDir(token) { return path.join(TEMP_DIR, `handoff-${token}`) }

function destroy(token) {
  const s = sessions.get(token)
  sessions.delete(token)
  if (s) for (const w of s.waiters) w()
  fs.rm(sessionDir(token), { recursive: true, force: true }, () => {})
}

function sweep() {
  const now = Date.now()
  for (const [token, s] of sessions) if (s.expiresAt <= now) destroy(token)
}
setInterval(sweep, 60 * 1000).unref()

// What the bytes really are (the browser's Content-Type is not trusted).
function sniff(file) {
  let fd
  const buf = Buffer.alloc(16)
  try { fd = fs.openSync(file, 'r'); fs.readSync(fd, buf, 0, 16, 0) } catch { return null } finally { if (fd !== undefined) fs.closeSync(fd) }
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return { type: 'image/jpeg', ext: 'jpg' }
  if (buf.slice(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return { type: 'image/png', ext: 'png' }
  if (buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') return { type: 'image/webp', ext: 'webp' }
  if (buf.toString('ascii', 0, 5) === '%PDF-') return { type: 'application/pdf', ext: 'pdf' }
  if (buf.toString('ascii', 4, 8) === 'ftyp') {
    const brand = buf.toString('ascii', 8, 12)
    if (['heic', 'heix', 'hevc', 'heim', 'heis', 'mif1', 'msf1'].includes(brand)) return { type: 'image/heic', ext: 'heic' }
  }
  return null
}

function cleanName(name, ext) {
  let base = String(name || '').replace(/\.[^.]*$/, '')
  // multer hands latin1-decoded names; recover UTF-8 names from phones
  try { base = Buffer.from(base, 'latin1').toString('utf8') } catch {}
  base = base.replace(/[\u0000-\u001f\u007f/\\:*?"<>|]+/g, '').trim().slice(0, 80)
  return `${base || 'photo'}.${ext}`
}

function getLive(req, res) {
  const { token } = req.params
  const s = TOKEN_RE.test(token) ? sessions.get(token) : null
  if (!s || s.expiresAt <= Date.now()) {
    if (s) destroy(token)
    res.status(404).json({ error: 'expired' })
    return null
  }
  return s
}

function checkSecret(req, s) {
  const given = Buffer.from(String(req.query.secret || req.get('X-Handoff-Secret') || ''))
  const want = Buffer.from(s.secret)
  return given.length === want.length && crypto.timingSafeEqual(given, want)
}

function createHandoffRouter({ rateLimit, SQLiteRateStore, keyGenerator }) {
  const router = express.Router()

  const createLimiter = rateLimit({
    windowMs: 15 * 60 * 1000, max: 20, standardHeaders: true, legacyHeaders: false,
    keyGenerator, store: new SQLiteRateStore('handoff-create'),
    message: { error: 'Too many requests. Please try again later.' },
  })
  const uploadLimiter = rateLimit({
    windowMs: 15 * 60 * 1000, max: 40, standardHeaders: true, legacyHeaders: false,
    keyGenerator, store: new SQLiteRateStore('handoff-upload'),
    message: { error: 'Too many uploads. Please try again later.' },
  })
  // status long-polls + file fetches + phone page checks
  const readLimiter = rateLimit({
    windowMs: 15 * 60 * 1000, max: 300, standardHeaders: true, legacyHeaders: false,
    keyGenerator, store: new SQLiteRateStore('handoff-read'),
    message: { error: 'Too many requests. Please slow down.' },
  })

  const upload = multer({
    storage: multer.diskStorage({
      destination: (req, file, cb) => {
        const dir = sessionDir(req.params.token)
        fs.mkdir(dir, { recursive: true }, (err) => cb(err, dir))
      },
      filename: (req, file, cb) => cb(null, `${Date.now()}-${crypto.randomBytes(6).toString('hex')}.bin`),
    }),
    limits: { fileSize: MAX_BYTES, files: MAX_FILES, fields: 5, parts: MAX_FILES + 5 },
  })

  router.post('/', createLimiter, (req, res) => {
    sweep()
    if (sessions.size >= MAX_SESSIONS) return res.status(503).json({ error: 'busy' })
    let token
    do { token = randomToken(12) } while (sessions.has(token))
    const s = { secret: randomToken(32), expiresAt: Date.now() + TTL_MS, files: [], waiters: new Set() }
    sessions.set(token, s)
    res.json({ token, secret: s.secret, expiresAt: s.expiresAt, maxFiles: MAX_FILES, maxBytes: MAX_BYTES })
  })

  // Phone page: is this code still valid?
  router.get('/:token', readLimiter, (req, res) => {
    const s = getLive(req, res); if (!s) return
    res.json({ ok: true, expiresAt: s.expiresAt, received: s.files.length, maxFiles: MAX_FILES, maxBytes: MAX_BYTES })
  })

  router.post('/:token/upload', uploadLimiter, (req, res) => {
    const s = getLive(req, res); if (!s) return
    if (s.files.length >= MAX_FILES) return res.status(400).json({ error: 'tooMany' })
    upload.array('files', MAX_FILES)(req, res, (err) => {
      const incoming = req.files || []
      const discard = () => incoming.forEach((f) => fs.rm(f.path, { force: true }, () => {}))
      if (err) {
        discard()
        const code = err.code === 'LIMIT_FILE_SIZE' ? 'tooBig' : err.code === 'LIMIT_FILE_COUNT' ? 'tooMany' : 'failed'
        return res.status(code === 'failed' ? 400 : 413).json({ error: code })
      }
      // session may have expired / been cancelled while the upload ran
      if (sessions.get(req.params.token) !== s) { discard(); return res.status(404).json({ error: 'expired' }) }
      if (!incoming.length) return res.status(400).json({ error: 'noFiles' })
      if (s.files.length + incoming.length > MAX_FILES) { discard(); return res.status(400).json({ error: 'tooMany' }) }

      const accepted = []
      for (const f of incoming) {
        const kind = sniff(f.path)
        if (!kind) { fs.rm(f.path, { force: true }, () => {}); continue }
        accepted.push({ id: path.basename(f.path, '.bin'), path: f.path, name: cleanName(f.originalname, kind.ext), type: kind.type, size: f.size })
      }
      if (!accepted.length) return res.status(415).json({ error: 'badType' })
      s.files.push(...accepted)
      for (const w of s.waiters) w()
      res.json({ received: accepted.length, rejected: incoming.length - accepted.length, total: s.files.length })
    })
  })

  // PC: long-poll until there are more than `since` files (or 25 s pass)
  router.get('/:token/status', readLimiter, (req, res) => {
    const s = getLive(req, res); if (!s) return
    if (!checkSecret(req, s)) return res.status(403).json({ error: 'forbidden' })
    const since = Math.max(0, parseInt(req.query.since, 10) || 0)
    const reply = () => {
      if (res.headersSent) return
      const live = sessions.get(req.params.token) === s
      res.json({
        expired: !live,
        expiresAt: s.expiresAt,
        files: s.files.map(({ id, name, type, size }) => ({ id, name, type, size })),
      })
    }
    if (s.files.length > since) return reply()
    let timer
    const done = () => { clearTimeout(timer); s.waiters.delete(done); reply() }
    timer = setTimeout(done, LONG_POLL_MS)
    s.waiters.add(done)
    // res 'close' (not req: on Node ≥16 req 'close' fires as soon as a GET body is read)
    res.on('close', () => { clearTimeout(timer); s.waiters.delete(done) })
  })

  router.get('/:token/file/:id', readLimiter, (req, res) => {
    const s = getLive(req, res); if (!s) return
    if (!checkSecret(req, s)) return res.status(403).json({ error: 'forbidden' })
    const f = s.files.find((x) => x.id === req.params.id)
    if (!f) return res.status(404).json({ error: 'notFound' })
    res.set('Content-Type', f.type)
    res.set('Cache-Control', 'no-store')
    res.set('X-Content-Type-Options', 'nosniff')
    res.sendFile(f.path, (err) => { if (err && !res.headersSent) res.status(404).end() })
  })

  router.delete('/:token', readLimiter, (req, res) => {
    const s = getLive(req, res); if (!s) return
    if (!checkSecret(req, s)) return res.status(403).json({ error: 'forbidden' })
    destroy(req.params.token)
    res.json({ ok: true })
  })

  return router
}

module.exports = { createHandoffRouter }
