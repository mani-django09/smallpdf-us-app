// Run with node --test in an isolated worker. No app database or external calls.
const { test } = require('node:test')
const assert = require('node:assert/strict')
const crypto = require('node:crypto')
const { DatabaseSync } = require('node:sqlite')
const db = new DatabaseSync(':memory:')
db.exec(`
  CREATE TABLE users(id INTEGER PRIMARY KEY, plan TEXT, plan_expires_at TEXT, name TEXT, email TEXT);
  CREATE TABLE subscriptions(id INTEGER PRIMARY KEY, user_id INTEGER, gateway TEXT,
    gateway_subscription_id TEXT, plan TEXT, status TEXT, current_period_end TEXT,
    cancel_at_period_end INTEGER, created_at TEXT, updated_at TEXT);
  INSERT INTO users VALUES(1,'pro','2090-01-01',NULL,NULL),(2,'free',NULL,NULL,NULL);
  INSERT INTO subscriptions VALUES(1,1,'lemonsqueezy','old','pro','active','2090-01-01',0,NULL,NULL);
`)
function stub(path, exports) {
  const id = require.resolve(path)
  require.cache[id] = { id, loaded: true, exports }
}
stub('../database', {
  dbGet: async (sql, args) => db.prepare(sql).get(...args),
  dbRun: async (sql, args) => db.prepare(sql).run(...args),
})
stub('../middleware/authMiddleware', { requireAuth: () => {} })
stub('../admin/paymentLog', { recordPayment: () => {} })
stub('../payments/emailService', {})
Object.assign(process.env, {
  DODO_MODE: 'live', DODO_API_KEY: 'mock', DODO_WEBHOOK_SECRET: 'secret',
  DODO_PRODUCT_STARTER_MONTHLY: 'sm', DODO_PRODUCT_STARTER_YEARLY: 'sy',
  DODO_PRODUCT_PRO_MONTHLY: 'pm', DODO_PRODUCT_PRO_YEARLY: 'py',
  LEMONSQUEEZY_WEBHOOK_SECRET: 'legacy',
})
delete process.env.DODO_PRODUCT_STARTER_MONTHLY_IDN
const dodo = require('../payments/dodoRoutes')
const lemon = require('../payments/lemonSqueezyRoutes')
const user = id => db.prepare('SELECT * FROM users WHERE id=?').get(id)
function response() {
  return { code: 200, status(n) { this.code = n; return this }, json() {}, sendStatus(n) { this.code = n } }
}
async function deliver(type, userId, end, product = 'pm', expected = 200) {
  const body = Buffer.from(JSON.stringify({ type: 'subscription.' + type, data: {
    subscription_id: 'sub_' + userId, product_id: product, metadata: { user_id: String(userId) },
    next_billing_date: end,
  } }))
  const id = crypto.randomUUID()
  const ts = Math.floor(Date.now() / 1000)
  const sig = crypto.createHmac('sha256', 'secret').update(id + '.' + ts + '.').update(body).digest('base64')
  const res = response()
  await dodo.webhookHandler({ body, headers: {
    'webhook-id': id, 'webhook-timestamp': String(ts), 'webhook-signature': 'v1,' + sig,
  } }, res)
  assert.equal(res.code, expected)
}
async function legacy(event_name, user_id, id, attributes) {
  const body = Buffer.from(JSON.stringify({ meta: { event_name, custom_data: { user_id } }, data: { id, attributes } }))
  const sig = crypto.createHmac('sha256', 'legacy').update(body).digest('hex')
  const res = response()
  await lemon.webhookHandler({ body, headers: { 'x-signature': sig } }, res)
  assert.equal(res.code, 200)
}
test('new checkout uses the live Dodo host and correct product without a network call', async t => {
  const { EventEmitter } = require('node:events')
  let options, cart
  t.mock.method(require('node:https'), 'request', (opts, callback) => {
    options = opts
    const request = new EventEmitter()
    request.setTimeout = () => {}
    request.write = payload => { cart = JSON.parse(payload) }
    request.end = () => {
      const response = new EventEmitter()
      response.statusCode = 200
      callback(response)
      response.emit('data', JSON.stringify({ checkout_url: 'https://checkout.example' }))
      response.emit('end')
    }
    return request
  })
  const res = response()
  await dodo.createCheckout({ user: { id: 2, email: 'test@example.com' }, body: { plan: 'pro', interval: 'yearly' } }, res)
  assert.equal(res.code, 200)
  assert.equal(options.hostname, 'live.dodopayments.com')
  assert.equal(options.path, '/checkouts')
  assert.equal(cart.product_cart[0].product_id, 'py')
  assert.equal(cart.metadata.user_id, '2')
})
test('regional readiness and duplicate purchase guard', async () => {
  assert.equal(dodo.liveReady(), true)
  assert.equal(dodo.liveReady('id'), false)
  const res = response()
  await dodo.createCheckout({ user: { id: 1 }, body: { plan: 'pro' } }, res)
  assert.equal(res.code, 409)
})
test('Dodo events leave a legacy Pro account intact and its invoice still renews Pro', async () => {
  const before = user(1)
  for (const event of ['failed', 'active', 'cancelled', 'expired']) {
    await deliver(event, 1, '2089-01-01', 'sm')
    assert.deepEqual(user(1), before)
  }
  await legacy('subscription_payment_success', 1, 'invoice', { subscription_id: 'old', renews_at: '2091-01-01' })
  assert.equal(user(1).plan, 'pro')
  assert.equal(user(1).plan_expires_at, '2091-01-01')
})
test('Dodo activation, renewal, stale events and paid-through cancellation', async () => {
  await deliver('active', 2, '2090-01-01', 'unknown', 422)
  assert.equal(user(2).plan, 'free')
  await deliver('renewed', 2, '2090-01-01')
  await deliver('active', 2, '2090-01-01')
  assert.equal(user(2).plan, 'pro')
  await deliver('renewed', 2, '2091-01-01')
  await deliver('active', 2, '2090-01-01')
  await deliver('cancelled', 2, '2091-01-01')
  await legacy('subscription_expired', 2, 'former', { ends_at: '2020-01-01' })
  assert.equal(user(2).plan, 'pro')
  assert.equal(user(2).plan_expires_at, '2091-01-01')
})
