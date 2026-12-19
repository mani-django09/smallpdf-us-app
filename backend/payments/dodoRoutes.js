// payments/dodoRoutes.js — Dodo Payments subscriptions (Merchant of Record)
//
// New international checkouts switch independently of legacy billing.
// Flow:
//   1. Frontend POST /api/dodo/create-checkout  → gets checkoutUrl
//   2. Frontend redirects to the Dodo hosted checkout
//   3. Dodo returns to /payment/success?gateway=dodo&plan=...&subscription_id=...
//   4. Webhook POST /api/dodo/webhook activates the plan
//
// Live deployment: DODO_MODE=live, DODO_LIVE_API_KEY, DODO_LIVE_WEBHOOK_SECRET.
// Legacy/test .env:
//   DODO_API_KEY                 dodo_test_... or dodo_live_...
//   DODO_WEBHOOK_SECRET          whsec_... (Developer → Webhooks → endpoint)
//   Test only: DODO_PRODUCT_STARTER_MONTHLY / STARTER_YEARLY / PRO_MONTHLY / PRO_YEARLY
// Optional:
//   DODO_MODE=test|live          default: taken from the key prefix
//   DODO_PRODUCT_AGENCY_MONTHLY / AGENCY_YEARLY
//   DODO_PRODUCT_*_IDN           Indonesia-discounted products

const express = require('express')
const https   = require('https')
const crypto  = require('crypto')
const router  = express.Router()
const { dbRun, dbGet } = require('../database')
const { recordPayment } = require('../admin/paymentLog')
const { requireAuth }   = require('../middleware/authMiddleware')
const {
  sendPlanActivatedEmail,
  sendPlanRenewedEmail,
  sendCancellationScheduledEmail,
  sendPlanExpiredEmail,
  sendPaymentFailedEmail,
} = require('./emailService')

const GATEWAY      = 'dodo'
const FRONTEND_URL = process.env.FRONTEND_URL || 'https://smallpdf.us'
const defaultKey = process.env.DODO_API_KEY || ''
const MODE = process.env.DODO_MODE || (defaultKey.startsWith('dodo_live_') ? 'live' : 'test')
// Staging a live pair must not replace sandbox credentials or mix secrets.
const useLivePair = MODE === 'live' && !!(process.env.DODO_LIVE_API_KEY || process.env.DODO_LIVE_WEBHOOK_SECRET)
const API_KEY = (useLivePair ? process.env.DODO_LIVE_API_KEY : defaultKey) || ''
const WH_SECRET = (useLivePair ? process.env.DODO_LIVE_WEBHOOK_SECRET : process.env.DODO_WEBHOOK_SECRET) || ''
const API_HOST     = MODE === 'live' ? 'live.dodopayments.com' : 'test.dodopayments.com'
const ENABLED      = !!API_KEY
const localTest = MODE === 'test' && /^https?:\/\/(localhost|127\.0\.0\.1)(:|\/|$)/.test(FRONTEND_URL)

// The server may retain sandbox product variables after the switch to live.
const LIVE_PRODUCTS = {
  starter: {
    monthly: 'pdt_0NuP9zoy2g0EDAuqlwEq1',
    yearly:  'pdt_0NuPA8ERBIYCZcSS4c9hk',
  },
  pro: {
    monthly: 'pdt_0NuPAE0LdA6XeQRtytX2y',
    yearly:  'pdt_0NuPAKCs2mXCfb8eT5mcx',
  },
}
const TEST_PRODUCTS = {
  starter: {
    monthly: process.env.DODO_PRODUCT_STARTER_MONTHLY,
    yearly:  process.env.DODO_PRODUCT_STARTER_YEARLY,
  },
  pro: {
    monthly: process.env.DODO_PRODUCT_PRO_MONTHLY,
    yearly:  process.env.DODO_PRODUCT_PRO_YEARLY,
  },
}
const PRODUCT_IDS = {
  ...(MODE === 'live' ? LIVE_PRODUCTS : TEST_PRODUCTS),
  agency: {
    monthly: process.env.DODO_PRODUCT_AGENCY_MONTHLY,
    yearly:  process.env.DODO_PRODUCT_AGENCY_YEARLY,
  },
}
const PRODUCT_IDS_IDN = {
  starter: {
    monthly: process.env.DODO_PRODUCT_STARTER_MONTHLY_IDN,
    yearly:  process.env.DODO_PRODUCT_STARTER_YEARLY_IDN,
  },
  pro: {
    monthly: process.env.DODO_PRODUCT_PRO_MONTHLY_IDN,
    yearly:  process.env.DODO_PRODUCT_PRO_YEARLY_IDN,
  },
}

