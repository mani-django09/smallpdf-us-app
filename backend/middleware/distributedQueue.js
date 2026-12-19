// BullMQ owns scheduling. Only random IDs and numeric progress enter Redis.
// The accepting API process holds the validated upload until a worker claims
// it. A private Unix socket carries options and streams results without
// persisting PDF passwords, request bodies, tokens or binary data in Redis.
const { Queue, QueueEvents, Worker } = require('bullmq')
const { randomUUID } = require('node:crypto')
const http = require('node:http')
const path = require('node:path')
const express = require('express')
const { fileMetrics, watchResult, heartbeat, monitorClient, dashboardReader } = require('./queueMonitor')

const name = 'smallpdf-convert'
const dir = process.env.CONVERSION_RUNTIME || '/run/smallpdf-queue'
const connection = { path: path.join(dir, 'redis.sock'), maxRetriesPerRequest: null }
const socket = id => path.join(dir, id + '.sock')
const report = err => console.error('Conversion queue:', err.code || err.message)

function createDistributedQueue(options) {
  const handlers = new Map()
  const workerOnly = process.env.CONVERSION_ROLE === 'worker'
  const producer = workerOnly ? null : createProducer(options)
  function register(router) {
    return (route, ...steps) => {
      const handler = steps.pop()
      if (handlers.has(route)) throw new Error('Duplicate conversion ' + route)
      handlers.set(route, handler)
      if (!workerOnly) router.post(route, ...steps, (req, res) => producer.submit(route, req, res))
    }
  }
  return { register, stats: producer?.stats, dashboard: producer?.dashboard, startWorker: () => startWorker(handlers) }
}

function createProducer({ concurrency, capacity, waitMs, paid, discard }) {
  const queue = new Queue(name, { connection: { ...connection, maxRetriesPerRequest: 1,
    enableOfflineQueue: false, commandTimeout: 4000 }, streams: { events: { maxLen: 1000 } } })
  const events = new QueueEvents(name, { connection, lastEventId: '0-0' })
  const pending = new Map()
  const metrics = fileMetrics()
  const counts = { started: 0, failed: 0, rejected: 0, expired: 0, cancelled: 0 }
  let workers = 0, ready = false, epoch = 0
  queue.on('error', report)
  events.on('error', report)

  async function refresh() {
    try {
      workers = await queue.getWorkersCount()
      ready = true
    } catch {
      ready = false
      workers = 0
    }
  }
  queue.waitUntilReady().then(async () => {
    await queue.setGlobalConcurrency(concurrency)
    await refresh()
    setInterval(refresh, 3000).unref()
  }).catch(err => { report(err); process.exit(1) })

  function stats() {
    const running = [...pending.values()].filter(j => j.active).length
    return { engine: 'bullmq', redis: ready, workers, concurrency, capacity,
      running, waiting: pending.size - running, ...counts }
  }

  function positions() {
    const waiting = [...pending.values()].filter(j => !j.active).sort((a,b) => a.priority - b.priority)
    waiting.forEach((job, i) => {
      if (job.position === i + 1) return
      job.position = i + 1
      job.req.reportProgress?.('queued', job.position)
    })
  }

  function detach(job) {
    clearTimeout(job.timer)
    job.res.off('close', job.cancel)
    pending.delete(job.id)
    positions()
  }

  function abandon(job, reason) {
    if (!pending.has(job.id) || job.active) return
    detach(job)
    metrics.finish(job)
    discard(job, reason, counts)
    // A worker that already locked the ticket cannot get its payload now.
    queue.remove(job.id).catch(report)
  }

  function submit(route, req, res) {
    if (!route.startsWith('/api/')) {
      try { require('./failedInputs').track(req, res, true) } catch { /* diagnostics are optional */ }
    }
    const id = randomUUID()
    const job = { route, id, req, res }
    if (req.aborted || res.destroyed) return discard(job, 'cancelled', counts)
    if (!ready || !workers || pending.size >= capacity + Math.min(workers, concurrency)) {
      return discard(job, 'rejected', counts)
    }
    const now = Date.now()
    if (!pending.size) epoch = now
    // Lower numbers run first. FIFO ties, with a bounded paid head start.
    job.priority = Math.max(1, Math.min(2097152, 6 + Math.floor((now - epoch) / 1000)
      - (paid.has(req.user?.plan) ? 5 : 0)))
    job.deadline = now + waitMs
    pending.set(id, job)
    metrics.track(job)
    job.cancel = () => abandon(job, 'cancelled')
    res.once('close', job.cancel)
    job.timer = setTimeout(() => abandon(job, 'expired'), waitMs)
    positions()
    queue.add('convert', { deadline: job.deadline }, {
      jobId: id, priority: job.priority, attempts: 1, removeOnComplete: true,
      removeOnFail: { age: 3600, count: 50 },
    }).catch(() => abandon(job, 'rejected'))
  }

  events.on('failed', ({ jobId }) => {
    const job = pending.get(jobId)
    if (job && !job.active) abandon(job, 'rejected')
  })
  events.on('progress', ({ jobId, data }) => {
    const job = pending.get(jobId)
    if (!job) return
    if (job.active) {
      if (Array.isArray(data)) job.req.reportProgress?.(...data)
      return
    }
    if (data !== 'ready') return
    if (job.res.destroyed) return abandon(job, 'cancelled')
    if (Date.now() >= job.deadline) return abandon(job, 'expired')
    job.active = true
    clearTimeout(job.timer)
    job.res.off('close', job.cancel)
    counts.started++
    positions()
    job.req.reportProgress?.('processing')
    forward(job).catch(err => {
      report(err)
      job.res.statusCode = 503
      if (!job.res.headersSent && !job.res.destroyed) {
        job.res.status(503).json({ code: 'WORKER_UNAVAILABLE', error: 'Conversion interrupted. Please retry.' })
      } else if (!job.res.destroyed) job.res.destroy()
    }).finally(() => {
      if (job.res.statusCode >= 400) counts.failed++
      metrics.finish(job, job.res.statusCode >= 400 ? job.inputs : job.skipped)
      detach(job)
    })
  })
  const dashboard = dashboardReader({ client: monitorClient(connection), queue, events, pending,
    snapshot: () => metrics.snapshot(stats()) })
  return { submit, stats, dashboard }
}

