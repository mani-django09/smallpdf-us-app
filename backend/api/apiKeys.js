// api/apiKeys.js
// Developer API keys + monthly usage metering for the paid PDF API.
//
// Keys are shown to the user ONCE at creation; we store only a SHA-256 hash
// (like Stripe/GitHub). Lookups hash the incoming key and match. A short,
// non-secret prefix is stored for display ("sk_live_ab12…").
//
// Monthly plan by default. Prepaid keys are metered by credits.js.

const express = require('express')
const crypto = require('crypto')
const db = require('../database')
const { dbRun, dbGet, dbAll } = db
const tools = require('./developerTools')
const { requireAuth } = require('../middleware/authMiddleware')
const { initAnalytics, report } = require('./requestAnalytics')

const { quotaForPlan, PLAN_QUOTAS } = require('./apiAllowance')

function currentPeriod() {
  const d = new Date()
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`
}

function hashKey(key) {
  return crypto.createHash('sha256').update(key).digest('hex')
}

// ── Schema ────────────────────────────────────────────────────────────────
async function initApiTables() {
  await initAnalytics()
  await tools.init(db)
  await dbRun(`
    CREATE TABLE IF NOT EXISTS api_keys (
      id          INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id     INTEGER NOT NULL,
      name        TEXT,
      key_hash    TEXT UNIQUE NOT NULL,
      key_prefix  TEXT NOT NULL,
      revoked     INTEGER DEFAULT 0,
      created_at  DATETIME DEFAULT CURRENT_TIMESTAMP,
      last_used_at DATETIME,
      quota_override INTEGER,
      blocked INTEGER NOT NULL DEFAULT 0
    )
  `)
  await dbRun(`
    CREATE TABLE IF NOT EXISTS api_usage (
      user_id INTEGER NOT NULL,
      period  TEXT NOT NULL,
      count   INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (user_id, period)
    )
  `)
  await dbRun('CREATE INDEX IF NOT EXISTS idx_api_keys_user ON api_keys(user_id)')
  await dbRun('CREATE INDEX IF NOT EXISTS idx_api_keys_hash ON api_keys(key_hash)')
  const columns = await dbAll('PRAGMA table_info(api_keys)')
  if (!columns.some(column => column.name === 'allowed_operations')) {
    try {
      await dbRun('ALTER TABLE api_keys ADD COLUMN allowed_operations TEXT')
    } catch (err) {
      if (!/duplicate column name/i.test(err.message)) throw err
    }
  }
  if (!columns.some(column => column.name === 'blocked')) {
    try {
      await dbRun('ALTER TABLE api_keys ADD COLUMN blocked INTEGER NOT NULL DEFAULT 0')
    } catch (err) {
      if (!/duplicate column name/i.test(err.message)) throw err
    }
  }
  if (!columns.some(column => column.name === 'quota_override')) {
    try {
      await dbRun('ALTER TABLE api_keys ADD COLUMN quota_override INTEGER')
    } catch (err) {
      if (!/duplicate column name/i.test(err.message)) throw err
    }
  }
}

// ── Usage helpers (used by apiKeyAuth) ──────────────────────────────────────
async function getUsage(userId, period = currentPeriod()) {
  const row = await dbGet('SELECT count FROM api_usage WHERE user_id = ? AND period = ?', [userId, period])
  return row ? row.count : 0
}

async function findKeyRecord(rawKey) {
  return dbGet(`SELECT k.* FROM api_keys k WHERE key_hash=? AND revoked=0
    AND NOT EXISTS(SELECT 1 FROM org_key_context t WHERE t.key_id=k.id AND NOT EXISTS(
      SELECT 1 FROM org_members m JOIN users u ON u.id=m.user
      WHERE m.org=t.org AND m.user=t.member AND u.is_banned=0 AND m.role IN ('owner','admin','developer')))`, [hashKey(rawKey)])
}

async function touchKey(id) {
  dbRun('UPDATE api_keys SET last_used_at = CURRENT_TIMESTAMP WHERE id = ?', [id]).catch(() => {})
}

// ── Management router (JWT-authed dashboard) ────────────────────────────────
const router = express.Router()

router.get('/requests', requireAuth, async (req, res) => {
  res.set('Cache-Control', 'private, no-store')
  try {
    res.json(await tools.logs(db, req.user.id, req.query))
  } catch (err) {
    if (err instanceof RangeError) return res.status(400).json({ error: 'Check filters and date range.' })
    res.status(500).json({ error: 'Could not load request history.' })
  }
})

router.get('/requests/:id', requireAuth, async (req, res) => {
  res.set('Cache-Control', 'private, no-store')
  if (!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(req.params.id)) {
    return res.status(400).json({ error: 'Enter a complete request ID.' })
  }
  try {
    const rows = await dbAll(`SELECT request_id, endpoint, status, error_code, finished_at, duration_ms
      FROM api_requests WHERE user_id=? AND request_id=? AND finished_at>=? ORDER BY finished_at, id`,
      [req.user.id, req.params.id.toLowerCase(), Date.now() - 90 * 86400000])
    if (!rows.length) return res.status(404).json({ error: 'No completed request found in your 90-day history.' })
    res.json({ rows })
  } catch {
    res.status(500).json({ error: 'Could not search request history.' })
  }
})

router.get('/analytics/advanced', requireAuth, async (req, res) => {
  res.set('Cache-Control', 'private, no-store')
  const days = Number(req.query.days ?? 7)
  if (![7, 30, 90].includes(days)) return res.status(400).json({ error: 'Choose 7, 30 or 90 days' })
  try { res.json(await require('./requestAnalytics').advanced(req.user.id, days)) }
  catch { res.status(500).json({ error: 'Could not load performance metrics.' }) }
})

router.get('/analytics', requireAuth, async (req, res) => {
  res.set('Cache-Control', 'private, no-store')
  const days = Number(req.query.days ?? 7)
  if (![7, 30, 90].includes(days)) return res.status(400).json({ error: 'Choose 7, 30 or 90 days' })
  try {
    const period = currentPeriod()
    const data = await report(req.user.id, days)
    const used = await getUsage(req.user.id, period)
    const plan = req.user.plan || 'free'
    res.json({ ...data, usage: { period, used, plan, quota: quotaForPlan(plan) } })
  } catch (err) {
    console.error('[api analytics] read', err.code)
    res.status(500).json({ error: 'Could not load analytics' })
  }
})

// List the user's keys (never returns the secret — only prefix).
router.get('/', requireAuth, async (req, res) => {
  try {
    const keys = await dbAll(
      'SELECT id, name, key_prefix, revoked, blocked, quota_override, created_at, last_used_at, allowed_operations FROM api_keys WHERE user_id = ? AND id NOT IN (SELECT key_id FROM org_keys) ORDER BY created_at DESC',
      [req.user.id]
    )
    const plan = req.user.plan || 'free'
    const period = currentPeriod()
    const used = await getUsage(req.user.id, period)
    res.json({
      success: true,
      keys: keys.map(({ allowed_operations, ...key }) => ({ ...key, allowedOperations: JSON.parse(allowed_operations), environment: tools.isSandbox(key) ? 'sandbox' : 'live' })),
      usage: { used, quota: quotaForPlan(plan), period, plan },
    })
  } catch (err) {
    console.error('[apiKeys] list error:', err.message)
    res.status(500).json({ success: false, error: 'Could not load API keys' })
  }
})

const rates = require('./creditRates')
function validOperations(list) {
  return list === null || (Array.isArray(list) && list.length > 0 && list.length <= Object.keys(rates).length &&
    new Set(list).size === list.length && list.every(op => typeof op === 'string' && Object.hasOwn(rates, '/' + op)))
}

router.put('/:id/permissions', requireAuth, async (req, res) => {
  const list = req.body?.allowedOperations
  if (!validOperations(list)) return res.status(400).json({ error: 'Choose at least one valid operation or allow all.' })
  try {
    const result = await dbRun('UPDATE api_keys SET allowed_operations=? WHERE id=? AND user_id=? AND revoked=0 AND id NOT IN (SELECT key_id FROM org_keys)',
      [list && JSON.stringify(list), req.params.id, req.user.id])
    if (!result.changes) return res.status(404).json({ error: 'Active key not found.' })
    res.json({ success: true, allowedOperations: list })
  } catch {
    res.status(500).json({ error: 'Could not update permissions.' })
  }
})

// Create a new key — returns the full secret exactly once.
router.post('/', requireAuth, async (req, res) => {
  try {
    const environment = req.body?.environment ?? 'live'
    const list = req.body?.allowedOperations ?? null
    if (!validOperations(list)) return res.status(400).json({ error: 'Choose at least one valid operation or allow all.' })
    if (!['live', 'sandbox'].includes(environment)) return res.status(400).json({ error: 'Invalid environment' })
    const sandbox = environment === 'sandbox'
    const limit = sandbox ? 3 : 10
    const name = (req.body?.name || 'Default').toString().slice(0, 60)
    const rawKey = (sandbox ? 'sk_test_' : 'sk_live_') + crypto.randomBytes(24).toString('hex')
    const prefix = rawKey.slice(0, 16) + '…'

    const created = await dbRun(
      `INSERT INTO api_keys (user_id, name, key_hash, key_prefix, allowed_operations)
       SELECT ?,?,?,?,? WHERE (SELECT count(*) FROM api_keys WHERE user_id=? AND revoked=0
       AND id NOT IN (SELECT key_id FROM org_keys) AND (key_prefix GLOB 'sk_test_*')=?) < ?`,
      [req.user.id, name, hashKey(rawKey), prefix, list && JSON.stringify(list), req.user.id, Number(sandbox), limit]
    )
    if (!created.changes) return res.status(400).json({ success: false, error: `Key limit reached (max ${limit} active ${environment} keys). Revoke one first.` })
    res.set('Cache-Control', 'private, no-store')
    res.json({ success: true, environment, key: rawKey, id: created.id, name, note: 'Store this key now - it will not be shown again.' })
  } catch (err) {
    console.error('[apiKeys] create error:', err.message)
    res.status(500).json({ success: false, error: 'Could not create API key' })
  }
})

// Revoke a key the user owns.
router.delete('/:id', requireAuth, async (req, res) => {
  try {
    const row = await dbGet('SELECT id FROM api_keys WHERE id = ? AND user_id = ? AND id NOT IN (SELECT key_id FROM org_keys)', [req.params.id, req.user.id])
    if (!row) return res.status(404).json({ success: false, error: 'Key not found' })
    await dbRun('UPDATE api_keys SET revoked = 1 WHERE id = ?', [row.id])
    res.json({ success: true })
  } catch (err) {
    console.error('[apiKeys] revoke error:', err.message)
    res.status(500).json({ success: false, error: 'Could not revoke key' })
  }
})

module.exports = {
  router,
  initApiTables,
  quotaForPlan,
  currentPeriod,
  getUsage,
  findKeyRecord,
  touchKey,
  PLAN_QUOTAS,
}