// Keep the previous checkout until all advertised products for the region exist.
function liveReady(region) {
  const products = region === 'id' ? PRODUCT_IDS_IDN : PRODUCT_IDS
  const ids = [...Object.values(products.starter), ...Object.values(products.pro)]
  return MODE === 'live' && ENABLED && !API_KEY.startsWith('dodo_test_') &&
    !!WH_SECRET && ids.every(Boolean) && new Set(ids).size === ids.length &&
    (region !== 'id' || ids.every(id => !Object.values(PRODUCT_IDS).some(p => Object.values(p).includes(id))))
}

function getPlanFromProduct(productId) {
  if (!productId) return null
  const id = String(productId)
  for (const map of [PRODUCT_IDS, PRODUCT_IDS_IDN]) {
    for (const [plan, intervals] of Object.entries(map)) {
      for (const [interval, pid] of Object.entries(intervals)) {
        if (pid && String(pid) === id) return { plan, interval }
      }
    }
  }
  return null
}

// ── Dodo REST helper ──────────────────────────────────────────────────────────
function dodoRequest(method, path, body, extraHeaders = {}) {
  return new Promise((resolve, reject) => {
    const payload = body ? JSON.stringify(body) : null
    const headers = { Authorization: 'Bearer ' + API_KEY, Accept: 'application/json', ...extraHeaders }
    if (payload) {
      headers['Content-Type']   = 'application/json'
      headers['Content-Length'] = Buffer.byteLength(payload)
    }
    const req = https.request({ hostname: API_HOST, path, method, headers }, res => {
      let data = ''
      res.on('data', c => (data += c))
      res.on('end', () => {
        let json
        try { json = data ? JSON.parse(data) : {} } catch (_) { json = { raw: data } }
        resolve({ status: res.statusCode, body: json })
      })
    })
    req.on('error', reject)
    req.setTimeout(10000, () => req.destroy(new Error('Dodo API timeout')))
    if (payload) req.write(payload)
    req.end()
  })
}

const errMsg = (r, fallback) =>
  r?.body?.message || r?.body?.error?.message || r?.body?.error || r?.body?.code || fallback

function notConfigured(res) {
  return res.status(503).json({ error: 'This payment method is not available yet. Please try again later.' })
}

// ── GET /api/dodo/config  (public) ────────────────────────────────────────────
router.get('/config', (_req, res) => {
  res.set('Cache-Control', 'no-store').json({ enabled: ENABLED, mode: MODE, liveReady: liveReady(), indonesiaReady: liveReady('id') })
})

