const { dbRun, dbAll } = require('../database')

const DAY = 86400000

async function initAnalytics() {
  await dbRun(`CREATE TABLE IF NOT EXISTS api_requests (
    id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL, key_id INTEGER NOT NULL,
    endpoint TEXT NOT NULL, status INTEGER NOT NULL,
    duration_ms INTEGER NOT NULL, finished_at INTEGER NOT NULL
  )`)
  const columns = await dbAll('PRAGMA table_info(api_requests)')
  for (const name of ['request_id', 'error_code']) {
    if (columns.some(column => column.name === name)) continue
    try {
      await dbRun('ALTER TABLE api_requests ADD COLUMN ' + name + ' TEXT')
    } catch (error) {
      if (!/duplicate column name/i.test(error.message)) throw error
    }
  }
  await dbRun('CREATE INDEX IF NOT EXISTS api_requests_lookup ON api_requests(user_id, request_id)')
  await dbRun('CREATE INDEX IF NOT EXISTS api_requests_account ON api_requests(user_id, finished_at)')
  await dbRun('CREATE INDEX IF NOT EXISTS api_requests_expiry ON api_requests(finished_at)')
  const purge = () => dbRun('DELETE FROM api_requests WHERE finished_at < ?', [Date.now() - 90 * DAY])
    .catch(err => console.error('[api analytics] cleanup', err.code))
  await purge()
  setInterval(purge, 3600000).unref()
}

// Attach on the HTTP server only. Never store raw URLs, headers, inputs or responses.
function trackRequest(res, userId, keyId, endpoint, started) {
  const requestId = require('node:crypto').randomUUID()
  res.set('X-Request-Id', requestId)
  let errorCode = null
  const json = res.json
  res.json = function (body) {
    if (this.statusCode >= 400 && body && typeof body === 'object') {
      errorCode = typeof body.code === 'string' ? body.code : null
      return json.call(this, { ...body, request_id: requestId })
    }
    return json.call(this, body)
  }
  function save() {
    res.off('finish', save)
    res.off('close', save)
    if (res.locals?.asyncAccepted) return
    const status = res.writableFinished ? res.statusCode : 499
    dbRun(`INSERT INTO api_requests(user_id,key_id,endpoint,status,duration_ms,finished_at,request_id,error_code)
      VALUES (?,?,?,?,?,?,?,?)`, [userId, keyId, endpoint, status, Math.round(performance.now() - started), Date.now(), requestId, errorCode])
      .catch(err => console.error('[api analytics] write', err.code))
  }
  res.once('finish', save)
  res.once('close', save)
  if (res.destroyed) save()
}

async function report(userId, days) {
  const now = Date.now()
  const start = (Math.floor(now / DAY) - days + 1) * DAY
  const params = [userId, start, now]
  const where = `WHERE user_id = ? AND finished_at BETWEEN ? AND ?
    AND NOT EXISTS(SELECT 1 FROM api_keys k WHERE k.id=api_requests.key_id AND k.key_prefix GLOB 'sk_test_*')`
  const groups = await dbAll(`SELECT finished_at / ${DAY} AS day, key_id, endpoint,
    COUNT(*) AS total, SUM(status BETWEEN 200 AND 299) AS ok, SUM(duration_ms) AS elapsed
    FROM api_requests ${where} GROUP BY day, key_id, endpoint`, params)
  const recent = await dbAll(`SELECT id, request_id, error_code, finished_at, key_id, endpoint, status, duration_ms
    FROM api_requests ${where} ORDER BY finished_at DESC, id DESC LIMIT 50`, params)
  const daily = Array.from({ length: days }, (_, i) => ({
    date: new Date(start + i * DAY).toISOString().slice(0, 10), total: 0, ok: 0
  }))
  const endpoints = new Map()
  const keys = new Map()
  let total = 0, ok = 0, elapsed = 0
  for (const row of groups) {
    const day = daily[row.day - start / DAY]
    day.total += row.total
    day.ok += row.ok
    total += row.total
    ok += row.ok
    elapsed += row.elapsed
    for (const [map, name] of [[endpoints, row.endpoint], [keys, row.key_id]]) {
      const item = map.get(name) || { name, total: 0, ok: 0 }
      item.total += row.total
      item.ok += row.ok
      map.set(name, item)
    }
  }
  const ranked = map => Array.from(map.values()).sort((a, b) => b.total - a.total)
  return { now, daily, total, ok, averageMs: total ? Math.round(elapsed / total) : null,
    endpoints: ranked(endpoints), keys: ranked(keys), recent }
}

// Loaded on demand, instead of sorting 90 days of latency data on every dashboard refresh.
async function advanced(user, days) {
  const now = Date.now()
  const params = [user, (Math.floor(now / DAY) - days + 1) * DAY, now]
  const where = `WHERE r.user_id=? AND r.finished_at BETWEEN ? AND ?
    AND NOT EXISTS(SELECT 1 FROM api_keys k WHERE k.id=r.key_id AND k.key_prefix GLOB 'sk_test_*')`
  const latency = await dbAll(`WITH samples AS (
    SELECT endpoint,duration_ms,ROW_NUMBER() OVER(PARTITION BY endpoint ORDER BY duration_ms) AS pos,
      COUNT(*) OVER(PARTITION BY endpoint) AS n FROM api_requests r ${where} AND r.status BETWEEN 200 AND 299)
    SELECT endpoint,n AS total,
      MIN(CASE WHEN pos*100>=50*n THEN duration_ms END) AS p50,
      MIN(CASE WHEN pos*100>=95*n THEN duration_ms END) AS p95,
      MIN(CASE WHEN pos*100>=99*n THEN duration_ms END) AS p99
    FROM samples GROUP BY endpoint,n ORDER BY total DESC`, params)
  const errors = await dbAll(`SELECT status, error_code, COUNT(*) AS total FROM api_requests r ${where}
    AND status>=400 GROUP BY status,error_code ORDER BY total DESC LIMIT 10`, params)
  const hours = await dbAll(`SELECT (finished_at/3600000)%24 AS hour,COUNT(*) AS total FROM api_requests r ${where}
    GROUP BY hour ORDER BY total DESC,hour`, params)
  return { days, latency, errors, hours }
}

module.exports = { initAnalytics, trackRequest, report, advanced }
