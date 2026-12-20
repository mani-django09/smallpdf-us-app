// Minute samples contain service states only. Never export traffic, account or file identifiers.
const minute = 60000
const day = 1440 * minute
const startDay = now => Math.floor(now / day) * day
const states = ['idle', 'operational', 'degraded', 'outage']
const worst = values => states[Math.max(...values.map(v => states.indexOf(v)))]
const services = ['api', 'database', 'queue', 'conversions', 'jobs', 'webhooks']

function classify(latency, queue, signals) {
  const missing = queue.engine === 'bullmq' && (!queue.redis || !queue.workers)
  const full = queue.waiting >= queue.capacity && queue.running >= queue.concurrency
  const checks = {
    api: latency == null ? 'outage' : latency > 1500 ? 'degraded' : 'operational',
    database: signals ? 'operational' : 'outage',
    queue: missing ? 'outage' : full || (queue.waiting && queue.waiting >= 0.8 * queue.capacity) ? 'degraded' : 'operational',
    conversions: 'idle', jobs: 'idle', webhooks: 'idle',
  }
  if (signals) {
    const { total, failed, stalled, overdue } = signals
    if (total >= 5) checks.conversions = failed === total ? 'outage' : failed / total >= 0.1 ? 'degraded' : 'operational'
    checks.jobs = stalled ? 'degraded' : 'operational'
    checks.webhooks = overdue ? 'degraded' : 'operational'
  }
  return checks
}

async function inspect(db, now) {
  // Ignore client errors. An overdue delivery is a dispatcher backlog, not a receiver failure.
  return db.dbGet(`SELECT COUNT(*) AS total, COALESCE(SUM(status >= 500),0) AS failed,
    EXISTS(SELECT 1 FROM api_jobs WHERE finished_at IS NULL AND created_at < ?) AS stalled,
    (EXISTS(SELECT 1 FROM api_jobs WHERE next_attempt < ?) OR
     EXISTS(SELECT 1 FROM api_batches WHERE next_attempt < ?)) AS overdue
    FROM api_requests WHERE finished_at BETWEEN ? AND ? AND (status BETWEEN 200 AND 299 OR status >= 500)
    AND NOT EXISTS (SELECT 1 FROM api_keys k WHERE k.id=api_requests.key_id AND k.key_prefix GLOB 'sk_test_*')`,
  [now - 15 * minute, now - 2 * minute, now - 2 * minute, now - 5 * minute, now])
}

async function probe(url) {
  const start = performance.now()
  try {
    const response = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(5000) })
    const spec = await response.json()
    if (response.ok && spec.paths?.['/merge']?.post) return Math.round(performance.now() - start)
  } catch { /* An unreachable or invalid response is a failed check. */ }
  return null
}

function summary(samples, now) {
  const start = startDay(now) - 29 * day
  const daily = Array.from({ length: 30 }, (_, i) => ({
    date: new Date(start + i * day).toISOString().slice(0, 10),
    checks: 0, degraded: 0, outages: 0,
  }))
  const incidents = []
  let current, previous, count = 0, outages = 0
  for (const row of samples) {
    if (row.at < start || row.at > now) continue
    const d = daily[Math.floor((row.at - start) / day)]
    d.checks++
    count++
    if (row.status === 'outage') { outages++; d.outages++ }
    if (row.status === 'degraded') d.degraded++
    if (current && row.at - previous.at > 2 * minute) {
      current.interrupted = true
      current = null
    }
    if (row.status === 'operational') {
      if (current) current.resolved = row.at
      current = null
    } else {
      if (!current) {
        current = { started: row.at, status: row.status, affected: [], resolved: null }
        incidents.push(current)
      }
      current.last = row.at
      if (row.status === 'outage') current.status = row.status
      for (const key of services) {
        if (['degraded', 'outage'].includes(row.checks[key]) && !current.affected.includes(key)) current.affected.push(key)
      }
    }
    previous = row
  }
  return {
    status: previous?.status || 'unknown', checkedAt: previous?.at || null,
    latencyMs: previous?.latency ?? null, services: previous?.checks || {},
    uptime: count ? (count - outages) * 100 / count : null, checks: count,
    hourly: samples.filter(row => row.at > now - 60 * minute && row.at <= now)
      .map(row => ({ at: row.at, latency: row.latency })),
    daily, incidents: incidents.slice(-15).reverse(),
  }
}

async function register({ app, db, conversionQueue }) {
  await db.dbRun('CREATE TABLE IF NOT EXISTS api_status_samples (bucket INTEGER PRIMARY KEY, at INTEGER NOT NULL, status TEXT NOT NULL, latency INTEGER, checks TEXT NOT NULL)')
  await db.dbRun('CREATE INDEX IF NOT EXISTS api_jobs_pending ON api_jobs(created_at) WHERE finished_at IS NULL')
  const since = startDay(Date.now()) - 29 * day
  const history = await db.dbAll('SELECT * FROM api_status_samples WHERE bucket>=? ORDER BY bucket', [since / minute])
  const samples = history.map(row => ({ ...row, checks: JSON.parse(row.checks) }))
  let latest = summary(samples, Date.now())
  function snapshot() {
    if (!latest.checkedAt || Date.now() - latest.checkedAt > 2 * minute) {
      return { ...latest, status: 'unknown', services: {}, latencyMs: null }
    }
    return latest
  }
  app.get('/api/status', (req, res) => res.set('Cache-Control', 'no-store').json(snapshot()))
  app.get('/api/status/ready', (req, res) => {
    const { status, checkedAt } = snapshot()
    res.set('Cache-Control', 'no-store').status(['operational','degraded'].includes(status) ? 200 : 503).json({ status, checkedAt })
  })

  return function start(server) {
    const { address, port } = server.address()
    const host = address === '0.0.0.0' ? '127.0.0.1' : address === '::' ? '[::1]' : address.includes(':') ? '[' + address + ']' : address
    let timer
    const tick = async () => {
      try {
        const latency = await probe('http://' + host + ':' + port + '/api/v1/openapi.json')
        const at = Date.now()
        const bucket = Math.floor(at / minute)
        const signals = await inspect(db, at).catch(() => null)
        const checks = classify(latency, conversionQueue.stats(), signals)
        const row = { at, bucket, latency, checks, status: worst(Object.values(checks)) }
        const first = (startDay(at) - 29 * day) / minute
        try {
          await db.dbRun('INSERT OR REPLACE INTO api_status_samples(bucket,at,status,latency,checks) VALUES(?,?,?,?,?)',
            [bucket, at, row.status, latency, JSON.stringify(checks)])
          await db.dbRun('DELETE FROM api_status_samples WHERE bucket<?', [first])
        } catch (err) {
          console.error('[status] storage unavailable', err.code)
          checks.database = row.status = 'outage'
        }
        if (samples.at(-1)?.bucket === bucket) samples.pop()
        if (samples[0]?.bucket < first) {
          const keep = samples.findIndex(r => r.bucket >= first)
          samples.splice(0, keep < 0 ? samples.length : keep)
        }
        samples.push(row)
        latest = summary(samples, at)
      } catch (err) {
        console.error('[status] sample failed', err.code)
      } finally {
        if (server.listening) timer = setTimeout(tick, minute - Date.now() % minute + 1000).unref()
      }
    }
    server.once('close', () => clearTimeout(timer))
    tick()
  }
}

module.exports = { register, summary, classify, inspect, probe }