// ── POST /api/dodo/create-checkout  (auth required) ───────────────────────────
router.post('/create-checkout', requireAuth, createCheckout)
async function createCheckout(req, res) {
  if (!ENABLED) return notConfigured(res)
  try {
    const { plan, interval = 'monthly', region } = req.body || {}
    if (!WH_SECRET || (!liveReady(region) && !localTest)) return notConfigured(res)
    if (!['starter', 'pro', 'agency'].includes(plan) || !['monthly', 'yearly'].includes(interval)) {
      return res.status(400).json({ error: 'Invalid plan or interval' })
    }
    const productId = (region === 'id' ? PRODUCT_IDS_IDN : PRODUCT_IDS)[plan]?.[interval]
    if (!productId) return res.status(400).json({ error: 'Invalid plan or interval' })

    const user = req.user
    const current = await dbGet("SELECT plan FROM users WHERE id=? AND plan!='free' AND (plan_expires_at IS NULL OR datetime(plan_expires_at)>datetime('now'))", [user.id])
    if (current) return res.status(409).json({ error: 'You already have a paid plan. Manage it under Account → Subscription.' })
    const body = {
      product_cart: [{ product_id: String(productId), quantity: 1 }],
      customer:     { email: user.email, name: user.name || user.email },
      // Dodo appends subscription_id + status to this URL.
      return_url:   `${FRONTEND_URL}/payment/success?gateway=dodo&plan=${plan}&interval=${interval}`,
      cancel_url:   `${FRONTEND_URL}/pricing?cancelled=1`,
      // Copied onto the subscription; the webhook reads user_id from it.
      metadata:     { user_id: String(user.id), plan, interval },
    }

    const r = await dodoRequest('POST', '/checkouts', body)
    if (r.status >= 300 || !r.body?.checkout_url) {
      console.error('[Dodo] checkout error:', r.status, JSON.stringify(r.body).slice(0, 500))
      return res.status(502).json({ error: errMsg(r, 'Checkout creation failed') })
    }
    res.json({ checkoutUrl: r.body.checkout_url })
  } catch (err) {
    console.error('[Dodo] create-checkout exception:', err.message)
    res.status(500).json({ error: 'Failed to create checkout' })
  }
}

// ── GET /api/dodo/subscription-status  (auth required) ────────────────────────
// Same shape as the Razorpay / Lemon Squeezy status endpoints.
router.get('/subscription-status', requireAuth, async (req, res) => {
  try {
    const user = await dbGet('SELECT plan, plan_expires_at FROM users WHERE id = ?', [req.user.id])
    const row = await dbGet(
      'SELECT * FROM subscriptions WHERE user_id = ? AND gateway = ? ORDER BY (status=\'active\') DESC, created_at DESC, id DESC LIMIT 1',
      [req.user.id, GATEWAY]
    ).catch(() => null)
    if (!row) return res.json({ plan: user?.plan || 'free', subscription: null, invoices: [] })

    let live = null, portalUrl = null
    if (ENABLED) {
      try {
        const r = await dodoRequest('GET', '/subscriptions/' + encodeURIComponent(row.gateway_subscription_id))
        if (r.status < 300) live = r.body
      } catch (_) { /* fall back to our own row */ }
      const customerId = live?.customer?.customer_id
      if (customerId) {
        try {
          const p = await dodoRequest('POST', `/customers/${encodeURIComponent(customerId)}/customer-portal/session`)
          if (p.status < 300) portalUrl = p.body?.link || null
        } catch (_) { /* portal link is optional */ }
      }
    }

    const status   = live?.status || row.status
    const interval = getPlanFromProduct(live?.product_id)?.interval
      || (live?.payment_frequency_interval === 'Year' ? 'yearly' : 'monthly')
    res.json({
      plan:          user?.plan || 'free',
      planExpiresAt: user?.plan_expires_at || null,
      gateway:       GATEWAY,
      subscription: {
        id:                row.gateway_subscription_id,
        status,
        interval,
        currentPeriodEnd:  live?.next_billing_date || row.current_period_end || user?.plan_expires_at,
        cancelAtPeriodEnd: !!live?.cancel_at_next_billing_date || status === 'cancelled' || row.cancel_at_period_end === 1,
      },
      // Dodo's portal covers card updates, invoices and cancel.
      portalUrl,
      updatePaymentUrl: null,
      invoices: [],
    })
  } catch (err) {
    res.status(500).json({ error: 'Failed to fetch subscription status' })
  }
})

