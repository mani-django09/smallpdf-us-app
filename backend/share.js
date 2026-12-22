const express = require('express')
const crypto = require('node:crypto')
const fs = require('node:fs/promises')
const path = require('node:path')
const multer = require('multer')
const derive = require('node:util').promisify(crypto.scrypt)

module.exports = function shares({ rateLimit, SQLiteRateStore, keyGenerator, root = path.join(__dirname, 'data', 'shares') }) {
  const router = express.Router()
  const limit = (name, max) => rateLimit({
    windowMs: 15 * 60 * 1000, max, keyGenerator,
    store: new SQLiteRateStore('share-' + name), standardHeaders: true, legacyHeaders: false,
  })
  const upload = multer({ dest: root, limits: { fileSize: 25 * 1024 * 1024, files: 1, fields: 2, fieldSize: 512 } }).single('file')
  const valid = /^[a-f0-9]{48}$/
  const ttl = 3600000
  const meta = token => path.join(root, token + '.json')
  const file = token => path.join(root, token + '.bin')
  const remove = token => Promise.all([fs.rm(meta(token), { force: true }), fs.rm(file(token), { force: true })])
  // Also collect interrupted uploads after a process restart.
  async function sweep() {
    for (const name of await fs.readdir(root)) {
      if (!/^(?:[a-f0-9]{32}|[a-f0-9]{48}\.(?:json|bin))$/.test(name)) continue
      const item = path.join(root, name)
      const stat = await fs.stat(item).catch(() => null)
      if (stat && stat.ctimeMs + ttl + 60000 < Date.now()) await fs.rm(item, { force: true })
    }
  }
  const clean = () => sweep().catch(e => console.error('Share cleanup:', e.code))
  clean()
  setInterval(clean, 60000).unref()

  router.use((req, res, next) => {
    res.set({ 'Cache-Control': 'private, no-store', 'Referrer-Policy': 'no-referrer',
      'X-Robots-Tag': 'noindex, nofollow', 'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'" })
    next()
  })
  router.post('/', limit('create', 8), (req, res) => upload(req, res, async err => {
    if (err || !req.file) return res.status(400).send('Upload failed')
    const token = crypto.randomBytes(24).toString('hex')
    try {
      const { password, name } = req.body
      if (typeof password !== 'string' || password.length < 10 || password.length > 128 ||
          typeof name !== 'string' || !/\.(pdf|zip|txt|docx|xlsx|pptx|png|jpe?g|webp)$/i.test(name)) {
        return res.status(400).send('Invalid file or password')
      }
      const salt = crypto.randomBytes(16).toString('hex')
      const hash = (await derive(password, salt, 64)).toString('hex')
      const expires = Date.now() + ttl
      await fs.rename(req.file.path, file(token))
      await fs.writeFile(meta(token), JSON.stringify({ salt, hash, expires, name: path.basename(name).replace(/[\x00-\x1f\\/]/g, '_') }), { flag: 'wx', mode: 0o600 })
      res.json({ token, expires })
    } catch {
      await remove(token).catch(() => {})
      res.status(500).send('Unable to create link')
    } finally { await fs.rm(req.file.path, { force: true }).catch(() => {}) }
  }))
  const form = message => `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Private file | SmallPDF</title>
    <body style="background:#f7f5f0;font:16px system-ui;color:#14130f"><main style="margin:12vh auto;max-width:360px;background:white;border-radius:18px;padding:28px">
    <strong>SmallPDF.us</strong><h1>Private file</h1><p>${message}</p>
    <form method="post"><label>Password <input style="box-sizing:border-box;width:100%;padding:12px;margin:10px 0" type="password" name="password" required maxlength="128" autocomplete="off"></label>
    <button style="background:#14130f;color:white;width:100%;padding:14px;border-radius:10px">Download file</button></form></main></body></html>`
  router.param('token', async (req, res, next, token) => {
    if (valid.test(token)) {
      try {
        req.share = JSON.parse(await fs.readFile(meta(token), 'utf8'))
        if (req.share.expires > Date.now()) return next()
        await remove(token)
      } catch { /* expired or deleted */ }
    }
    res.status(410).send('This link is unavailable or expired.')
  })
  router.get('/:token', (req, res) => res.send(form('Enter the password from the sender.')))
  router.post('/:token', limit('open', 15), express.urlencoded({ extended: false, limit: '2kb' }), async (req, res, next) => {
    try {
      const { salt, hash, name, expires } = req.share
      const password = req.body?.password
      if (typeof password !== 'string' || password.length > 128 ||
          !crypto.timingSafeEqual(await derive(password, salt, 64), Buffer.from(hash, 'hex'))) {
        return res.status(403).send(form('Incorrect password. Try again.'))
      }
      if (expires <= Date.now()) return res.sendStatus(410)
      res.type('application/octet-stream').download(file(req.params.token), name)
    } catch (err) { next(err) }
  })
  return router
}
