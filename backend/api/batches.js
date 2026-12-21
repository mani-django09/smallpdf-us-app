const credits = require('./credits')
const fs = require('node:fs')
const path = require('node:path')
const { randomUUID } = require('node:crypto')
const { Transform } = require('node:stream')
const multer = require('multer')
const archiver = require('archiver')
const { dbRun, dbGet, dbAll } = require('../database')
const { apiKeyAuth, apiJobAuth } = require('../middleware/apiKeyAuth')
const { requireAuth } = require('../middleware/authMiddleware')
const { virusScan } = require('../middleware/virusScan')

const limit = 100 * 1024 ** 2
const incoming = path.resolve(__dirname, '../temp')
const multi = new Set(['/merge', '/jpg-to-pdf', '/png-to-pdf'])
const report = err => console.error('[batch]', err.code || 'processing error')

async function initBatches() {
  await dbRun("CREATE TABLE IF NOT EXISTS api_batches (id TEXT PRIMARY KEY, user_id INTEGER NOT NULL, key_id INTEGER NOT NULL, " +
    "endpoint TEXT NOT NULL, period TEXT NOT NULL, created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL, finished_at INTEGER, " +
    "status TEXT DEFAULT 'queued', total INTEGER NOT NULL, completed INTEGER DEFAULT 0, failed INTEGER DEFAULT 0, " +
    "manifest TEXT NOT NULL, retry_of TEXT, hook_id TEXT, delivery TEXT, attempts INTEGER DEFAULT 0, next_attempt INTEGER)")
  await dbRun('CREATE INDEX IF NOT EXISTS batch_owner ON api_batches(user_id, created_at)')
  await dbRun('CREATE INDEX IF NOT EXISTS batch_delivery ON api_batches(next_attempt)')
  await dbRun('CREATE INDEX IF NOT EXISTS batch_expiry ON api_batches(expires_at)')
  await dbRun('CREATE TABLE IF NOT EXISTS api_batch_items (job_id TEXT PRIMARY KEY, batch_id TEXT NOT NULL, ordinal INTEGER NOT NULL, inputs INTEGER NOT NULL, UNIQUE(batch_id, ordinal))')
  // After reservation, one statement inserts the batch and all its jobs.
  // The manifest contains IDs and counts only, never file names or options.
  await dbRun("CREATE TRIGGER IF NOT EXISTS batch_admit AFTER INSERT ON api_batches BEGIN " +
    "INSERT INTO api_batch_items(job_id,batch_id,ordinal,inputs) SELECT json_extract(value,'$.id'),NEW.id,key+1,json_extract(value,'$.inputs') FROM json_each(NEW.manifest); " +
    "INSERT INTO api_jobs(id,user_id,key_id,endpoint,period,created_at,expires_at) " +
    "SELECT job_id,NEW.user_id,NEW.key_id,NEW.endpoint,NEW.period,NEW.created_at,NEW.expires_at FROM api_batch_items WHERE batch_id=NEW.id; END")
  await dbRun("CREATE TRIGGER IF NOT EXISTS batch_progress AFTER UPDATE OF status ON api_jobs WHEN OLD.finished_at IS NULL BEGIN " +
    "UPDATE api_batches SET status='processing', completed=completed+(NEW.status='completed'), failed=failed+(NEW.status='failed') " +
    "WHERE id=(SELECT batch_id FROM api_batch_items WHERE job_id=NEW.id) AND finished_at IS NULL; " +
    "UPDATE api_batches SET status=CASE WHEN failed=0 THEN 'completed' WHEN completed=0 THEN 'failed' ELSE 'partial' END, " +
    "finished_at=NEW.finished_at, delivery=CASE WHEN hook_id IS NOT NULL THEN 'pending' END, " +
    "next_attempt=CASE WHEN hook_id IS NOT NULL THEN NEW.finished_at END " +
    "WHERE id=(SELECT batch_id FROM api_batch_items WHERE job_id=NEW.id) AND completed+failed=total AND finished_at IS NULL; END")
}

function describe(row) {
  const url = '/api/v1/batches/' + row.id
  return {
    ...(row.period === 'sandbox' && { sandbox: true }),
    batch_id: row.id, endpoint: row.endpoint, status: row.status, total: row.total,
    completed: row.completed, failed: row.failed, progress: Math.floor(100 * (row.completed + row.failed) / row.total),
    created_at: row.created_at, finished_at: row.finished_at, expires_at: row.expires_at, retry_of: row.retry_of,
    status_url: url, zip_url: row.finished_at && row.completed ? url + '/result' : null,
    csv_url: url + '/report.csv', webhook: row.delivery, attempts: row.attempts,
  }
}

