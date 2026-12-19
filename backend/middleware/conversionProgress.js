// Each upload has a fresh, unpredictable ID. Only counters and phase names
// enter this channel. A missing subscriber never holds up the conversion.
const active = new Map()

function trackConversion(req, res, next) {
  const id = req.query.progressId
  if (req.method !== 'POST' || typeof id !== 'string' || !/^[a-f0-9]{32}$/.test(id) || active.has(id)) return next()
  const job = { event: { phase: 'checking' }, stream: null }
  active.set(id, job)
  req.reportProgress = (phase, current, total, fraction) => {
    job.event = { phase, current, total, fraction }
    if (job.stream?.writable && !job.stream.writableNeedDrain) {
      job.stream.write('data: ' + JSON.stringify(job.event) + '\n\n')
    }
  }
  res.once('close', () => {
    active.delete(id)
    // A normal end of the stream also triggers EventSource.onerror unless
    // the browser closes it first. The POST still owns success and failure.
    job.stream?.end('event: finished\ndata: {}\n\n')
    job.stream = null
  })
  next()
}

function streamProgress(req, res) {
  const job = active.get(req.params.id)
  res.set('Cache-Control', 'no-store, no-transform')
  if (!job || job.stream) return res.sendStatus(204)
  res.set({ 'Content-Type': 'text/event-stream', 'X-Accel-Buffering': 'no' })
  job.stream = res
  res.write('data: ' + JSON.stringify(job.event) + '\n\n')
  res.once('close', () => { job.stream = null })
}

module.exports = { trackConversion, streamProgress }
