const crypto = require('node:crypto')
const router = require('express').Router()
const { dbRun, dbGet, dbAll } = require('../database')
const { requireAuth } = require('../middleware/authMiddleware')
const { rates, wallet } = require('./credits')
const usd = require('./dodoPacks')

const packsForSale = () => dbAll('SELECT id,credits,amount FROM api_credit_packs ORDER BY credits')

function mode() {
  const env = process.env
  const value = env.API_CREDIT_CHECKOUT
  return ['test', 'live'].includes(value) && env.RAZORPAY_KEY_ID?.startsWith('rzp_' + value + '_') &&
    env.RAZORPAY_KEY_SECRET && env.RAZORPAY_WEBHOOK_SECRET ? value : 'off'
}

function gateway() {
  const Razorpay = require('razorpay')
  return new Razorpay({ key_id: process.env.RAZORPAY_KEY_ID, key_secret: process.env.RAZORPAY_KEY_SECRET })
}

async function checkoutMode() {
  const configured = mode()
  if (configured === 'off') return 'off'
  const saved = await dbGet('SELECT mode FROM api_checkout_environment WHERE id=1')
  return saved && saved.mode !== configured ? 'off' : configured
}

router.use(requireAuth, (req, res, next) => {
  res.set('Cache-Control', 'private, no-store')
  next()
})

const route = fn => (req, res) => fn(req, res).catch(err => {
  console.error('[API billing]', err.code || 'Unavailable')
  res.status(503).json({ error: 'Billing unavailable. Check payment history before retrying.' })
})

router.get('/', route(async (req, res) => {
  const id = req.user.id
  const now = new Date()
  const since = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)
  const prepaid = await dbAll('SELECT id FROM api_keys JOIN api_credit_keys ON key_id=id WHERE user_id=? AND revoked=0', [id])
  const ledger = await dbAll('SELECT kind,delta,ref,key_id,endpoint,created_at FROM api_credit_ledger WHERE user_id=? ORDER BY id DESC LIMIT 50', [id])
  const orders = await dbAll('SELECT id,pack,currency,payment_id,created_at,paid_at,amount,credits,refunded,reversed FROM api_credit_orders WHERE user_id=? ORDER BY created_at DESC LIMIT 20', [id])
  const { spent } = await dbGet("SELECT COALESCE(-sum(delta),0) AS spent FROM api_credit_ledger WHERE user_id=? AND kind='conversion' AND created_at>=?", [id, since])
  const subscriptions = require('./subscriptions')
  const usdPacks = subscriptions.currencyFor(req) === 'USD' && process.env.API_CREDIT_PACKS !== 'off' ? await usd.catalog() : null
  res.json({ ...await wallet(id), spent, prepaid: prepaid.map(k => k.id), rates, packs: await packsForSale(), checkout: process.env.API_CREDIT_PACKS === 'off' ? 'off' : await checkoutMode(), ledger, orders,
    usdPacks, recurring: await subscriptions.account(id, subscriptions.currencyFor(req)) })
}))

router.post('/dodo-packs', route(async (req, res) => {
  if (require('./subscriptions').currencyFor(req) !== 'USD' || process.env.API_CREDIT_PACKS === 'off' ||
      await checkoutMode() === 'off') return res.status(409).json({ error: 'Refresh your regional prices.' })
  return usd.create(req, res)
}))

router.put('/keys/:id', route(async (req, res) => {
  const id = Number(req.params.id)
  if (await dbGet('SELECT 1 FROM org_keys WHERE key_id=?', [id])) return res.status(400).json({ error: 'Project keys use shared credits' })
  if (typeof req.body?.prepaid !== 'boolean') return res.status(400).json({ error: 'Specify prepaid mode' })
  if (!Number.isSafeInteger(id) || !await dbGet("SELECT id FROM api_keys WHERE id=? AND user_id=? AND revoked=0 AND key_prefix NOT GLOB 'sk_test_*'", [id, req.user.id])) {
    return res.status(404).json({ error: 'Active key unavailable' })
  }
  await dbRun(req.body.prepaid ? 'INSERT OR IGNORE INTO api_credit_keys VALUES(?)' : 'DELETE FROM api_credit_keys WHERE key_id=?', [id])
  res.json({ prepaid: req.body.prepaid })
}))