async function list(user) {
  const rows = await dbAll('SELECT * FROM api_batches WHERE user_id=? AND expires_at>? ORDER BY created_at DESC LIMIT 30', [user, Date.now()])
  return rows.map(describe)
}

async function lookup(req, id, dashboard = false) {
  const args = [id, req.user.id, Date.now()]
  if (!dashboard) args.push(req.apiKeyId)
  return dbGet('SELECT * FROM api_batches WHERE id=? AND user_id=? AND expires_at>?' + (dashboard ? '' : ' AND key_id=?'), args)
}

function items(id) {
  return dbAll('SELECT j.*, i.ordinal, i.inputs FROM api_batch_items i JOIN api_jobs j ON j.id=i.job_id WHERE i.batch_id=? ORDER BY i.ordinal', [id])
}

function zipName(item) {
  return String(item.ordinal).padStart(3, '0') + '-' + item.filename
}

function read(jobs, format, dashboard) {
  return jobs.route(async (req, res) => {
    const batch = await lookup(req, req.params.id, dashboard)
    if (!batch) return res.status(404).json({ code: 'BATCH_NOT_FOUND', error: 'Batch missing or expired' })
    const rows = await items(batch.id)
    if (format === 'csv') {
      const lines = ['index,inputs,job_id,status,error_code,bytes,archive_name']
      for (const r of rows) lines.push([r.ordinal, r.inputs, r.id, r.status, r.error_code, r.size, r.filename ? zipName(r) : ''].join(','))
      return res.attachment('batch-' + batch.id + '.csv').type('text/csv').send(lines.join('\r\n') + '\r\n')
    }
    if (format === 'zip') {
      if (!batch.finished_at || !batch.completed) return res.status(409).json({ code: 'NO_RESULTS', error: 'No completed batch results available' })
      const archive = archiver('zip', { store: true })
      const abort = () => { archive.abort(); res.destroy() }
      archive.on('error', abort)
      archive.on('warning', abort)
      res.on('close', () => { if (!res.writableFinished) archive.abort() })
      res.attachment('batch-' + batch.id + '.zip')
      archive.pipe(res)
      for (const row of rows) {
        if (row.status === 'completed') archive.file(jobs.output(row.id), { name: zipName(row) })
      }
      return archive.finalize()
    }
    res.json({ ...describe(batch), key_id: batch.key_id, items: rows.map(row => ({
      index: row.ordinal, inputs: row.inputs, ...jobs.describe(row),
    })) })
  })
}

function groupSizes(endpoint, count, groups) {
  if (!count) return null
  if (groups === undefined && endpoint !== '/merge') return Array(count).fill(1)
  if (!multi.has(endpoint) || typeof groups !== 'string' || !/^\d{1,3}(,\d{1,3})*$/.test(groups)) return null
  const sizes = groups.split(',').map(Number)
  if (sizes.some(n => n < (endpoint === '/merge' ? 2 : 1)) || sizes.reduce((a, b) => a + b, 0) !== count) return null
  return sizes
}

async function clean(files) {
  await Promise.all(files.map(f => fs.promises.rm(f.path, { force: true }).catch(report)))
}

// Keep large batches from filling all waiting slots in the shared queue.
async function processItems(jobs, submit, children, created) {
  let index = 0
  async function consume() {
    while (index < children.length) {
      const child = children[index++]
      try {
        if (Date.now() - created >= 20 * 60000) await jobs.settle(child.id, 503, 'INTERRUPTED')
        else await jobs.run(child.id, child.request, submit)
      } catch (err) {
        report(err)
        await jobs.settle(child.id, 500, 'PROCESSING_ERROR').catch(report)
      } finally { await clean(child.files) }
    }
  }
  await Promise.all([consume(), consume()])
}

