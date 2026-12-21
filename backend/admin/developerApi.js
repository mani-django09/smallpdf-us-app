const router = require('express').Router()
const { dbGet, dbRun, dbAll } = require('../database')
const { currentPeriod, getUsage, quotaForPlan } = require('../api/apiKeys')
const { getEffectivePlan } = require('../middleware/authMiddleware')
const { wallet } = require('../api/credits')

const size = 20
const customer = `(EXISTS(SELECT 1 FROM api_keys WHERE user_id=u.id)
  OR EXISTS(SELECT 1 FROM api_credit_orders WHERE user_id=u.id)
  OR EXISTS(SELECT 1 FROM api_subscriptions WHERE user_id=u.id)
  OR EXISTS(SELECT 1 FROM api_wallets WHERE user_id=u.id))`
const route = handler => async (req, res) => {
  res.set('Cache-Control', 'private, no-store')
  const page = Number(req.query.page ?? 1)
  if (!Number.isInteger(page) || page < 1 || page > 1000000) return res.status(400).json({ error: 'Invalid page' })
  try {
    await handler(req, res, (page - 1) * size)
  } catch (error) {
    console.error('[developer admin]', error.code)
    res.status(500).json({ error: 'Could not complete the operation. Check the audit log before retrying.' })
  }
}
const results = rows => ({ rows: rows.slice(0, size), more: rows.length > size })

router.get('/performance', route(async (req, res) => {
  const days = Number(req.query.days || 7)
  if (![1, 7, 30, 90].includes(days)) return res.status(400).json({ error: 'Invalid period' })
  res.json(await require('../api/workerUsage').report(days))
}))

router.get('/customers', route(async (req, res, offset) => {
  const search = String(req.query.q || '').trim().toLowerCase().slice(0, 120)
  const rows = await dbAll(`SELECT u.id,u.email,u.name,u.plan,u.plan_expires_at,u.is_banned,
    COALESCE(w.balance,0) AS balance, COALESCE(a.count,0) AS used,
    (SELECT COUNT(*) FROM api_keys WHERE user_id=u.id AND revoked=0 AND blocked=0) AS active,
    (SELECT COUNT(*) FROM api_keys WHERE user_id=u.id AND revoked=0 AND blocked=1) AS blocked
    FROM users u LEFT JOIN api_wallets w ON w.user_id=u.id
    LEFT JOIN api_usage a ON a.user_id=u.id AND a.period=?
    WHERE ${customer} AND (?='' OR u.id=? OR instr(lower(u.email),?) OR instr(lower(u.name),?)
      OR EXISTS(SELECT 1 FROM api_keys WHERE user_id=u.id AND instr(lower(key_prefix),?)))
    ORDER BY u.id DESC LIMIT ? OFFSET ?`, [currentPeriod(), search, search, search, search, search, size + 1, offset])
  for (const row of rows) row.plan = getEffectivePlan(row)
  res.json(results(rows))
}))

router.get('/customers/:id', route(async (req, res) => {
  const id = Number(req.params.id)
  const user = Number.isSafeInteger(id) && await dbGet(`SELECT id,email,name,plan,plan_expires_at,is_banned FROM users u WHERE id=? AND ${customer}`, [id])
  if (!user) return res.status(404).json({ error: 'Customer not found' })
  user.plan = getEffectivePlan(user)
  const keys = await dbAll(`SELECT id,name,key_prefix,blocked,revoked,quota_override,last_used_at,
    EXISTS(SELECT 1 FROM api_credit_keys WHERE key_id=k.id) AS prepaid
    FROM api_keys k WHERE user_id=? ORDER BY revoked,id DESC LIMIT 30`, [id])
  const period = currentPeriod()
  const ledger = await dbAll('SELECT id,kind,delta,endpoint,key_id,created_at FROM api_credit_ledger WHERE user_id=? ORDER BY id DESC LIMIT 15', [id])
  res.json({ user, keys, ledger, period, wallet: await wallet(id), used: await getUsage(id, period), quota: quotaForPlan(user.plan) })
}))

router.get('/payments', route(async (req, res, offset) => {
  const days = Number(req.query.days ?? 30)
  if (![0,7,30,90].includes(days)) return res.status(400).json({ error: 'Invalid period' })
  const since = days ? Date.now() - days * 86400000 : 0
  const currencies = await dbAll(`SELECT currency,COUNT(*) AS paid, COALESCE(SUM(amount),0) AS gross,
    COALESCE(SUM(refunded),0) AS refunds, COALESCE(SUM(amount-refunded),0) AS net
    FROM api_credit_orders WHERE paid_at>=? GROUP BY currency`, [since])
  const { currency, ...totals } = currencies.find(row => row.currency === 'INR') || { paid: 0, gross: 0, refunds: 0, net: 0 }
  const env = await dbGet('SELECT mode FROM api_checkout_environment WHERE id=1')
  const filter = req.query.filter || 'paid'
  const where = filter === 'pending' ? 'paid_at IS NULL AND o.created_at>=?' :
    filter === 'refunded' ? 'refunded>0 AND paid_at>=?' : 'paid_at>=?'
  const rows = await dbAll(`SELECT o.id,o.user_id,u.email,o.pack,o.credits,o.currency,o.amount,o.payment_id,o.paid_at,o.refunded,o.reversed,o.created_at
    FROM api_credit_orders o LEFT JOIN users u ON u.id=o.user_id
    WHERE ${where} ORDER BY COALESCE(o.paid_at,o.created_at) DESC,o.id DESC LIMIT ? OFFSET ?`, [since, size + 1, offset])
  const trend = await dbAll(`SELECT currency,strftime('%Y-%m',paid_at/1000,'unixepoch') AS month,
    COUNT(*) AS orders,COUNT(DISTINCT user_id) AS buyers,SUM(amount-refunded) AS net,
    SUM(CASE WHEN pack LIKE '%-monthly' OR pack LIKE '%-yearly' THEN amount-refunded ELSE 0 END) AS recurring
    FROM api_credit_orders WHERE paid_at>=? GROUP BY currency,month ORDER BY month DESC,currency`, [since])
  const subscriptions = await dbAll(`SELECT o.currency,COUNT(*) AS active,SUM(s.ending) AS ending,
    ROUND(SUM(CASE WHEN s.ending=1 THEN 0 WHEN o.period='yearly' THEN o.amount/12.0 ELSE o.amount END)) AS mrr
    FROM api_subscriptions s JOIN api_offers o ON o.id=s.offer_id WHERE s.status='active'
    AND (s.period_end IS NULL OR s.period_end>?) GROUP BY o.currency`, [Date.now()])
  const products = await dbAll(`SELECT currency,pack,COUNT(*) orders,COUNT(DISTINCT user_id) buyers,
    SUM(amount) gross,SUM(refunded) refunds,SUM(amount-refunded) net FROM api_credit_orders
    WHERE paid_at>=? GROUP BY currency,pack ORDER BY currency,net DESC`, [since])
  res.json({ ...results(rows), totals, currencies, trend, subscriptions, products, environment: env?.mode || 'off' })
}))

