const { AsyncLocalStorage } = require('node:async_hooks')
const context = new AsyncLocalStorage()

// The conversion can run inside the queue worker. Capture retention only
// after the user_files insert succeeds, and send it with the job result.
exports.retainedUntil = expires => {
  const job = context.getStore()
  if (job) job.expires = job.expires ? Math.min(job.expires, expires) : expires
}

exports.measure = handler => (req, res, next) => {
  const started = performance.now()
  const job = {}
  const send = res.json.bind(res)
  res.json = result => {
    if (result?.success === true || result?.pdfUrl) {
      const duration = Math.round(performance.now() - started)
      return send({ ...result, timing: {
        processingMs: result.processingMs ?? duration,
        remainingMs: job.expires ? Math.max(0, job.expires - Date.now()) : 55 * 60000,
        retained: Boolean(job.expires),
      } })
    }
    return send(result)
  }
  return context.run(job, handler, req, res, next)
}
