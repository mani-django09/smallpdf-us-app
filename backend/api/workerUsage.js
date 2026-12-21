const { dbRun, dbAll } = require('../database')
const hour = 3600000

async function init() {
  await dbRun(`CREATE TABLE IF NOT EXISTS api_worker_hours (
    bucket INTEGER, endpoint TEXT, runs INTEGER, failures INTEGER, elapsed_ms INTEGER,
    max_ms INTEGER, input_bytes INTEGER, PRIMARY KEY(bucket,endpoint))`)
  const prune = () => dbRun('DELETE FROM api_worker_hours WHERE bucket<?', [Date.now() - 91 * 24 * hour])
    .catch(err => console.error('[api workload]', err.code))
  await prune()
  setInterval(prune, 24 * hour).unref()
}

// Timed inside the queue, once per conversion or batch item, including failed work.
// A workflow occupies one slot even when it invokes multiple underlying handlers.
function measure(endpoint, handler) {
  return async (req, res, next) => {
    const start = performance.now()
    const input = (req.file ? [req.file] : req.files || []).reduce((n, f) => n + (f.size || 0), 0)
    let failed = 1
    try {
      const result = await handler(req, res, next)
      failed = Number(res.statusCode >= 400)
      return result
    } finally {
      const ms = Math.max(1, Math.round(performance.now() - start))
      dbRun(`INSERT INTO api_worker_hours VALUES(?,?,1,?,?,?,?)
        ON CONFLICT(bucket,endpoint) DO UPDATE SET runs=runs+1, failures=failures+excluded.failures,
        elapsed_ms=elapsed_ms+excluded.elapsed_ms,max_ms=MAX(max_ms,excluded.max_ms),input_bytes=input_bytes+excluded.input_bytes`,
      [Math.floor(Date.now() / hour) * hour, endpoint, failed, ms, ms, input])
        .catch(err => console.error('[api workload]', err.code))
    }
  }
}

async function report(days) {
  const since = (Math.floor(Date.now() / (24 * hour)) - days + 1) * 24 * hour
  const rows = await dbAll(`SELECT endpoint,SUM(runs) runs,SUM(failures) failures,SUM(elapsed_ms) ms,
    MAX(max_ms) peak,SUM(input_bytes) bytes FROM api_worker_hours WHERE bucket>=?
    GROUP BY endpoint ORDER BY ms DESC`, [since])
  const queue = require('../middleware/conversionQueue').conversionQueue.stats()
  return { rows, since, days, queue, rss: process.memoryUsage().rss, uptime: Math.floor(process.uptime()) }
}

module.exports = { init, measure, report }
