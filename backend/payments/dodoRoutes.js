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

    const status   = row.status === 'refunded' ? 'refunded' : live?.status || row.status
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
        currentPeriodEnd:  row.current_period_end || null,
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

// Entitlements are based on Dodo's payment and service period, not on delivery
// order, checkout redirects or the next date announced by an unpaid subscription.
const { savePeriod, refundPeriod, recordFailure } = require('./dodoPeriods')
async function readDodo(path) {
  const result = await module.exports.dodoRequest('GET', path)
  if (result.status !== 200 || !result.body) throw Error('Dodo verification unavailable')
  return result.body
}

function subscriptionOf(payment) {
  return payment.subscription_id || (payment.subscription_ids?.length === 1 && payment.subscription_ids[0])
}

function refundAmount(payment) {
  if (payment.refund_status === 'full') return payment.total_amount
  const refunds = (payment.refunds || []).filter(r => r.status === 'succeeded')
  if (refunds.some(r => !Number.isSafeInteger(r.amount) || r.amount <= 0)) throw Error('Invalid Dodo refund')
  const total = refunds.reduce((sum, r) => sum + r.amount, 0)
  if (total > payment.total_amount || (payment.refund_status === 'partial' && !total))
    throw Error('Unconfirmed Dodo refund')
  return total
}

function priceMatches(sub, payment, info) {
  const regional = PRODUCT_IDS_IDN[info.plan]?.[info.interval] === sub.product_id
  const prices = regional ? { starter: [199, 1999], pro: [399, 3999] }
    : { starter: [900, 9000], pro: [1900, 19000], agency: [4900, 49000] }
  const price = prices[info.plan]?.[Number(info.interval === 'yearly')]
  if (!price || sub.currency !== 'USD' || sub.recurring_pre_tax_amount !== price ||
      sub.quantity !== 1 || sub.payment_frequency_count !== 1 ||
      sub.payment_frequency_interval !== (info.interval === 'yearly' ? 'Year' : 'Month')) return false
  if (!Number.isSafeInteger(payment.total_amount) || payment.total_amount <= 0 ||
      !payment.currency || payment.is_multi_subscription || payment.is_update_payment_method) return false
  const usd = payment.currency === 'USD'
  if (!usd && payment.settlement_currency !== 'USD') return false
  const amount = usd ? payment.total_amount : payment.settlement_amount
  const tax = (usd ? payment.tax : payment.settlement_tax) ?? 0
  return Number.isSafeInteger(amount) && Number.isSafeInteger(tax) && tax >= 0 &&
    amount === price + (sub.tax_inclusive ? 0 : tax)
}

function coversCycle(payment, sub) {
  const periods = payment.service_periods || []
  const end = Date.parse(sub.next_billing_date)
  return periods.some(p => p.subscription_id === sub.subscription_id &&
    Date.parse(p.ends_at) === end && Date.parse(p.starts_at) <= Date.now() &&
    Date.parse(p.starts_at) < end)
}