async function forward(job) {
  const { id, req, res, route } = job
  const payload = JSON.stringify({
    route, file: req.file, files: req.files, body: req.body, clientIP: req.clientIP,
    user: req.user && { id: req.user.id, plan: req.user.plan },
    query: { format: req.query.format, quality: req.query.quality },
    headers: { 'user-agent': req.headers['user-agent'], 'x-pdf-password': req.headers['x-pdf-password'],
      'x-response-format': req.headers['x-response-format'] },
  })
  const response = await new Promise((resolve, reject) => {
    const request = http.request({ socketPath: socket(id), method: 'POST', agent: false,
      headers: { 'content-type': 'application/json' } }, resolve)
    request.on('error', reject)
    request.setTimeout(300000, () => request.destroy(new Error('Worker timed out')))
    request.end(payload)
  })
  job.skipped = Number(response.headers['x-smallpdf-skipped']) || 0
  const info = response.headers['x-smallpdf-failure']
  if (info) req.failureInfo = JSON.parse(info)
  if (response.headers['x-smallpdf-meter']) await req.meterUsage()
  res.statusCode = response.statusCode
  if (res.destroyed) { response.resume(); return }
  res.status(response.statusCode)
  for (const [key, value] of Object.entries(response.headers)) {
    if (/^(cache-control|content-type|content-disposition|content-length|access-control-expose-headers|x-(target-|image-|original-|compressed-|min-))/.test(key)) {
      res.set(key, value)
    }
  }
  const { pipeline } = require('node:stream/promises')
  await pipeline(response, res)
}

// One private, single-use HTTP endpoint per locked job. A crashed API cannot
// replay a payment/quota update because no worker can retrieve its old inputs.
async function processTicket(job, handlers) {
  if (!/^[a-f0-9-]{36}$/.test(job.id)) throw new Error('Invalid ticket')
  if (Date.now() >= job.data.deadline) throw new Error('Ticket expired')
  const app = express()
  let claimed = false
  const server = http.createServer(app)
  try {
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Ticket not claimed')), 8000)
      const fail = err => { clearTimeout(timer); reject(err) }
      server.once('error', fail)
      app.post('/', express.json({ limit: '16mb' }), async (req, res) => {
        const input = req.body
        const handler = handlers.get(input.route)
        if (claimed || !handler) return res.sendStatus(409)
        claimed = true
        clearTimeout(timer)
        req.file = input.file
        req.files = input.files
        req.clientIP = input.clientIP
        req.body = input.body
        req.query = input.query
        req.user = input.user
        watchResult({ file: input.file, files: input.files, route: { path: input.route } }, res,
          (count, body) => {
            if (count) res.set('X-Smallpdf-Skipped', String(count))
            if (!count && res.statusCode < 400) return
            const { reason } = require('./failureHistory')
            const info = { reason: reason([body?.error, body?.message].join(' '), res.statusCode) }
            if (count) {
              const excel = input.route === '/api/pdf-to-excel'
              const names = (excel ? body.files : body.skipped?.length ? body.skipped : body.errors) || []
              const remaining = Array.isArray(names) ? names.map(x => x?.originalName || x?.file || x) : []
              const indices = []
              Object.values(input.files || {}).flat().forEach((file, i) => {
                const at = remaining.indexOf(file.originalname)
                if (at !== -1) remaining.splice(at, 1)
                if (excel ? at === -1 : at !== -1) indices.push(i)
              })
              if (indices.length !== count) return
              Object.assign(info, { partial: true, indices, reason: excel ? 'No spreadsheet output for this file.'
                : reason(body.errors?.[0]?.error || 'Unreadable input', 422) })
            }
            res.set('X-Smallpdf-Failure', JSON.stringify(info))
          })
        Object.assign(req.headers, input.headers)
        req.reportProgress = (...args) => job.updateProgress(args).catch(report)
        req.meterUsage = async () => res.set('X-Smallpdf-Meter', '1')
        const done = new Promise(end => res.once('close', end))
        try {
          await handler(req, res)
          await done
          resolve()
        } catch {
          if (!res.headersSent) res.status(500).json({ error: 'Conversion failed' })
          else res.destroy()
          fail(new Error('Conversion handler failed'))
        }
      })
      server.listen(socket(job.id), () => job.updateProgress('ready').catch(fail))
    })
  } finally {
    server.close()
    server.closeAllConnections()
  }
}

async function startWorker(handlers) {
  const worker = new Worker(name, async job => {
    mark(job.id)
    try { await processTicket(job, handlers) } finally { mark('') }
  }, {
    connection, concurrency: 1, maxStalledCount: 0, lockDuration: 120000,
  })
  const mark = heartbeat(worker, connection)
  worker.on('error', report)
  worker.on('failed', (job, err) => report(err))
  process.once('SIGTERM', async () => {
    await worker.close()
    process.exit(0)
  })
  await worker.waitUntilReady()
  console.log('Conversion worker ready:', handlers.size, 'routes')
}

module.exports = { createDistributedQueue }
