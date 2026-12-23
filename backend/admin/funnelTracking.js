// Checkout funnel tracking: where do would-be buyers drop off?
//
//   POST /api/track/funnel           (public beacon, sent by frontend/lib/funnel.js)
//   GET  /api/admin/dash/funnel      (admin: step counts + recent events for the Revenue tab)
//
// nginx logs can't answer this: Next.js prefetches the limit modal's links as soon as the modal
// renders, so a `src=limit` request in the access log is usually NOT a click. These events are
// sent from real click handlers instead.
const { dbRun, dbGet, dbAll } = require('../database')
const { BOT_UA } = require('./trafficSource')
const { countryOf } = require('../geo')

const MIN = 60 * 1000, DAY = 24 * 60 * MIN
const sqlTs = (ms) => new Date(ms).toISOString().slice(0, 19).replace('T', ' ')

// Order = funnel order in the admin report. Anything not listed is ignored.
const STEPS = [
  ['limit_shown', 'Daily-limit popup shown'],
  ['limit_cta', 'Popup: buy button clicked'],
  ['limit_all_plans', 'Popup: "see all plans" clicked'],
  ['reward_click', 'Popup: "watch an ad" clicked'],
  ['reward_shown', 'Rewarded ad shown'],
  ['reward_granted', 'Rewarded ad watched, +1 conversion'],
  ['reward_nofill', 'Rewarded ad: none available'],
  ['pricing_view', 'Pricing page opened'],
  ['plan_click', 'Pricing: plan button clicked'],
  ['signup_view', 'Signup page opened (with a plan)'],
  ['signup_error', 'Signup error or validation issue'],
  ['signup_done', 'Signed up / logged in (with a plan)'],
  ['checkout_resume', 'Returned to pricing, checkout auto-started'],
  ['checkout_start', 'Checkout requested from server'],
  ['checkout_open', 'Payment page / window opened'],
  ['checkout_dismiss', 'Payment window closed without paying'],
  ['checkout_error', 'Checkout error shown'],
  ['payment_success', 'Payment success page reached'],
]
const STEP_SET = new Set(STEPS.map(([k]) => k))
const PLANS = new Set(['starter', 'pro', 'agency'])
const GATEWAYS = new Set(['razorpay', 'lemonsqueezy', 'dodo'])
const clean = (v, n) => String(v || '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, n) || null

// Never store form values, account identifiers or provider messages in signup analytics.
function signupReason(value) {
  return typeof value === 'string' && /^(invalid_(name|email|password|confirmPassword)|password_mismatch|google_unavailable|google_auth_failed|email_in_use|signup_http_[45]\d\d|signup_request_failed)$/.test(value)
    ? value : 'signup_request_failed'
}

let ready = null
function ensureTable() {
  if (!ready) {
    ready = (async () => {
      await dbRun(`CREATE TABLE IF NOT EXISTS funnel_events (
        id          INTEGER PRIMARY KEY AUTOINCREMENT,
        created_at  DATETIME DEFAULT CURRENT_TIMESTAMP,
        step        TEXT NOT NULL,
        ip          TEXT,
        session     TEXT,
        logged_in   INTEGER,            -- 1 if the browser had a signed-in user
        plan        TEXT,
        interval    TEXT,
        gateway     TEXT,
        src         TEXT,               -- e.g. 'limit' when the visit came from the daily-limit popup
        path        TEXT,
        detail      TEXT,               -- error message for checkout_error
        country     TEXT
      )`)
      await dbRun('CREATE INDEX IF NOT EXISTS idx_funnel_created ON funnel_events(created_at)')
      await dbRun('CREATE INDEX IF NOT EXISTS idx_funnel_step ON funnel_events(step, created_at)')
    })().catch((e) => { ready = null; throw e })
  }
  return ready
}

function registerFunnelBeacon(app) {
  ensureTable().catch((e) => console.warn('[funnel] table not ready:', e.message))

  app.post('/api/track/funnel', async (req, res) => {
    res.status(204).end()                       // never make the page wait
    try {
      const ua = req.headers['user-agent'] || ''
      if (!ua || BOT_UA.test(ua)) return
      const b = req.body || {}
      const step = String(b.e || '')
      if (!STEP_SET.has(step)) return
      const ip = req.clientIP || req.ip || ''
      await ensureTable()
      // cheap abuse guard: one IP can't write more than 120 events in 10 minutes
      const recent = await dbGet(`SELECT COUNT(*) AS n FROM funnel_events WHERE ip = ? AND created_at >= ?`, [ip, sqlTs(Date.now() - 10 * MIN)])
      if ((recent?.n || 0) >= 120) return
      const plan = PLANS.has(b.plan) ? b.plan : null
      const interval = b.interval === 'yearly' ? 'yearly' : b.interval === 'monthly' ? 'monthly' : null
      const gateway = GATEWAYS.has(b.gw) ? b.gw : null
      await dbRun(
        `INSERT INTO funnel_events (step, ip, session, logged_in, plan, interval, gateway, src, path, detail, country)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [step, ip, clean(b.s, 40), b.u ? 1 : 0, plan, interval, gateway, clean(b.src, 20), clean(b.p, 200),
          step === 'signup_error' ? signupReason(b.d) : clean(b.d, 160), countryOf(ip, req.headers['cf-ipcountry'])]
      )
    } catch (e) { console.warn('[funnel] beacon failed:', e.message) }
  })
}

function registerFunnelRoutes(app, adminAuth) {
  const rangeMs = { '24h': DAY, '7d': 7 * DAY, '30d': 30 * DAY, '90d': 90 * DAY }

  app.get('/api/admin/dash/funnel', adminAuth, async (req, res) => {
    try {
      await ensureTable()
      const range = rangeMs[req.query.range] ? req.query.range : '7d'
      const from = sqlTs(Date.now() - rangeMs[range])
      const [rows, gw, errors, recent, since] = await Promise.all([
        dbAll(`SELECT step, COUNT(*) AS events, COUNT(DISTINCT COALESCE(session, ip)) AS visitors FROM funnel_events WHERE created_at >= ? GROUP BY step`, [from]),
        dbAll(`SELECT step, gateway, COUNT(DISTINCT COALESCE(session, ip)) AS visitors FROM funnel_events WHERE created_at >= ? AND gateway IS NOT NULL GROUP BY step, gateway`, [from]),
        dbAll(`SELECT detail, gateway, COUNT(*) AS n, MAX(created_at) AS last FROM funnel_events WHERE step IN ('signup_error', 'checkout_error') AND created_at >= ? GROUP BY detail, gateway ORDER BY n DESC LIMIT 10`, [from]),
        dbAll(`SELECT created_at, step, plan, interval, gateway, src, logged_in, country, detail FROM funnel_events ORDER BY id DESC LIMIT 30`),
        dbGet(`SELECT MIN(created_at) AS since FROM funnel_events`),
      ])
      const by = Object.fromEntries(rows.map((r) => [r.step, r]))
      const steps = STEPS.map(([key, label]) => ({
        key, label, events: by[key]?.events || 0, visitors: by[key]?.visitors || 0,
        byGateway: Object.fromEntries(gw.filter((g) => g.step === key).map((g) => [g.gateway, g.visitors])),
      }))
      res.json({ range, since: since?.since || null, steps, errors, recent })
    } catch (e) {
      console.error('[funnel] admin query failed:', e.message)
      res.status(500).json({ error: 'Could not load funnel' })
    }
  })
}

module.exports = { registerFunnelBeacon, registerFunnelRoutes }
