// Run in its own Node test process. No live DB, mail, or provider requests.
const { test, before, after } = require('node:test')
const assert = require('node:assert/strict')
const crypto = require('node:crypto')
const jwt = require('jsonwebtoken')
const express = require('express')
const { openTestDb } = require('./fixtures/sqlite.cjs')
const { once } = require('node:events')
const secret = () => crypto.randomBytes(32).toString('hex')
const sign = (data, key) => crypto.createHmac('sha256', key).update(data).digest('hex')
Object.assign(process.env, {
  JWT_SECRET: secret(), RAZORPAY_KEY_ID: 'rzp_test_fixture',
  RAZORPAY_KEY_SECRET: secret(), RAZORPAY_WEBHOOK_SECRET: secret(),
  FRONTEND_URL: 'http://localhost:3000'
})
const prices = { starter: [39900, 399000], pro: [79900, 799000], agency: [249900, 2499000] }
for (const name of Object.keys(prices)) {
  process.env['RAZORPAY_' + name.toUpperCase() + '_PLAN_ID'] = name + '_monthly'
  process.env['RAZORPAY_' + name.toUpperCase() + '_YEARLY_PLAN_ID'] = name + '_yearly'
}
let db, server, sub, invoice, payment, notifications
function stub(path, exports) {
  const id = require.resolve(path)
  require.cache[id] = { id, loaded: true, exports }
}
before(async () => {
  db = await openTestDb()
  await require('../auth/userSchema').initUsersTable(db.run.bind(db), db.all.bind(db))
  stub('../database', { dbGet: db.get.bind(db), dbRun: db.run.bind(db), dbAll: db.all.bind(db) })
  stub('../api/subscriptions', { handleEvent: async () => false })
  const notify = () => { notifications++ }
  stub('../payments/emailService', { sendPlanActivatedEmail: notify, sendPlanRenewedEmail: notify,
    sendPlanExpiredEmail() {}, sendPaymentFailedEmail() {} })
  stub('razorpay', class {
    subscriptions = {
      create: async opts => (sub = { ...opts, id: 'sub_' + opts.notes.userId, status: 'created' }),
      fetch: async id => { assert.equal(id, sub.id); return sub }
    }
    invoices = { all: async opts => {
      assert.equal(opts.subscription_id, sub.id)
      return { items: [invoice] }
    } }
    payments = { fetch: async id => { assert.equal(id, payment.id); return payment } }
  })
  const app = express()
  const routes = require('../payments/paymentRoutes')
  app.post('/hook', express.raw({ type: 'application/json' }), routes.webhookHandler)
  app.use(express.json())
  app.use('/pay', routes.router)
  app.use('/auth', require('../auth/authRoutes').router)
  app.post('/limit', (req, res, next) => { req.files = [{}, {}, {}]; next() },
    require('../middleware/batchLimiter').batchLimiter('merge-pdf'), (req, res) => res.json({ ok: true }))
  server = app.listen(0, '127.0.0.1')
  await once(server, 'listening')
})
after(async () => { server?.close(); await db?.close() })

async function fixture(plan = 'starter', interval = 'monthly') {
  notifications = 0
  const { lastID: id } = await db.run("INSERT INTO users(name,email,password_hash) VALUES('Test',?,'')", [secret() + '@example.invalid'])
  const token = jwt.sign({ id, plan: 'free' }, process.env.JWT_SECRET)
  async function request(path, data, expected = 200, auth = token) {
    const body = JSON.stringify(data)
    const headers = { 'content-type': 'application/json', authorization: 'Bearer ' + auth }
    if (path === '/hook') headers['x-razorpay-signature'] = sign(body, process.env.RAZORPAY_WEBHOOK_SECRET)
    const res = await fetch('http://127.0.0.1:' + server.address().port + path,
      { method: body ? 'POST' : 'GET', headers, body })
    assert.equal(res.status, expected, path + ' returned ' + res.status)
    return res.headers.get('content-type').includes('json') ? res.json() : res.text()
  }
  await request('/pay/create-subscription', { plan, interval })
  const amount = prices[plan][Number(interval === 'yearly')]
  const now = Math.floor(Date.now() / 1000)
  Object.assign(sub, { status: 'active', paid_count: 1, current_start: now - 90,
    current_end: now + (interval === 'monthly' ? 30 : 365) * 86400 })
  payment = { id: 'pay_' + id, invoice_id: 'inv_' + id, amount, amount_refunded: 0,
    currency: 'INR', captured: true, status: 'captured' }
  invoice = { id: payment.invoice_id, subscription_id: sub.id, payment_id: payment.id,
    amount, amount_paid: amount, amount_due: 0, currency: 'INR', status: 'paid', billing_end: sub.current_end }
  const proof = { razorpay_subscription_id: sub.id, razorpay_payment_id: payment.id,
    razorpay_signature: sign(payment.id + '|' + sub.id, process.env.RAZORPAY_KEY_SECRET) }
  const hook = (event, expected = 200) => request('/hook', { event, payload: {
    subscription: { entity: sub }, ...(event === 'subscription.activated' ? {} : { payment: { entity: payment } })
  } }, expected)
  return { id, request, hook, verify: expected => request('/pay/verify-payment', proof, expected),
    row: () => db.get('SELECT plan,plan_expires_at FROM users WHERE id=?', [id]) }
}