// ── POST /api/dodo/cancel-subscription  (auth required) ───────────────────────
router.post('/cancel-subscription', requireAuth, async (req, res) => {
  if (!ENABLED) return notConfigured(res)
  try {
    const row = await dbGet(
      'SELECT * FROM subscriptions WHERE user_id = ? AND gateway = ? AND status = ? ORDER BY created_at DESC LIMIT 1',
      [req.user.id, GATEWAY, 'active']
    ).catch(() => null)
    if (!row?.gateway_subscription_id) {
      return res.status(400).json({ error: 'No active subscription found' })
    }

    // Cancel at period end — the customer keeps what they paid for.
    const r = await dodoRequest('PATCH', '/subscriptions/' + encodeURIComponent(row.gateway_subscription_id), {
      cancel_at_next_billing_date: true,
      cancel_reason: 'cancelled_by_customer',
    })
    if (r.status >= 300) {
      console.error('[Dodo] cancel error:', r.status, JSON.stringify(r.body).slice(0, 500))
      return res.status(502).json({ error: errMsg(r, 'Cancellation failed') })
    }
    // cancel_at_period_end is set by the subscription.updated webhook, which
    // also sends the confirmation email (it only fires on a 0 → 1 change).
    res.json({ success: true, message: 'Subscription will cancel at end of billing period' })
  } catch (err) {
    console.error('[Dodo] cancel exception:', err.message)
    res.status(500).json({ error: 'Cancellation failed' })
  }
})

// ── Webhook signature (Standard Webhooks) ─────────────────────────────────────
// signed content = "{webhook-id}.{webhook-timestamp}.{raw body}",
// key = base64-decoded secret after "whsec_", HMAC-SHA256, base64.
// Header may hold several space-separated "v1,<sig>" entries.
function verifySignature(headers, rawBody) {
  const id  = headers['webhook-id']
  const ts  = headers['webhook-timestamp']
  const sig = headers['webhook-signature']
  if (!id || !ts || !sig || !WH_SECRET) return false
  const now = Math.floor(Date.now() / 1000)
  if (!/^\d+$/.test(String(ts)) || Math.abs(now - Number(ts)) > 300) return false

  const key = WH_SECRET.startsWith('whsec_')
    ? Buffer.from(WH_SECRET.slice(6), 'base64')
    : Buffer.from(WH_SECRET, 'utf8')
  const expected = crypto.createHmac('sha256', key)
    .update(`${id}.${ts}.`).update(rawBody).digest()

  return String(sig).split(' ').some(part => {
    const [ver, val] = part.split(',')
    if (ver !== 'v1' || !val) return false
    const got = Buffer.from(val, 'base64')
    return got.length === expected.length && crypto.timingSafeEqual(got, expected)
  })
}

// Retries of the same delivery carry the same webhook-id. Handlers are
// idempotent anyway; this just keeps emails from going out twice.
const seenIds = new Map()
function alreadySeen(id) {
  const now = Date.now()
  for (const [k, t] of seenIds) if (now - t > 24 * 3600e3) seenIds.delete(k)
  if (seenIds.has(id)) return true
  seenIds.set(id, now)
  return false
}