router.post('/orders', route(async (req, res) => {
  if (process.env.API_CREDIT_PACKS === 'off' || mode() === 'off') return res.status(503).json({ error: 'Checkout disabled' })
  const pack = (await packsForSale()).find(p => p.id === req.body?.pack)
  if (!pack) return res.status(400).json({ error: 'Invalid credit pack' })
  if (req.body.expectedAmount !== undefined && pack.amount !== req.body.expectedAmount) {
    return res.status(409).json({ error: 'Pack price changed. Refresh the balance and review the new price.' })
  }
  await dbRun('INSERT OR IGNORE INTO api_checkout_environment VALUES(1,?)', [mode()])
  if (await checkoutMode() === 'off') return res.status(503).json({ error: 'Use separate test and live databases' })
  const currency = 'INR'
  const order = await gateway().orders.create({
    amount: pack.amount, currency, receipt: 'api_' + crypto.randomUUID(), notes: { purpose: 'api_credits' },
  })
  await dbRun('INSERT INTO api_credit_orders(id,user_id,pack,amount,currency,credits,created_at) VALUES(?,?,?,?,?,?,?)',
    [order.id, req.user.id, pack.id, pack.amount, currency, pack.credits, Date.now()])
  res.json({ key: process.env.RAZORPAY_KEY_ID, order_id: order.id, amount: pack.amount, currency })
}))

// The browser callback and signed webhooks use the same authoritative payment.
// Only the first capture and increases in cumulative refunds change the ledger.
async function reconcile(order, id) {
  const payment = await gateway().payments.fetch(id)
  const refunded = payment.amount_refunded
  if (payment.id !== id || payment.order_id !== order.id || payment.amount !== order.amount ||
      payment.currency !== order.currency || !payment.captured || !['captured','refunded'].includes(payment.status) ||
      !Number.isSafeInteger(refunded) || refunded < 0 || refunded > order.amount) return false
  const result = await dbRun('UPDATE api_credit_orders SET payment_id=?, paid_at=COALESCE(paid_at,?), refunded=?, reversed=? ' +
    'WHERE id=? AND (payment_id IS NULL OR payment_id=?) AND refunded<=?',
  [id, Date.now(), refunded, Math.ceil(order.credits * refunded / order.amount), order.id, id, refunded])
  return !!result.changes
}

router.post('/verify', route(async (req, res) => {
  const { razorpay_order_id: orderId, razorpay_payment_id: id, razorpay_signature: signature } = req.body || {}
  if (typeof orderId !== 'string' || typeof id !== 'string' || !/^pay_[a-zA-Z0-9]+$/.test(id) ||
      typeof signature !== 'string' || !/^[a-f0-9]{64}$/.test(signature)) return res.sendStatus(400)
  const order = await dbGet('SELECT * FROM api_credit_orders WHERE id=? AND user_id=?', [orderId, req.user.id])
  if (!order) return res.sendStatus(404)
  const expected = crypto.createHmac('sha256', process.env.RAZORPAY_KEY_SECRET).update(order.id + '|' + id).digest()
  if (!crypto.timingSafeEqual(expected, Buffer.from(signature, 'hex'))) return res.sendStatus(400)
  if (!await reconcile(order, id)) return res.status(409).json({ error: 'Payment unconfirmed. Check payment history before retrying.' })
  res.json({ success: true })
}))

async function handleEvent(event) {
  const payment = event.payload?.payment?.entity
  const refund = event.payload?.refund?.entity
  const id = refund?.payment_id || payment?.id
  if (!id) return
  const order = payment?.order_id
    ? await dbGet('SELECT * FROM api_credit_orders WHERE id=?', [payment.order_id])
    : await dbGet('SELECT * FROM api_credit_orders WHERE payment_id=?', [id])
  if (order && !await reconcile(order, id)) throw new Error('Payment pending')
}

module.exports = { router, handleEvent, route, gateway, checkoutMode, reconcile }
