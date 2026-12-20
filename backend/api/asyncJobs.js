const credits = require('./credits')
const fs = require('node:fs')
const path = require('node:path')
const { randomUUID } = require('node:crypto')
const express = require('express')
const db = require('../database')
const { dbRun, dbAll, dbGet } = db
const { requireAuth } = require('../middleware/authMiddleware')
const hooks = require('./jobWebhooks')

const dir = path.resolve(__dirname, '../async-results')
const lifetime = 55 * 60000
const output = id => path.join(dir, id)
const report = err => console.error('[API jobs]', err.code || 'job error')

async function initJobs() {
  await fs.promises.mkdir(dir, { recursive: true, mode: 0o700 })
  await dbRun('CREATE TABLE IF NOT EXISTS api_hooks (user_id INTEGER PRIMARY KEY, id TEXT UNIQUE NOT NULL, url TEXT NOT NULL)')
  await dbRun("CREATE TABLE IF NOT EXISTS api_jobs (id TEXT PRIMARY KEY, user_id INTEGER NOT NULL, key_id INTEGER NOT NULL, " +
    "endpoint TEXT NOT NULL, period TEXT NOT NULL, status TEXT DEFAULT 'queued', position INTEGER, created_at INTEGER NOT NULL, " +
    "finished_at INTEGER, expires_at INTEGER NOT NULL, error_code TEXT, http_status INTEGER, size INTEGER, mime TEXT, filename TEXT, " +
    "headers TEXT, hook_id TEXT, delivery TEXT, attempts INTEGER DEFAULT 0, next_attempt INTEGER)")
  await dbRun('CREATE INDEX IF NOT EXISTS jobs_account ON api_jobs(user_id, created_at)')
  await dbRun('CREATE INDEX IF NOT EXISTS jobs_expiry ON api_jobs(expires_at)')
  await dbRun('CREATE INDEX IF NOT EXISTS jobs_delivery ON api_jobs(next_attempt)')
  await require('./batches').initBatches()
  await credits.initBilling()
  if (process.env.CONVERSION_ROLE === 'worker') return
  function schedule(fn, delay) {
    const tick = async () => {
      try { await fn() } catch (err) { report(err) }
      setTimeout(tick, delay).unref()
    }
    tick()
  }
  schedule(sweep, 60000)
  schedule(() => hooks.dispatch(db), 3000)
  schedule(() => hooks.dispatch(db, hooks.deliver, 'api_batches'), 3000)
}

async function sweep() {
  await credits.sweep()
  const now = Date.now()
  const stale = await dbAll('SELECT id FROM api_jobs WHERE finished_at IS NULL AND created_at < ?', [now - 20 * 60000])
  for (const { id } of stale) await settle(id, 503, 'INTERRUPTED')
  await dbRun('DELETE FROM api_batch_items WHERE batch_id IN (SELECT id FROM api_batches WHERE expires_at<=?)', [now])
  await dbRun('DELETE FROM api_batches WHERE expires_at<=?', [now])
  const expired = await dbAll('SELECT id FROM api_jobs WHERE expires_at<=?', [now])
  for (const { id } of expired) {
    try {
      await fs.promises.rm(output(id), { force: true })
      await dbRun('DELETE FROM api_jobs WHERE id=? AND expires_at<=?', [id, now])
    } catch (err) { report(err) }
  }
}

async function settle(id, status, code, file = {}) {
  const now = Date.now()
  const done = await dbRun("UPDATE api_jobs SET status=?, position=NULL, finished_at=?, " +
    "expires_at=CASE WHEN EXISTS(SELECT 1 FROM api_batch_items WHERE job_id=api_jobs.id) THEN expires_at ELSE ? END, http_status=?, " +
    "error_code=?, size=?, mime=?, filename=?, headers=?, delivery=CASE WHEN hook_id IS NOT NULL THEN 'pending' END, " +
    "next_attempt=CASE WHEN hook_id IS NOT NULL THEN ? END WHERE id=? AND finished_at IS NULL",
  [code ? 'failed' : 'completed', now, now + lifetime, status, code, file.size, file.mime, file.name, JSON.stringify(file.headers || {}), now, id])
  if (code || !done.changes) await fs.promises.rm(output(id), { force: true })
}