function create(jobs, submissions) {
  return jobs.route(async (req, res) => {
    const files = req.files || []
    const endpoint = '/' + req.params.operation
    let accepted = false
    try {
      const sizes = groupSizes(endpoint, files.length, req.body?.groups)
      if (!sizes) return res.status(400).json({ code: 'BAD_INPUT', error: 'Send files in order. For merge, include group sizes such as 2,3 for five files.' })
      const retry = req.query.retry_of
      if (retry !== undefined) {
        const original = typeof retry === 'string' && await lookup(req, retry)
        if (!original) return res.status(404).json({ code: 'BATCH_NOT_FOUND', error: 'Original batch missing or expired' })
        if (!original.finished_at || !original.failed || original.endpoint !== endpoint || original.failed !== sizes.length) {
          return res.status(409).json({ code: 'INVALID_RETRY', error: 'Resubmit only the failed items in order for the same operation.' })
        }
      }
      const hook = req.query.webhook === 'true' && await require('./jobWebhooks').selectHook(dbGet, req.user.id, req.query.webhook_id)
      if (req.query.webhook === 'true' && !hook) return res.status(400).json({ code: 'NO_WEBHOOK', error: 'Configure a webhook first' })
      const now = Date.now()
      const id = res.get('X-Request-Id') || randomUUID()
      const { period } = req.apiQuota
      const user = req.user.id
      const manifest = sizes.map(inputs => ({ id: randomUUID(), inputs }))
      const ids = manifest.map(item => item.id)
      if (!req.sandbox && !await credits.reserve(req, res, ids)) return
      try {
        await dbRun('INSERT INTO api_batches(id,user_id,key_id,endpoint,period,created_at,expires_at,total,manifest,retry_of,hook_id) VALUES(?,?,?,?,?,?,?,?,?,?,?)',
          [id, user, req.apiKeyId, endpoint, period, now, now + jobs.lifetime, sizes.length, JSON.stringify(manifest),
            retry || null, hook?.id || null])
      } catch (err) {
        await credits.release(ids)
        throw err
      }
      let offset = 0
      const children = manifest.map(item => {
        const inputs = files.slice(offset, offset + item.inputs)
        offset += item.inputs
        const request = {
          route: { path: endpoint }, user: req.user, apiKeyId: req.apiKeyId, clientIP: req.clientIP,
          body: { ...req.body }, headers: { 'user-agent': req.headers['user-agent'], 'x-pdf-password': req.headers['x-pdf-password'] },
          query: {}, ...(multi.has(endpoint) ? { files: inputs } : { file: inputs[0] }),
        }
        return { id: item.id, request, files: inputs }
      })
      await require('./jobRecovery').remember(children).catch(report)
      accepted = true
      res.locals.asyncAccepted = true
      processItems(jobs, submissions.get(endpoint), children, now).catch(report)
      res.status(202).set('Location', '/api/v1/batches/' + id).set('Retry-After', '2').json(describe({
        id, period, endpoint, status: 'queued', total: sizes.length, completed: 0, failed: 0, created_at: now,
        expires_at: now + jobs.lifetime, retry_of: retry || null,
      }))
    } finally {
      if (!accepted) await clean(files)
    }
  })
}

function register(router, submissions, jobs) {
  fs.mkdirSync(incoming, { recursive: true })
  // Stop writing at the aggregate upload limit, including chunked requests.
  const storage = {
    _handleFile(req, file, done) {
      const ext = path.extname(file.originalname)
      const filename = randomUUID() + (/^\.[a-z0-9]{1,8}$/i.test(ext) ? ext : '')
      const target = path.join(incoming, filename)
      const out = fs.createWriteStream(target, { flags: 'wx', mode: 0o600 })
      const meter = new Transform({
        transform(chunk, encoding, cb) {
          req.batchBytes += chunk.length
          cb(null, req.batchBytes <= limit ? chunk : null)
        },
      })
      out.on('error', err => fs.rm(target, { force: true }, () => done(err)))
      out.on('finish', () => done(null, { destination: incoming, filename, path: target, size: out.bytesWritten }))
      file.stream.pipe(meter).pipe(out)
    },
    _removeFile(req, file, done) { fs.rm(file.path, { force: true }, done) },
  }
  const upload = multer({ storage, limits: { fileSize: limit, files: 100, fields: 32 } }).array('files', 100)
  const testUpload = multer({ storage, limits: { fileSize: 2 * 1024 ** 2, files: 3, fields: 12, fieldSize: 4096 } }).array('files', 3)
  router.post('/batches/:operation', apiKeyAuth, (req, res, next) => {
    if (!req.apiKeyId || !submissions.has('/' + req.params.operation) || req.query.format || req.headers['x-response-format']) {
      return res.status(400).json({ code: 'BAD_INPUT', error: 'Use a direct API key, supported operation and binary output.' })
    }
    req.batchBytes = 0
    const receive = req.sandbox ? testUpload : upload
    receive(req, res, err => {
      if (!err && req.batchBytes <= limit) return next()
      const large = req.batchBytes > limit || err?.code === 'LIMIT_FILE_SIZE'
      clean(req.files || []).then(() => res.status(large ? 413 : 400).json({
        code: large ? 'BATCH_TOO_LARGE' : 'BAD_INPUT', error: req.sandbox ? 'Use up to 3 files of 2 MiB each.' : 'Use up to 100 files and 100 MiB total.',
      }))
    })
  }, virusScan, create(jobs, submissions))
  for (const [suffix, format] of [['', 'json'], ['/result', 'zip'], ['/report.csv', 'csv']]) {
    router.get('/batches/:id' + suffix, apiJobAuth, read(jobs, format, false))
    jobs.dashboard.get('/batches/:id' + suffix, requireAuth, read(jobs, format, true))
  }
}

module.exports = { register, initBatches, list }
