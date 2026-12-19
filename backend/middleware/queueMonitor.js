// Count input files, not outputs (one merge job can take hundreds of files).
function inputCount(req) {
  if (req.file) return 1
  return Object.values(req.files || {}).flat().length
}

function skippedCount(body, req) {
  const inputs = inputCount(req)
  const missing = req.route?.path === '/api/pdf-to-excel' && Number.isInteger(body?.fileCount)
    ? inputs - body.fileCount : 0
  // Some tools return both "skipped" and "errors" for the same files.
  return Math.min(inputs, Math.max(0, missing, body?.skipped?.length || 0, body?.errors?.length || 0))
}

function watchResult(req, res, record) {
  if (!res.json) return
  const json = res.json.bind(res)
  res.json = body => {
    if (body?.success) record(skippedCount(body, req), body)
    else if (res.statusCode >= 400) record(0, body)
    return json(body)
  }
}

function fileMetrics() {
  const since = Date.now()
  const batches = new Set()
  let failed = 0
  return {
    track(job) {
      job.inputs = inputCount(job.req)
      batches.add(job)
    },
    finish(job, failures = 0) {
      if (batches.delete(job)) failed += Math.min(job.inputs, Math.max(0, failures))
    },
    snapshot(jobs) {
      const files = { waiting: 0, running: 0, failed }
      for (const job of batches) files[job.active ? 'running' : 'waiting'] += job.inputs
      return { generatedAt: Date.now(), since, engine: jobs.engine || 'local', jobs, files }
    },
  }
}

const key = id => 'smallpdf:heartbeat:' + id
function monitorClient(connection) {
  const Redis = require('ioredis')
  const client = new Redis({ ...connection, maxRetriesPerRequest: 1, commandTimeout: 1500, enableOfflineQueue: false })
  client.on('error', err => console.warn('Queue monitor:', err.code || err.message))
  return client
}

function heartbeat(worker, connection) {
  const id = process.env.CONVERSION_WORKER_ID
  if (!id) return () => {}
  const client = monitorClient(connection)
  let active = ''
  function publish() {
    if (client.status !== 'ready' || !worker.isRunning() || worker.isPaused()) return
    client.set(key(id), active || 'idle', 'EX', 12).catch(() => {})
  }
  client.on('ready', publish)
  const timer = setInterval(publish, 3000)
  timer.unref()
  worker.once('closed', () => {
    clearInterval(timer)
    client.del(key(id)).catch(() => {}).finally(() => client.disconnect())
  })
  return jobId => { active = jobId; publish() }
}

function dashboardReader({ client, queue, events, pending, snapshot }) {
  const ids = [1, 2]
  return async () => {
    let redis = 'offline', bullmq = 'unavailable', signals
    try {
      signals = await client.mget(...ids.map(key))
      redis = 'online'
      const paused = await queue.isPaused()
      bullmq = paused ? 'paused' : !events.running || signals.some(v => !v) ? 'degraded' : 'ready'
    } catch {
      // Redis loss makes worker status unknown, not proof that both exited.
    }
    const workers = ids.map((id, i) => {
      const signal = signals?.[i]
      const state = !signals ? 'unknown' : !signal ? 'offline' : signal === 'idle' ? 'idle' : 'busy'
      return { id, state, files: pending.get(signal)?.inputs ?? null }
    })
    return { ...snapshot(), redis, bullmq, workers }
  }
}

module.exports = { fileMetrics, watchResult, heartbeat, monitorClient, dashboardReader }