async function verifyPeriod(subId, paymentId, existing, announcedProduct) {
  const sub = await readDodo('/subscriptions/' + encodeURIComponent(subId))
  const info = getPlanFromProduct(sub.product_id)
  const owner = Number(sub.metadata?.user_id)
  const userId = existing?.user_id || owner
  if (sub.subscription_id !== subId || !info || sub.metadata?.purpose === 'developer_api' ||
      !Number.isSafeInteger(userId) || userId <= 0 || (sub.metadata?.user_id && userId !== owner) ||
      (announcedProduct && sub.product_id !== announcedProduct)) throw Error('Unconfirmed Dodo subscription')
  if (['cancelled','expired','failed'].includes(sub.status)) return
  if (sub.status !== 'active' || !(Date.parse(sub.next_billing_date) > Date.now()))
    throw Error('Dodo cycle not active')
  if (!paymentId) {
    const rows = await readDodo('/payments?subscription_id=' + encodeURIComponent(subId) + '&status=succeeded&page_size=10')
    paymentId = rows.items?.find(p => subscriptionOf(p) === subId && p.status === 'succeeded' &&
      (coversCycle(p, sub) || (!p.service_periods?.length && Date.parse(p.created_at) === Date.parse(sub.previous_billing_date))))?.payment_id
  }
  if (!paymentId) throw Error('Awaiting Dodo payment')
  const payment = await readDodo('/payments/' + encodeURIComponent(paymentId))
  if (payment.payment_id !== paymentId || subscriptionOf(payment) !== subId ||
      payment.status !== 'succeeded' || !sub.customer?.customer_id ||
      payment.customer?.customer_id !== sub.customer.customer_id) throw Error('Unconfirmed Dodo payment')
  if (!coversCycle(payment, sub)) {
    if (payment.service_periods?.some(p => p.subscription_id === subId &&
        Date.parse(p.ends_at) < Date.parse(sub.next_billing_date))) return
    throw Error('Unconfirmed Dodo period')
  }
  if (!priceMatches(sub, payment, info)) throw Error('Dodo amount mismatch')
  const refunds = refundAmount(payment)
  if (refunds >= payment.total_amount) {
    await refundPeriod(subId, payment, refunds)
    return
  }
  const end = sub.next_billing_date
  const result = await savePeriod({ subId, userId, ...info, end, payment,
    cancelling: !!sub.cancel_at_next_billing_date })
  if (refunds) await refundPeriod(subId, payment, refunds)
  return result && { ...result, userId, ...info, end }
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
    const { type, data = {} } = event
    const meta = data.metadata || {}
    const subId = subscriptionOf(data)
    const existing = subId && await dbGet(
      'SELECT * FROM subscriptions WHERE gateway=? AND gateway_subscription_id=?', [GATEWAY, subId])
    const product = getPlanFromProduct(data.product_id)
    if (meta.purpose === 'developer_api' || (!existing && !product &&
        (type === 'payment.succeeded' || type === 'refund.succeeded' || subId))) {
      if (await require('../api/dodoSubscriptions').handleEvent(event)) return res.json({ received: true })
    }
    if (type.startsWith('subscription.') && (!subId || (!product && (!existing || data.product_id))))
      return res.sendStatus(422)
    if (alreadySeen(deliveryId)) return res.json({ received: true, duplicate: true })

    async function mail(sender, userId, plan, end, interval) {
      const u = await dbGet('SELECT email, name FROM users WHERE id=?', [userId])
      if (u?.email) await sender({ name: u.name, email: u.email, plan, interval,
        expiresAt: end, gateway: 'Dodo Payments' }).catch(() => console.warn('[Dodo] notification failed'))
    }
    if (type === 'refund.succeeded') {
      if (!data.payment_id) throw Error('Missing Dodo refund payment')
      const p = await readDodo('/payments/' + encodeURIComponent(data.payment_id))
      const id = subscriptionOf(p)
      if (p.payment_id !== data.payment_id || (subId && subId !== id) ||
          !Number.isSafeInteger(p.total_amount) || p.total_amount <= 0) throw Error('Invalid refund reference')
      if (id) {
        const amount = refundAmount(p)
        if (!amount) throw Error('Awaiting Dodo refund confirmation')
        await refundPeriod(id, p, amount)
      }
    } else if (subId && (type === 'payment.succeeded' || type === 'subscription.active' ||
        type === 'subscription.renewed' || (['subscription.updated','subscription.plan_changed'].includes(type) &&
        data.status === 'active'))) {
      const paid = await verifyPeriod(subId, type === 'payment.succeeded' ? data.payment_id : null,
        existing, type.startsWith('subscription.') ? data.product_id : null)
      if (paid?.event) await mail(paid.event === 'renewed' ? sendPlanRenewedEmail : sendPlanActivatedEmail,
        paid.userId, paid.plan, paid.end, paid.interval)
      if (paid?.scheduled) await mail(sendCancellationScheduledEmail, paid.userId, paid.plan, paid.end, paid.interval)
    } else if (existing && existing.status !== 'refunded') {
      // Non-payment events never write a new paid-through date.
      const end = existing.current_period_end
      if (Date.parse(data.next_billing_date) < Date.parse(end)) return res.json({ received: true, stale: true })
      const setStatus = status => dbRun(`UPDATE subscriptions SET status=?,
        cancel_at_period_end=CASE WHEN ?='cancelled' THEN 1 ELSE cancel_at_period_end END,
        updated_at=CURRENT_TIMESTAMP WHERE id=? AND current_period_end IS ? AND status!='refunded'`,
        [status, status, existing.id, end])
      const notify = sender => mail(sender, existing.user_id, existing.plan, end, product?.interval || meta.interval)
      if (type === 'subscription.cancelled') {
        await setStatus('cancelled')
        if (!existing.cancel_at_period_end) await notify(sendCancellationScheduledEmail)
      } else if (type === 'subscription.expired' && Date.parse(end) <= Date.now()) {
        await setStatus('expired')
        const result = await dbRun(`UPDATE users SET plan='free',plan_expires_at=NULL
          WHERE id=? AND plan=? AND plan_expires_at=? AND julianday(plan_expires_at)<=julianday('now')`,
          [existing.user_id, existing.plan, end])
        if (result.changes) await notify(sendPlanExpiredEmail)
      } else if (['subscription.on_hold','subscription.past_due','subscription.failed'].includes(type)) {
        await setStatus(type.split('.')[1])
        if (type !== 'subscription.failed' && existing.status === 'active') await notify(sendPaymentFailedEmail)
      }
    }
    if (type === 'payment.failed' && subId && data.payment_id) {
      const userId = existing?.user_id || Number(meta.user_id)
      if (userId && (existing || product || meta.plan)) await recordFailure(
        userId, existing?.plan || product?.plan || meta.plan, data.payment_id)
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