router.get('/review', route(async (req, res, offset) => {
  const rows = await dbAll(`SELECT k.id,k.user_id,k.key_prefix,k.blocked,k.revoked,u.email,
    COUNT(*) AS total, SUM(r.status BETWEEN 400 AND 499) AS errors,
    SUM(r.status IN (402,429)) AS denied
    FROM api_requests r JOIN api_keys k ON r.key_id=k.id JOIN users u ON k.user_id=u.id
    WHERE r.finished_at>=? GROUP BY k.id
    HAVING total>=300 OR denied>=10 OR (total>=20 AND errors*2>=total)
    ORDER BY denied DESC,errors DESC,total DESC,k.id LIMIT ? OFFSET ?`, [Date.now() - 900000, size + 1, offset])
  res.json(results(rows))
}))

router.get('/audit', route(async (req, res, offset) => {
  const rows = await dbAll(`SELECT id,actor,action,user_id,key_id,pack,previous,updated,reason,created_at
    FROM api_admin_events ORDER BY id DESC LIMIT ? OFFSET ?`, [size + 1, offset])
  res.json(results(rows))
}))

router.get('/packs', route(async (req, res) => {
  res.json({ rows: await dbAll('SELECT id,credits,amount FROM api_credit_packs ORDER BY credits') })
}))

// The insert checks the displayed value against current state under SQLite's write lock.
// The trigger applies exactly that change in the same statement as its audit record.
router.post('/changes', route(async (req, res) => {
  const { requestId, action, target, expected, value, reason } = req.body || {}
  const invalid = () => res.status(400).json({ error: 'Check target, value, request ID and reason.' })
  if (!req.adminName) return res.sendStatus(403)
  if (typeof requestId !== 'string' || !/^[a-zA-Z0-9_-]{16,80}$/.test(requestId) ||
      typeof reason !== 'string' || reason.trim().length < 3 || reason.length > 250 ||
      !Number.isSafeInteger(expected) || !Number.isSafeInteger(value)) return invalid()
  const id = Number.isSafeInteger(target) && target > 0
  let source, updated = value
  if (action === 'credits') {
    if (!id || !value || Math.abs(value) > 1000000) return invalid()
    updated = expected + value
    if (!Number.isSafeInteger(updated)) return invalid()
    source = `SELECT u.id AS owner,NULL AS key_id,NULL AS pack,COALESCE(w.balance,0) AS previous
      FROM users u LEFT JOIN api_wallets w ON w.user_id=u.id WHERE u.id=? AND ${customer}
      AND (? > 0 OR COALESCE(w.balance,0)+? >= (SELECT COALESCE(SUM(cost),0) FROM api_holds WHERE user_id=u.id)
        + COALESCE((SELECT reserve FROM api_billing_prefs WHERE user_id=u.id),0))`
  } else if (action === 'block' || action === 'limit') {
    if (!id || value < 0 || value > (action === 'block' ? 1 : 10000000)) return invalid()
    source = `SELECT user_id AS owner,id AS key_id,NULL AS pack,
      ${action === 'block' ? 'blocked' : 'COALESCE(quota_override,0)'} AS previous FROM api_keys WHERE id=? AND revoked=0`
  } else if (action === 'price') {
    if (typeof target !== 'string' || value < 100 || value > 10000000) return invalid()
    source = 'SELECT NULL AS owner,NULL AS key_id,id AS pack,amount AS previous FROM api_credit_packs WHERE id=?'
  } else return invalid()
  if (expected === updated) return invalid()
  const args = action === 'credits' ? [target, value, value] : [target]
  const result = await dbRun(`INSERT INTO api_admin_events(request_id,actor,action,user_id,key_id,pack,previous,updated,reason,created_at)
    SELECT ?,?,?,owner,key_id,pack,previous,?,?,? FROM (${source})
    WHERE previous=? AND NOT EXISTS(SELECT 1 FROM api_admin_events WHERE request_id=?)`,
  [requestId, req.adminName, action, updated, reason.trim(), Date.now(), ...args, expected, requestId])
  if (!result.changes) return res.status(409).json({ error: 'Duplicate request, changed data, unavailable target or insufficient unreserved credits. Refresh and check the audit log.' })
  res.json({ success: true, updated })
}))

require('../api/subscriptions').registerAdmin(router)
module.exports = router
