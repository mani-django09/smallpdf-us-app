// Only the conversion handler issues a capability. Downloads, metadata and
// shared links never issue one. API and BullMQ workers share the same disk.
const fs = require('node:fs')
const path = require('node:path')
const crypto = require('node:crypto')
const io = fs.promises
const lifetime = 60 * 60 * 1000
const jobPattern = /^\d{13}-[a-f0-9]{18}$/
const directoryTools = {
  'compress-image': ['compressed', 'compressed-images'],
  'compress-pdf-batch': ['compressed', 'compressed-images'],
  'pdf-to-word': ['converted', 'converted-word-documents'],
  'pdf-to-excel': ['converted', 'excel-files'],
  'pdf-to-ppt': ['converted', 'converted-presentations'],
  'ppt-to-pdf': ['converted', 'converted-pdfs'],
  'excel-to-pdf': ['converted', 'converted-excel-pdfs'],
  'unlock-pdf': ['unlocked', 'unlocked-pdfs'],
}
const imageTools = {
  'heic-to-jpg': ['heicjpg', 'jpg', 'heic-to-jpg'],
  'heic-to-png': ['heicpng', 'png', 'heic-to-png'],
  'pdf-to-png': ['page', 'png', 'converted-images'],
  'webp-to-png': ['page', 'png', 'converted-images'],
  'png-to-webp': ['compressed', 'webp', 'compressed-images'],
}

function outputManifest(tool, result) {
  const job = result.jobId
  const manifest = { tool, expires: Date.now() + lifetime }
  const url = result.downloadUrl || result.pdfUrl
  if (typeof url === 'string' && /^\/uploads\/[^/\\\0]+$/.test(url)) {
    const name = url.slice('/uploads/'.length)
    // Every stored name includes a server-generated job or upload prefix.
    if (/^(?:[a-z-]+)?\d{13}-(?:[a-f0-9]{18}\b|[a-f0-9]{12}-)/.test(name)) manifest.file = name
  }
  if (directoryTools[tool] || imageTools[tool] || tool === 'jpg-to-pdf' || tool === 'analyze-pdf') {
    if (typeof job !== 'string' || !jobPattern.test(job)) return null
    manifest.job = job
  }
  return manifest.file || manifest.job ? manifest : null
}

function createGuestDelete(root) {
  const tickets = path.join(root, 'data', 'guest-delete')
  const uploads = path.join(root, 'uploads')
  const ticketPath = token => path.join(tickets, crypto.createHash('sha256').update(token).digest('hex'))

  function issue(tool, result, thumbnailToken) {
    const manifest = outputManifest(tool, result)
    if (!manifest) return
    // Split PDF creates thumbnails in a separate conversion. Only bind the
    // analysis job proved by the earlier ticket, never a submitted job ID.
    if (tool === 'split-pdf' && typeof thumbnailToken === 'string' && /^[a-f0-9]{64}$/.test(thumbnailToken)) {
      try {
        const prior = JSON.parse(fs.readFileSync(ticketPath(thumbnailToken), 'utf8'))
        if (prior.tool === 'analyze-pdf' && prior.expires > Date.now() && jobPattern.test(prior.job)) {
          manifest.thumbnails = prior.job
        }
      } catch (err) {
        if (err.code !== 'ENOENT') throw err
      }
    }
    const token = crypto.randomBytes(32).toString('hex')
    fs.mkdirSync(tickets, { recursive: true, mode: 0o700 })
    fs.writeFileSync(ticketPath(token), JSON.stringify(manifest), { mode: 0o600, flag: 'wx' })
    return token
  }

  function wrap(route, handler) {
    const tool = route.slice('/api/'.length)
    return (req, res, next) => {
      if (!req.user?.id) {
        const json = res.json.bind(res)
        res.json = body => {
          if (res.statusCode === 200 && (body?.success === true || body?.pdfUrl)) {
            try {
              const token = issue(tool, body, req.body?.thumbnailToken)
              if (token) {
                res.set('Cache-Control', 'private, no-store')
                return json({ ...body, guestDeleteToken: token })
              }
            } catch (err) {
              console.error('[guest-delete] Ticket unavailable', tool, err.code)
            }
          }
          return json(body)
        }
      }
      return handler(req, res, next)
    }
  }

  async function removeOutputs({ tool, job, file, thumbnails }) {
    const remove = (dir, name) => io.rm(path.join(dir, name), { force: true })
    if (file) {
      if (file !== path.basename(file) || file === '..' || file === '.') throw new Error('Invalid output')
      await remove(uploads, file)
    }
    const preview = tool === 'analyze-pdf' ? job : thumbnails
    if (preview && jobPattern.test(preview)) {
      await io.rm(path.join(uploads, 'thumbnails', preview), { recursive: true, force: true })
    }
    if (!job) return
    if (!jobPattern.test(job)) throw new Error('Invalid job')
    if (directoryTools[tool]) {
      const [dir, archive] = directoryTools[tool]
      await io.rm(path.join(root, dir, job), { recursive: true, force: true })
      await remove(path.join(root, 'downloads'), archive + '-' + job + '.zip')
    }
    if (tool === 'jpg-to-pdf') await remove(uploads, job + '-names.json')
    if (imageTools[tool]) {
      const [prefix, ext, zip] = imageTools[tool]
      const page = new RegExp('^' + job + '-' + prefix + '-[0-9]+\\.' + ext + '$')
      const archive = new RegExp('^' + zip + '-' + job + '(-[0-9]+)?\\.zip$')
      for (const name of await io.readdir(uploads)) {
        if (page.test(name) || archive.test(name) || name === job + '-names.json' || name === job + '-zipname.txt') {
          await remove(uploads, name)
        }
      }
    }
  }

  async function handle(req, res) {
    res.set('Cache-Control', 'no-store')
    const token = req.body?.token
    if (typeof token !== 'string' || !/^[a-f0-9]{64}$/.test(token)) return res.sendStatus(400)
    const ticket = ticketPath(token)
    try {
      const data = await io.readFile(ticket, 'utf8').catch(err => {
        if (err.code !== 'ENOENT') throw err
      })
      if (!data) return res.sendStatus(404)
      const manifest = JSON.parse(data)
      if (manifest.expires <= Date.now()) return res.sendStatus(410)
      await removeOutputs(manifest)
      await io.rm(ticket, { force: true })
      return res.json({ success: true })
    } catch (err) {
      // Leave the ticket intact on partial failure so the guest can retry.
      console.error('[guest-delete] Removal failed', err.code)
      return res.sendStatus(500)
    }
  }

  async function sweep() {
    try {
      const cutoff = Date.now() - lifetime
      for (const name of await io.readdir(tickets)) {
        if (!/^[a-f0-9]{64}$/.test(name)) continue
        const file = path.join(tickets, name)
        const stat = await io.stat(file).catch(() => null)
        if (stat && stat.mtimeMs <= cutoff) await io.rm(file, { force: true })
      }
    } catch (err) {
      if (err.code !== 'ENOENT') console.error('[guest-delete] Cleanup failed', err.code)
    }
  }
  return { wrap, handle, sweep }
}
module.exports = { createGuestDelete }
