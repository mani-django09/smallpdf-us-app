// Separate counters for test traffic. One row per account and feature.
const DAY = 86400000
const dailyLimit = 10
const isSandbox = key => key.key_prefix?.startsWith('sk_test_') === true

async function init(db) {
  await db.dbRun(`CREATE TABLE IF NOT EXISTS api_test_limits (
    user_id INTEGER NOT NULL, feature TEXT NOT NULL, reset_at INTEGER NOT NULL,
    used INTEGER NOT NULL, PRIMARY KEY(user_id,feature))`)
}

async function claim(db, user, feature, now = Date.now()) {
  const sandbox = feature === 'sandbox'
  const reset = sandbox ? (Math.floor(now / DAY) + 1) * DAY : now + 30000
  const result = await db.dbRun(`INSERT INTO api_test_limits VALUES(?,?,?,1)
    ON CONFLICT(user_id,feature) DO UPDATE SET
      used=CASE WHEN reset_at<=? THEN 1 ELSE used+1 END,
      reset_at=CASE WHEN reset_at<=? THEN excluded.reset_at ELSE reset_at END
    WHERE reset_at<=? OR used<?`, [user, feature, reset, now, now, now, sandbox ? dailyLimit : 1])
  return !!result.changes
}

async function sandboxAuth(db, req, res, next) {
  res.set('X-API-Billing', 'sandbox')
  res.set('X-Credit-Cost', '0')
  const queued = req.route.path.startsWith('/batches/') || req.query.async === 'true'
  if (req.method !== 'POST' || (queued && req.query.sandbox_jobs !== 'true') || (!queued && req.query.webhook === 'true')) {
    return res.status(400).json({ code: 'SANDBOX_SYNC_ONLY', error: 'Use sandbox_jobs=true for async or batch tests. Webhooks require a job.' })
  }
  if (!await claim(db, req.user.id, 'sandbox')) {
    res.set('Retry-After', String(Math.ceil((DAY - Date.now() % DAY) / 1000)))
    return res.status(429).json({ code: 'SANDBOX_LIMIT', error: 'Daily sandbox limit reached. Resets at midnight UTC.' })
  }
  req.sandbox = true
  if (queued) req.apiQuota = { period: 'sandbox' }
  req.meterUsage = async () => {}
  next()
}

const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i
const environment = "CASE WHEN k.key_prefix GLOB 'sk_test_*' THEN 'sandbox' ELSE 'live' END"

async function logs(db, user, q, now = Date.now()) {
  const where = ['r.user_id=?', 'r.finished_at BETWEEN ? AND ?']
  const params = [user, now - 90 * DAY, now]
  const add = (condition, ...values) => { where.push(condition); params.push(...values) }
  const invalid = () => { throw new RangeError('Invalid request log filter.') }
  for (const field of ['from', 'to']) {
    if (!q[field]) continue
    const date = Date.parse(q[field] + 'T00:00:00Z')
    if (!Number.isFinite(date) || new Date(date).toISOString().slice(0, 10) !== q[field]) invalid()
    if (field === 'from') add('r.finished_at>=?', date)
    else add('r.finished_at<?', date + DAY)
  }
  if (q.from && q.to && q.from > q.to) invalid()
  if (q.environment) {
    if (!['sandbox','live'].includes(q.environment)) invalid()
    add(environment + '=?', q.environment)
  }
  if (q.request) {
    if (typeof q.request !== 'string' || !uuid.test(q.request)) invalid()
    add('r.request_id=?', q.request.toLowerCase())
  }
  if (q.endpoint) {
    if (typeof q.endpoint !== 'string' || !/^\/[a-z0-9/:_-]{1,80}$/i.test(q.endpoint)) invalid()
    add('r.endpoint=?', q.endpoint)
  }
  if (q.status === 'ok') add('r.status BETWEEN 200 AND 299')
  else if (q.status === 'error') add('r.status NOT BETWEEN 200 AND 299')
  else if (q.status) {
    if (!/^[1-5]\d\d$/.test(q.status)) invalid()
    add('r.status=?', Number(q.status))
  }
  for (const [field, condition] of [['key','r.key_id=?'], ['minMs','r.duration_ms>=?']]) {
    if (!q[field]) continue
    if (!/^\d{1,15}$/.test(q[field])) invalid()
    add(condition, Number(q[field]))
  }
  if (q.before) {
    const cursor = /^(\d{1,15}):(\d{1,15})$/.exec(q.before)
    if (!cursor) invalid()
    add('(r.finished_at,r.id)<(?,?)', Number(cursor[1]), Number(cursor[2]))
  }
  const rows = await db.dbAll(`SELECT r.id,r.finished_at,r.request_id,r.endpoint,r.status,r.error_code,
    r.duration_ms,r.key_id,${environment} AS environment
    FROM api_requests r LEFT JOIN api_keys k ON k.id=r.key_id AND k.user_id=r.user_id
    WHERE ${where.join(' AND ')} ORDER BY r.finished_at DESC,r.id DESC LIMIT 51`, params)
  const counter = await db.dbGet("SELECT used FROM api_test_limits WHERE user_id=? AND feature='sandbox' AND reset_at>?", [user, now])
  const sandbox = { limit: dailyLimit, remaining: Math.max(0, dailyLimit - (counter?.used || 0)) }
  const last = rows[49]
  return { sandbox, rows: rows.slice(0,50), next: rows.length > 50 ? last.finished_at + ':' + last.id : null }
}

module.exports = { init, isSandbox, sandboxAuth, claim, logs }