for (const plan of Object.keys(prices)) for (const interval of ['monthly', 'yearly']) {
  test(plan + ' ' + interval + ': exact expiry, both delivery orders, single receipt', async () => {
    const { id, request, hook, verify, row } = await fixture(plan, interval)
    await request('/limit', {}, 429)
    if (interval === 'monthly') await verify()
    else await hook('subscription.activated')
    const expiry = new Date(sub.current_end * 1000).toISOString()
    assert.deepEqual(await row(), { plan, plan_expires_at: expiry })
    await Promise.all([verify(), hook('subscription.charged'), hook('subscription.activated')])
    assert.deepEqual(await row(), { plan, plan_expires_at: expiry })
    assert.equal(notifications, 1)
    assert.equal((await db.get('SELECT count(*) AS n FROM payment_events WHERE user_id=?', [id])).n, 1)
    const status = await request('/pay/subscription-status')
    assert.equal(status.subscription.currentPeriodEnd, expiry)
    const fresh = await request('/auth/refresh-token', {})
    assert.equal(fresh.user.plan, plan)
    assert.equal(jwt.verify(fresh.token, process.env.JWT_SECRET).planExpiresAt, expiry)
    await request('/limit', {}, 200, fresh.token)
    const expired = jwt.sign({ id, plan, planExpiresAt: new Date(Date.now()-1000).toISOString() }, process.env.JWT_SECRET)
    // A valid session can carry the previous cycle's expiry after a renewal.
    await request('/limit', {}, 200, expired)
    await db.run("UPDATE users SET plan_expires_at=datetime('now','-1 day') WHERE id=?", [id])
    await request('/limit', {}, 429, fresh.token)
  })
}

test('refuse incomplete or unrelated payments on callback and webhooks', async () => {
  const { hook, verify, row } = await fixture()
  for (const [obj, changes] of [
    [sub, { status: 'authenticated' }], [sub, { status: 'created' }], [sub, { paid_count: 0 }],
    [sub, { current_end: null }], [sub, { current_end: 1 }], [sub, { notes: { userId: 'other' } }],
    [sub, { plan_id: 'invalid' }], [payment, { status: 'authorized', captured: false }],
    [payment, { amount: 100 }], [payment, { amount_refunded: 1 }], [payment, { currency: 'USD' }],
    [payment, { invoice_id: 'wrong' }], [invoice, { amount_due: 1 }], [invoice, { amount_paid: 100 }],
    [invoice, { status: 'issued' }], [invoice, { billing_end: 123 }], [invoice, { subscription_id: 'other' }]
  ]) {
    const original = { ...obj }
    Object.assign(obj, changes)
    await verify(409)
    // Already expired deliveries can safely be acknowledged without a retry.
    const expected = changes.current_end === 1 ? 200 : 503
    await hook('subscription.charged', expected)
    await hook('subscription.activated', expected)
    assert.equal((await row()).plan, 'free')
    assert.equal(notifications, 0)
    Object.assign(obj, original)
  }
  await Promise.all([verify(), hook('subscription.charged')])
  assert.equal(notifications, 1)
})

test('renewal requires new paid invoice, stale callback cannot extend or shorten access', async () => {
  const { hook, verify, row } = await fixture('pro')
  await verify()
  const initial = await row()
  sub.current_end += 30 * 86400
  sub.paid_count++
  await hook('subscription.charged', 503)
  assert.deepEqual(await row(), initial)
  invoice.billing_end = sub.current_end
  payment.id = invoice.payment_id = 'pay_next'
  payment.invoice_id = invoice.id = 'inv_next'
  await hook('subscription.charged')
  await verify(409)
  assert.equal((await row()).plan_expires_at, new Date(sub.current_end*1000).toISOString())
  assert.equal(notifications, 2)
  await hook('subscription.cancelled')
  assert.equal((await row()).plan, 'free')
  await verify(403)
})
