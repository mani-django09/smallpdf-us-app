const os = require('node:os')
const fs = require('node:fs/promises')
const { fileMetrics, watchResult } = require('./queueMonitor')

function setting(name, fallback, min, max) {
  const value = Number(process.env[name] ?? fallback)
  if (!Number.isInteger(value) || value < min || value > max) {
    throw new Error(`${name} must be an integer between ${min} and ${max}`)
  }
  return value
}

const paid = new Set(['starter', 'pro', 'agency', 'enterprise'])

function discard(job, reason, counts) {
  const { req, res } = job
  counts[reason]++
  req.queueDiscarded = true
  req.refundConversion?.()
  const files = req.file ? [req.file] : Object.values(req.files || {}).flat()
  for (const file of files) {
    if (file.path) fs.unlink(file.path).catch(err => {
      if (err.code !== 'ENOENT') console.warn('Queue upload cleanup failed:', err.code)
    })
  }
  if (reason === 'cancelled' || res.destroyed) return
  res.set('Retry-After', '5').status(503).json({
    code: reason === 'expired' ? 'QUEUE_TIMEOUT' : 'QUEUE_FULL',
    error: 'Conversion service busy. Please retry in a few seconds.',
  })
}

// One slot per conversion request (including a batch). Hold it until the
// handler settles, even if the client disconnects while a child process runs.
function createConversionQueue({
  concurrency = setting('CONVERSION_CONCURRENCY', Math.min(2, os.availableParallelism()), 1, 64),
  capacity = setting('CONVERSION_QUEUE_SIZE', 20, 0, 500),
  waitMs = setting('CONVERSION_QUEUE_WAIT_MS', 30000, 100, 300000),
  priorityMs = 5000,
  now = () => performance.now(),
} = {}) {
  const waiting = []
  const metrics = fileMetrics()
  let running = 0
  const counts = { started: 0, failed: 0, rejected: 0, expired: 0, cancelled: 0 }

  function stats() {
    return { concurrency, capacity, running, waiting: waiting.length, ...counts }
  }

  function positions() {
    waiting.forEach((job, i) => {
      if (job.position === i + 1) return
      job.position = i + 1
      job.req.reportProgress?.('queued', job.position)
    })
  }

  function detach(job) {
    clearTimeout(job.timer)
    job.res.off('close', job.cancel)
    waiting.splice(waiting.indexOf(job), 1)
    metrics.finish(job)
  }

  function drain() {
    while (running < concurrency && waiting.length) {
      const job = waiting[0]
      detach(job)
      if (job.res.destroyed) discard(job, 'cancelled', counts)
      else if (now() >= job.deadline) discard(job, 'expired', counts)
      else run(job)
    }
    positions()
  }

  async function run(job) {
    const { req, res, handler, next } = job
    job.active = true
    metrics.track(job)
    watchResult(req, res, count => { job.skipped = count })
    running++
    counts.started++
    try {
      req.reportProgress?.('processing')
      await handler(req, res, next)
      if (res.statusCode >= 400) counts.failed++
    } catch (err) {
      counts.failed++
      job.skipped = job.inputs
      next(err)
    } finally {
      metrics.finish(job, res.statusCode >= 400 ? job.inputs : job.skipped)
      running--
      drain()
    }
  }

  function wrap(handler) {
    return (req, res, next) => {
      const job = { req, res, next, handler }
      if (res.destroyed || req.aborted) return discard(job, 'cancelled', counts)
      if (running < concurrency) return run(job)
      if (waiting.length >= capacity) return discard(job, 'rejected', counts)

      const arrival = now()
      job.deadline = arrival + waitMs
      // A bounded head start lets older free jobs outrank new paid jobs.
      job.rank = arrival - (paid.has(req.user?.plan) ? priorityMs : 0)
      const remove = reason => {
        if (!waiting.includes(job)) return
        detach(job)
        discard(job, reason, counts)
        positions()
      }
      job.cancel = () => remove('cancelled')
      res.once('close', job.cancel)
      job.timer = setTimeout(() => remove('expired'), waitMs)
      waiting.push(job)
      metrics.track(job)
      waiting.sort((a, b) => a.rank - b.rank)
      positions()
    }
  }

  // Upload, authentication, validation and quota checks stay outside the pool.
  function register(router) {
    return (path, ...steps) => {
      const handler = steps.pop()
      return router.post(path, ...steps, wrap(handler))
    }
  }
  return { wrap, register, stats, dashboard: () => metrics.snapshot(stats()) }
}


const conversionQueue = process.env.CONVERSION_ENGINE === 'bullmq'
  ? require('./distributedQueue').createDistributedQueue({
      concurrency: setting('CONVERSION_CONCURRENCY', 2, 1, 64),
      capacity: setting('CONVERSION_QUEUE_SIZE', 20, 0, 500),
      waitMs: setting('CONVERSION_QUEUE_WAIT_MS', 30000, 100, 300000),
      paid, discard,
    })
  : createConversionQueue()

module.exports = { createConversionQueue, conversionQueue }