function describe(row) {
  const url = '/api/v1/jobs/' + row.id
  return {
    job_id: row.id, endpoint: row.endpoint, status: row.status, queue_position: row.position,
    created_at: row.created_at, finished_at: row.finished_at, expires_at: row.finished_at ? row.expires_at : null,
    status_url: url, download_url: row.status === 'completed' ? url + '/result' : null,
    code: row.error_code, content_type: row.mime, size: row.size, filename: row.filename,
    headers: JSON.parse(row.headers || '{}'), webhook: row.delivery, attempts: row.attempts,
  }
}

function route(handler) {
  return (req, res, next) => {
    res.set('Cache-Control', 'private, no-store')
    Promise.resolve(handler(req, res, next)).catch(err => {
      report(err)
      if (!res.headersSent) res.status(500).json({ error: 'Job service unavailable', code: 'JOB_ERROR' })
      else res.destroy()
    })
  }
}

function lookup(download, dashboard = false) {
  return route(async (req, res) => {
    const params = [req.params.id, req.user.id, Date.now()]
    if (!dashboard) params.push(req.apiKeyId)
    const row = await dbGet('SELECT * FROM api_jobs WHERE id=? AND user_id=? AND expires_at>?' +
      (dashboard ? '' : ' AND key_id=?'), params)
    if (!row) return res.status(404).json({ error: 'Job missing or expired', code: 'JOB_NOT_FOUND' })
    if (!download) return res.json(describe(row))
    if (row.status !== 'completed') return res.status(409).json({ error: 'No result available', code: row.error_code || 'NOT_READY' })
    for (const [name, value] of Object.entries(JSON.parse(row.headers))) res.set(name, value)
    res.type(row.mime).download(output(row.id), row.filename, err => {
      if (err && !res.headersSent) res.status(410).end()
    })
  })
}

const dashboard = express.Router()
dashboard.get('/jobs', requireAuth, route(async (req, res) => {
  const jobs = await dbAll('SELECT * FROM api_jobs WHERE user_id=? AND expires_at>? AND id NOT IN (SELECT job_id FROM api_batch_items) ORDER BY created_at DESC LIMIT 30', [req.user.id, Date.now()])
  const batches = await require('./batches').list(req.user.id)
  const hook = await dbGet('SELECT url FROM api_hooks WHERE user_id=?', [req.user.id])
  res.json({ jobs: jobs.map(describe), batches, webhook: hook?.url || null })
}))
dashboard.get('/jobs/:id/result', requireAuth, lookup(true, true))
dashboard.post('/webhook/test', requireAuth, route(async (req, res) => {
  const hook = await dbGet('SELECT id,url FROM api_hooks WHERE user_id=?', [req.user.id])
  if (!hook) return res.status(400).json({ error: 'Save a webhook first.' })
  if (req.body?.url !== hook.url) return res.status(409).json({ error: 'Webhook changed. Refresh jobs and check the saved URL.' })
  if (!await require('./developerTools').claim(db, req.user.id, 'webhook')) {
    return res.status(429).json({ error: 'Wait 30 seconds between test deliveries.' })
  }
  res.json(await hooks.testDelivery(hook))
}))
dashboard.put('/webhook', requireAuth, route(async (req, res) => {
  let url
  try {
    url = hooks.destination(req.body?.url)
    await hooks.publicAddress(url)
  } catch {
    return res.status(400).json({ error: 'Use a public HTTPS domain on port 443 with an IPv4 address and no query or credentials.' })
  }
  const id = randomUUID()
  const secret = hooks.secret(id)
  await dbRun('INSERT INTO api_hooks(user_id,id,url) VALUES(?,?,?) ON CONFLICT(user_id) DO UPDATE SET id=excluded.id,url=excluded.url',
    [req.user.id, id, url.href])
  res.json({ url: url.href, secret })
}))
dashboard.delete('/webhook', requireAuth, route(async (req, res) => {
  await dbRun('DELETE FROM api_hooks WHERE user_id=?', [req.user.id])
  res.status(204).end()
}))