// ── POST /api/dodo/webhook  (raw body — wired in server.js) ───────────────────
async function webhookHandler(req, res) {
  if (MODE !== 'live' && !localTest) return notConfigured(res)
  const rawBody = req.body // Buffer
  if (!Buffer.isBuffer(rawBody) || !verifySignature(req.headers, rawBody)) {
    console.warn('[Dodo webhook] invalid signature')
    return res.status(401).json({ error: 'Invalid signature' })
  }
  const deliveryId = String(req.headers['webhook-id'])

  try {
    const event = JSON.parse(rawBody.toString())
    const type  = event.type
    const data  = event.data || {}
    const meta  = data.metadata || {}

    // Payment events carry subscription_id; subscription events carry it too.
    const subId     = String(data.subscription_id || '')
    const planInfo  = getPlanFromProduct(data.product_id)
    const periodEnd = data.next_billing_date || null

    console.log('[Dodo webhook]', type, '| sub:', subId || '-', '| delivery:', deliveryId)

    // A billing email can differ from the signed-in account. Never transfer
    // ownership on the basis of a mutable billing email.
    const existingSub = subId && await dbGet(
      'SELECT * FROM subscriptions WHERE gateway=? AND gateway_subscription_id=?', [GATEWAY, subId]
    )
    if (meta.purpose === 'developer_api' || (!existingSub && !planInfo &&
        (type === 'payment.succeeded' || type === 'refund.succeeded' || subId))) {
      if (await require('../api/dodoSubscriptions').handleEvent(event)) return res.json({ received: true })
    }
    const planName = planInfo?.plan || existingSub?.plan || meta.plan
    const userId = existingSub?.user_id || Number(meta.user_id) || null
    const custEmail = data.customer?.email
    if (type.startsWith('subscription.')) {
      if (!subId || !Number.isSafeInteger(userId) || userId <= 0) return res.sendStatus(422)
      if (!planInfo && (!existingSub || data.product_id || type === 'subscription.plan_changed')) {
        return res.status(422).json({ error: 'Unrecognized subscription product' })
      }
      if (existingSub?.current_period_end && periodEnd && Date.parse(periodEnd) < Date.parse(existingSub.current_period_end)) {
        return res.json({ received: true, stale: true })
      }
    }

    if (alreadySeen(deliveryId)) return res.status(200).json({ received: true, duplicate: true })

    async function upsertSub(newStatus, cancelAtEnd) {
      if (!userId || !subId) return
      const existing = existingSub
      const cae = cancelAtEnd === undefined ? null : (cancelAtEnd ? 1 : 0)
      if (existing) {
        await dbRun(
          'UPDATE subscriptions SET status=?, plan=?, current_period_end=COALESCE(?,current_period_end), cancel_at_period_end=COALESCE(?,cancel_at_period_end), updated_at=CURRENT_TIMESTAMP WHERE id=?',
          [newStatus, planName, periodEnd, cae, existing.id]
        )
      } else {
        await dbRun(
          'INSERT INTO subscriptions (user_id,gateway,gateway_subscription_id,plan,status,current_period_end,cancel_at_period_end,created_at,updated_at) VALUES(?,?,?,?,?,?,?,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP)',
          [userId, GATEWAY, subId, planName, newStatus, periodEnd, cae || 0]
        )
      }
    }
    // users table has NO updated_at column — do not add it here (see LS file).
    async function activateUser(plan) {
      if (!userId) return
      if (!periodEnd || !Number.isFinite(Date.parse(periodEnd))) throw new Error('Missing billing date')
      // A late event must never shorten paid access or overwrite a legacy
      // subscription. An existing Dodo subscriber can still renew/change plans.
      const result = await dbRun(`UPDATE users SET plan=?, plan_expires_at=?
        WHERE id=? AND datetime(?) > datetime('now')
        AND (plan='free' OR datetime(plan_expires_at)<=datetime('now') OR
          (plan_expires_at=? AND plan=? AND datetime(plan_expires_at)<=datetime(?)))
        AND NOT EXISTS (SELECT 1 FROM subscriptions WHERE user_id=users.id
          AND gateway!='dodo' AND status IN ('active','cancelled')
          AND datetime(current_period_end)>datetime('now'))`,
        [plan, periodEnd, userId, periodEnd, existingSub?.current_period_end || null, existingSub?.plan || null, periodEnd])
      return result.changes > 0
    }
    async function deactivateUser() {
      if (!existingSub?.current_period_end) return false
      const result = await dbRun(`UPDATE users SET plan='free', plan_expires_at=NULL
        WHERE id=? AND plan=? AND plan_expires_at=? AND datetime(plan_expires_at)<=datetime('now')`,
        [userId, existingSub.plan, existingSub.current_period_end])
      return result.changes > 0
    }
    const mail = async (sender) => {
      if (!userId) return // never email someone who has no account here
      const u = await dbGet('SELECT email, name, plan_expires_at FROM users WHERE id=?', [userId]).catch(() => null)
      const email = u?.email || custEmail
      if (!email) return
      sender({
        name: u?.name || data.customer?.name || '', email, plan: planName,
        interval: planInfo?.interval || meta.interval,
        expiresAt: periodEnd || u?.plan_expires_at || null, gateway: 'Dodo Payments',
      }).catch(e => console.error('[Dodo webhook] email failed:', e.message))
    }

    switch (type) {
      case 'subscription.active': {
        await upsertSub('active', !!data.cancel_at_next_billing_date)
        if (await activateUser(planName)) await mail(sendPlanActivatedEmail)
        break
      }
      case 'subscription.renewed': {
        // Dodo also fires subscription.renewed for the FIRST charge (seen in
        // test 2026-12-15, before subscription.active). Only a charge that
        // moves an existing period forward is a real renewal.
        const before = existingSub
        const isRealRenewal = !!(before?.current_period_end && periodEnd && before.current_period_end !== periodEnd)
        await upsertSub('active', !!data.cancel_at_next_billing_date)
        if (await activateUser(planName) && isRealRenewal) await mail(sendPlanRenewedEmail)
        break
      }
      case 'subscription.updated':
      case 'subscription.plan_changed': {
        const st = data.status || existingSub?.status
        if (!st) return res.sendStatus(422)
        // Cancel-at-period-end (from our account page or Dodo's portal) only
        // shows up here, as cancel_at_next_billing_date flipping to true.
        const prev = existingSub
        const nowCancelling = !!data.cancel_at_next_billing_date
        await upsertSub(st, nowCancelling)
        if (st === 'active') await activateUser(planName)
        if (nowCancelling && prev && !prev.cancel_at_period_end) await mail(sendCancellationScheduledEmail)
        break
      }
      case 'subscription.cancelled': {
        // Keep access until the paid period ends; cleanupExpiredPlans()
        // downgrades after plan_expires_at.
        const prevC = existingSub
        await upsertSub('cancelled', true)
        // Do not rewrite the account expiry from a cancellation event.
        // Already told them when they scheduled the cancel (subscription.updated).
        if (!prevC?.cancel_at_period_end) await mail(sendCancellationScheduledEmail)
        break
      }
      case 'subscription.failed': {
        // The first charge/mandate failed: this subscription never gave the
        // user anything, so never touch their plan. They may already be paid
        // through Razorpay or Lemon Squeezy (seen 2026-12-15: an India card
        // failed with PAYMENT_METHOD_UNSUPPORTED and the old code downgraded).
        await upsertSub('failed', false)
        break
      }
      case 'subscription.expired': {
        await upsertSub('expired', false)
        // No "plan expired" email to someone who keeps a paid plan elsewhere.
        if (await deactivateUser()) await mail(sendPlanExpiredEmail)
        break
      }
      case 'subscription.on_hold':
      case 'subscription.past_due': {
        // Renewal charge failed. Access runs to the current plan_expires_at.
        await upsertSub(data.status || 'on_hold')
        recordPayment({ userId, gateway: GATEWAY, event: 'failed', plan: planName, ref: subId })
        await mail(sendPaymentFailedEmail)
        break
      }
      case 'payment.succeeded': {
        if (subId) {
          recordPayment({
            userId, gateway: GATEWAY,
            event: data.charge_type === 'renewal' ? 'renewed' : 'activated',
            plan: planName,
            amount: Number(data.total_amount) || null, // smallest unit, like LS
            currency: data.currency || 'USD',
            ref: String(data.payment_id || subId),
          })
        }
        break
      }
      case 'payment.failed': {
        if (subId) recordPayment({ userId, gateway: GATEWAY, event: 'failed', plan: planName, ref: String(data.payment_id || subId) })
        break
      }
      default:
        console.log('[Dodo webhook] unhandled event:', type)
    }
    res.status(200).json({ received: true })
  } catch (err) {
    seenIds.delete(deliveryId) // let Dodo's retry run it again
    console.error('[Dodo webhook] exception:', err.message)
    res.status(500).json({ error: 'Webhook processing failed' })
  }
}

const apiMode = () => ENABLED && WH_SECRET && (localTest || (MODE === 'live' && !API_KEY.startsWith('dodo_test_'))) ? MODE : 'off'
module.exports = { dodoRequest, apiMode, createCheckout, liveReady, router, webhookHandler, verifySignature, getPlanFromProduct }
