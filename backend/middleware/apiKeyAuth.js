// middleware/apiKeyAuth.js
// Authenticates /api/v1/* requests via an "X-API-Key" header (or Bearer token).
// Loads the owning user, enforces the monthly quota for their plan, meters usage,
// and sets req.user + quota headers. Used instead of JWT for the developer API.

const db = require('../database')
const { dbGet } = db
const tools = require('../api/developerTools')
const { getEffectivePlan } = require('./authMiddleware')
const { trackRequest } = require('../api/requestAnalytics')
const { quotaForPlan, currentPeriod, findKeyRecord, touchKey } = require('../api/apiKeys')

function extractKey(req) {
  const h = req.headers['x-api-key']
  if (h && typeof h === 'string') {
    // Some gateways (Zyla's file tester) merge a placeholder and the real key
    // into one comma-separated header ("YOUR_API_KEY, sk_live_..."): use the sk_ one.
    if (h.includes(',')) {
      const real = h.split(',').map((s) => s.trim()).find((s) => s.startsWith('sk_'))
      if (real) return real
    }
    return h.trim()
  }
  const auth = req.headers.authorization
  if (auth && auth.startsWith('Bearer ')) {
    const t = auth.slice(7).trim()
    if (t.startsWith('sk_')) return t   // only treat sk_ tokens as API keys
  }
  return null
}

async function authenticate(req, res, next, readJob) {
  const started = performance.now()
  try {
    // ── RapidAPI gateway ──────────────────────────────────────────────────
    // When listed on RapidAPI, requests arrive through their proxy carrying a
    // secret header. RapidAPI authenticates the developer and enforces the
    // plan/quota on its side, so we trust the proxy secret and skip our own
    // key check + metering for these calls.
    const rapidSecret = process.env.RAPIDAPI_PROXY_SECRET
    const playground = res.locals.playground
    if (!readJob && !req.savedWorkflowId && !playground && rapidSecret && req.headers['x-rapidapi-proxy-secret'] === rapidSecret) {
      req.user = { id: null, plan: 'rapidapi', via: 'rapidapi' }
      req.meterUsage = async () => {}
      return next()
    }

    const rawKey = playground ? null : extractKey(req)
    if (!playground && !rawKey) {
      return res.status(401).json({ error: 'Missing API key. Pass it in the "X-API-Key" header.', code: 'NO_API_KEY' })
    }

    const record = playground
      ? await dbGet('SELECT id,user_id,quota_override,blocked,key_prefix,allowed_operations FROM api_keys WHERE id=? AND user_id=? AND revoked=0',
        [playground.keyId, playground.userId])
      : await findKeyRecord(rawKey)
    if (!record) {
      if (playground) return res.status(404).json({ error: 'Select an active API key.', code: 'KEY_UNAVAILABLE' })
      // Diagnose marketplace gateways that mangle the header: log only a short,
      // non-secret prefix and the length, never the key itself.
      console.warn(`[apiKeyAuth] bad key prefix=${rawKey.slice(0, 12)} len=${rawKey.length} ua=${req.headers['user-agent'] || '-'}`)
      return res.status(401).json({ error: 'Invalid or revoked API key.', code: 'BAD_API_KEY' })
    }

    if (!readJob) trackRequest(res, record.user_id, record.id, req.route.path, started)
    if (record.blocked) return res.status(403).json({ error: 'API key blocked by administrator.', code: 'KEY_BLOCKED' })
    const user = await dbGet(
      'SELECT id, email, name, plan, plan_expires_at, is_banned FROM users WHERE id = ?',
      [record.user_id]
    )
    if (!user) return res.status(401).json({ error: 'Account not found.', code: 'NO_USER' })
    if (user.is_banned) return res.status(403).json({ error: 'Account suspended.', code: 'BANNED' })

    if (req.query.webhook_id !== undefined && req.query.webhook !== 'true') {
      return res.status(400).json({ code: 'BAD_INPUT', error: 'Use webhook=true when selecting a receiver.' })
    }
    if ((req.savedWorkflowId || req.query.webhook_id !== undefined) &&
        await dbGet('SELECT 1 FROM org_keys WHERE key_id=?', [record.id])) {
      return res.status(403).json({ code: 'OPERATION_DENIED', error: 'Use a personal key for saved workflows and named receivers.' })
    }
    if (req.savedWorkflowId) {
      const saved = await require('../api/savedWorkflows').get(db, record.user_id, req.savedWorkflowId)
      if (!saved) return res.status(404).json({ code: 'WORKFLOW_NOT_FOUND', error: 'Saved workflow unavailable.' })
      if (req.query.steps !== undefined || (req.query.revision !== undefined && req.query.revision !== String(saved.revision))) {
        return res.status(409).json({ code: 'WORKFLOW_CHANGED', error: 'Check the revision and omit steps on a saved run.' })
      }
      req.workflow = saved
    }
    if (!readJob && record.allowed_operations != null) {
      const allowed = new Set(JSON.parse(record.allowed_operations))
      const requested = req.workflow?.steps || [req.params.operation || req.route.path.slice(1)]
      if (!requested.every(op => allowed.has(op))) {
        return res.status(403).json({ code: 'OPERATION_DENIED', error: 'This key does not allow every requested operation.' })
      }
    }
    if (tools.isSandbox(record)) {
      req.user = { id: user.id, plan: 'free' }
      req.apiKeyId = record.id
      if (readJob) {
        res.set('X-API-Billing', 'sandbox')
        return next()
      }
      return await tools.sandboxAuth(db, req, res, () => { touchKey(record.id); next() })
    }
    if (req.query.sandbox_jobs === 'true') {
      return res.status(400).json({ code: 'SANDBOX_KEY_REQUIRED', error: 'Use a sandbox key for sandbox jobs.' })
    }
    if (readJob) {
      req.user = { id: user.id }
      req.apiKeyId = record.id
      return next()
    }
    if (req.query.webhook === 'true' && req.query.async !== 'true' && !req.route.path.startsWith('/batches/')) {
      return res.status(400).json({ error: 'Webhooks require async=true', code: 'BAD_INPUT' })
    }
    const plan = getEffectivePlan(user)
    const quota = record.quota_override > 0 ? record.quota_override : quotaForPlan(plan)
    req.user = { id: user.id, email: user.email, name: user.name, plan }
    req.apiKeyId = record.id
    if (!await require('../api/credits').authorize(req, res, quota, currentPeriod())) return
    touchKey(record.id)
    next()
  } catch (err) {
    console.error('[apiKeyAuth] error:', err.message)
    res.status(500).json({ error: 'Internal authentication error.', code: 'AUTH_ERROR' })
  }
}

const apiKeyAuth = (req, res, next) => authenticate(req, res, next, false)
const apiJobAuth = (req, res, next) => authenticate(req, res, next, true)
module.exports = { apiKeyAuth, apiJobAuth }