// Supply the same response interface to the in-process handler and BullMQ
// producer. The real HTTP response ends immediately after admission.
function resultStream(id, req, onSettled) {
  const stream = fs.createWriteStream(output(id), { flags: 'wx', mode: 0o600 })
  const headers = {}
  let failed = false
  stream.req = req
  stream.statusCode = 200
  stream.status = status => { stream.statusCode = status; return stream }
  stream.set = (name, value) => { headers[name.toLowerCase()] = value; return stream }
  stream.send = data => stream.end(data)
  stream.json = body => {
    stream.code = body.code
    stream.end()
  }
  stream.on('error', () => { failed = true })
  stream.once('close', () => {
    const status = stream.statusCode
    const mime = headers['content-type']
    const name = /filename="([\w.-]+)"/.exec(headers['content-disposition'])?.[1]
    if (failed || status !== 200 || !stream.writableFinished || !stream.bytesWritten || !mime || !name) {
      const code = ['QUEUE_FULL', 'QUEUE_TIMEOUT', 'BAD_INPUT', 'WORKER_UNAVAILABLE'].includes(stream.code)
        ? stream.code : status === 400 ? 'BAD_INPUT' : 'PROCESSING_ERROR'
      settle(id, status >= 400 ? status : 500, code).catch(report).finally(onSettled)
    } else {
      const meta = Object.fromEntries(Object.entries(headers).filter(([k]) => /^x-(target-|image-|original-|compressed-|min-)/.test(k)))
      settle(id, 200, null, { size: stream.bytesWritten, mime, name, headers: meta }).catch(report).finally(onSettled)
    }
  })
  return stream
}

function wrap(submit) {
  return (req, res, next) => {
    if (req.query.async !== 'true') return submit(req, res, next)
    return admit(req, res, submit).catch(err => {
      report(err)
      if (!res.headersSent) res.status(500).json({ error: 'Could not enqueue conversion', code: 'JOB_ERROR' })
    })
  }
}

async function admit(req, res, submit) {
  const files = req.file ? [req.file] : req.files || []
  let accepted = false
  try {
    if (!req.apiKeyId || req.query.format || req.headers['x-response-format']) {
      return res.status(400).json({ error: 'Async jobs require a direct account key and binary output', code: 'BAD_INPUT' })
    }
    const hook = req.query.webhook === 'true'
      ? await dbGet('SELECT id FROM api_hooks WHERE user_id=?', [req.user.id]) : null
    if (req.query.webhook === 'true' && !hook) {
      return res.status(400).json({ error: 'Configure your webhook in the dashboard first', code: 'NO_WEBHOOK' })
    }
    const id = res.get('X-Request-Id') || randomUUID()
    const now = Date.now()
    const user = req.user.id
    const { period } = req.apiQuota
    const job = { id, created_at: now, endpoint: req.route.path, status: 'queued', position: null }
    const ids = [id]
    if (!await credits.reserve(req, res, ids)) return
    try {
      await dbRun('INSERT INTO api_jobs(id,user_id,key_id,endpoint,period,created_at,expires_at,hook_id) VALUES(?,?,?,?,?,?,?,?)',
        [id, user, req.apiKeyId, job.endpoint, period, now, now + lifetime, hook?.id])
    } catch (err) {
      await credits.release(ids)
      throw err
    }
    res.locals.asyncAccepted = true
    accepted = true
    run(id, req, submit).catch(report)
    res.status(202).set('Location', '/api/v1/jobs/' + id).set('Retry-After', '2').json(describe(job))
  } finally {
    if (!accepted) await Promise.all(files.map(file => fs.promises.rm(file.path, { force: true }).catch(report)))
  }
}

function run(id, req, submit) {
  return new Promise(resolve => {
    const sink = resultStream(id, req, resolve)
    req.meterUsage = async () => {} // charged by the settlement trigger
    req.reportProgress = (phase, position) => {
      if (phase !== 'processing' && phase !== 'queued') return
      dbRun('UPDATE api_jobs SET status=?, position=? WHERE id=? AND finished_at IS NULL',
        [phase, phase === 'queued' ? position : null, id]).catch(report)
    }
    const failure = () => sink.destroy(new Error('Conversion interrupted'))
    try {
      Promise.resolve(submit(req, sink, failure)).catch(failure)
    } catch { failure() }
  })
}

module.exports = { initJobs, dashboard, lookup, wrap, sweep, run, route, describe, output, lifetime, settle }
