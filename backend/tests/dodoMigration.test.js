// Run with node --test in an isolated worker. No app database or external calls.
const { test, before, after } = require('node:test')
const assert = require('node:assert/strict')
const crypto = require('node:crypto')
const { openTestDb } = require('./fixtures/sqlite.cjs')
let db
before(async () => {
  db = await openTestDb()
  await db.exec(`
  CREATE TABLE api_dodo_sessions(intent TEXT, remote_id TEXT);
  CREATE TABLE users(id INTEGER PRIMARY KEY, plan TEXT, plan_expires_at TEXT, name TEXT, email TEXT);
  CREATE TABLE subscriptions(id INTEGER PRIMARY KEY, user_id INTEGER, gateway TEXT,
    gateway_subscription_id TEXT, plan TEXT, status TEXT, current_period_end TEXT,
    cancel_at_period_end INTEGER, created_at TEXT, updated_at TEXT);
  INSERT INTO users VALUES(1,'pro','2090-01-01',NULL,NULL),(2,'free',NULL,NULL,NULL);
  INSERT INTO subscriptions VALUES(1,1,'lemonsqueezy','old','pro','active','2090-01-01',0,NULL,NULL);
  `)
})
after(() => db?.close())
function stub(path, exports) {
  const id = require.resolve(path)
  require.cache[id] = { id, loaded: true, exports }
}
stub('../database', {
  dbGet: (sql, args) => db.get(sql, args || []),
  dbRun: (sql, args) => db.run(sql, args),
})
stub('../middleware/authMiddleware', { requireAuth: () => {} })
stub('../admin/paymentLog', { recordPayment: () => {} })
stub('../payments/emailService', {})
Object.assign(process.env, {
  DODO_MODE: 'live', DODO_API_KEY: 'dodo_test_mock', DODO_WEBHOOK_SECRET: 'sandbox',
  DODO_LIVE_API_KEY: 'mock', DODO_LIVE_WEBHOOK_SECRET: 'secret',
  DODO_PRODUCT_STARTER_MONTHLY: 'sm', DODO_PRODUCT_STARTER_YEARLY: 'sy',
  DODO_PRODUCT_PRO_MONTHLY: 'pm', DODO_PRODUCT_PRO_YEARLY: 'py',
  LEMONSQUEEZY_WEBHOOK_SECRET: 'legacy',
})
delete process.env.DODO_PRODUCT_STARTER_MONTHLY_IDN
const products = [
  ['starter', 'monthly', 'pdt_0NuP9zoy2g0EDAuqlwEq1'],
  ['starter', 'yearly', 'pdt_0NuPA8ERBIYCZcSS4c9hk'],
  ['pro', 'monthly', 'pdt_0NuPAE0LdA6XeQRtytX2y'],
  ['pro', 'yearly', 'pdt_0NuPAKCs2mXCfb8eT5mcx'],
]
process.env.DODO_MODE = 'test'
const sandbox = require('../payments/dodoRoutes')
delete require.cache[require.resolve('../payments/dodoRoutes')]
process.env.DODO_MODE = 'live'
delete process.env.DODO_LIVE_WEBHOOK_SECRET
const incomplete = require('../payments/dodoRoutes')
delete require.cache[require.resolve('../payments/dodoRoutes')]
process.env.DODO_LIVE_WEBHOOK_SECRET = 'secret'
const dodo = require('../payments/dodoRoutes')
test('a missing live secret cannot fall back to the sandbox secret', () => {
  assert.equal(incomplete.liveReady(), false)
})
test('test and live products are isolated', () => {
  assert.equal(sandbox.liveReady(), false)
  assert.equal(sandbox.getPlanFromProduct('pm').plan, 'pro')
  assert.equal(dodo.getPlanFromProduct('pm'), null)
  for (const [, , id] of products) assert.equal(sandbox.getPlanFromProduct(id), null)
})
const regionalProducts = products.map(([plan, interval]) => {
  const key = ('DODO_PRODUCT_' + plan + '_' + interval + '_IDN').toUpperCase()
  const id = 'pdt_idn_' + plan + '_' + interval
  process.env[key] = id
  return [plan, interval, id, 'id']
})
delete require.cache[require.resolve('../payments/dodoRoutes')]
const regional = require('../payments/dodoRoutes')
const lemon = require('../payments/lemonSqueezyRoutes')
const user = id => db.get('SELECT * FROM users WHERE id=?', [id])
function response() {
  return { code: 200, status(n) { this.code = n; return this }, json() {}, sendStatus(n) { this.code = n } }
}
async function deliver(type, userId, end, product = products[2][2], expected = 200, gateway = dodo) {
  const body = Buffer.from(JSON.stringify({ type: 'subscription.' + type, data: {
    subscription_id: 'sub_' + userId, product_id: product, metadata: { user_id: String(userId) },
    next_billing_date: end,
  } }))
  const id = crypto.randomUUID()
  const ts = Math.floor(Date.now() / 1000)
  const sig = crypto.createHmac('sha256', 'secret').update(id + '.' + ts + '.').update(body).digest('base64')
  const res = response()
  await gateway.webhookHandler({ body, headers: {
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
  for (const [plan, interval, id, region] of [...products, ...regionalProducts]) {
    const res = response()
    await regional.createCheckout({ user: { id: 2, email: 'test@example.com' }, body: { plan, interval, region } }, res)
    assert.equal(res.code, 200)
    assert.equal(options.headers.Authorization, 'Bearer mock')
    assert.equal(options.hostname, 'live.dodopayments.com')
    assert.equal(options.path, '/checkouts')
    assert.equal(cart.product_cart[0].product_id, id)
    assert.equal(cart.metadata.user_id, '2')
    assert.deepEqual(regional.getPlanFromProduct(id), { plan, interval })
  }
})
test('regional readiness and duplicate purchase guard', async () => {
  assert.equal(dodo.liveReady(), true)
  assert.equal(dodo.liveReady('id'), false)
  const res = response()
  await dodo.createCheckout({ user: { id: 1 }, body: { plan: 'pro' } }, res)
  assert.equal(res.code, 409)
})
test('Dodo events leave a legacy Pro account intact and its invoice still renews Pro', async () => {
  const before = await user(1)
  for (const event of ['failed', 'active', 'cancelled', 'expired']) {
    await deliver(event, 1, '2089-01-01', products[0][2])
    assert.deepEqual(await user(1), before)
  }
  await legacy('subscription_payment_success', 1, 'invoice', { subscription_id: 'old', renews_at: '2091-01-01' })
  assert.equal((await user(1)).plan, 'pro')
  assert.equal((await user(1)).plan_expires_at, '2091-01-01')
})
test('Dodo activation, renewal, stale events and paid-through cancellation', async () => {
  await deliver('active', 2, '2090-01-01', 'unknown', 422)
  assert.equal((await user(2)).plan, 'free')
  await deliver('renewed', 2, '2090-01-01')
  await deliver('active', 2, '2090-01-01')
  assert.equal((await user(2)).plan, 'pro')
  await deliver('renewed', 2, '2091-01-01')
  await deliver('active', 2, '2090-01-01')
  await deliver('cancelled', 2, '2091-01-01')
  await legacy('subscription_expired', 2, 'former', { ends_at: '2020-01-01' })
  assert.equal((await user(2)).plan, 'pro')
  assert.equal((await user(2)).plan_expires_at, '2091-01-01')
})

test('first Pro monthly and yearly activations reach the refreshed account and token', async () => {
  await db.exec('ALTER TABLE users ADD COLUMN avatar TEXT; ALTER TABLE users ADD COLUMN created_at TEXT; ALTER TABLE users ADD COLUMN last_login_at TEXT')
  process.env.JWT_SECRET = crypto.randomUUID()
  const { router } = require('../auth/authRoutes')
  const refresh = router.stack.find(layer => layer.route?.path === '/refresh-token').route.stack.at(-1).handle
  for (const [id, product, months] of [[3, products[2][2], 1], [4, products[3][2], 12]]) {
    await db.run("INSERT INTO users(id,plan) VALUES(?, 'free')", [id])
    const end = new Date()
    end.setUTCMonth(end.getUTCMonth() + months)
    const expiry = end.toISOString()
    await deliver('active', id, expiry, product)
    assert.equal((await user(id)).plan, 'pro')
    assert.equal((await user(id)).plan_expires_at, expiry)
    const sub = await db.get("SELECT status, plan FROM subscriptions WHERE gateway='dodo' AND user_id=?", [id])
    assert.equal(sub.status, 'active')
    assert.equal(sub.plan, 'pro')
    const res = response()
    let result
    res.json = data => { result = data }
    await refresh({user:{id, plan:'free'}}, res)
    assert.equal(res.code, 200)
    assert.equal(result.user.plan, 'pro')
    const token = require('jsonwebtoken').verify(result.token, process.env.JWT_SECRET)
    assert.equal(token.id, id)
    assert.equal(token.plan, 'pro')
  }
})

test('Indonesia Starter and Pro activate from the regional subscription IDs', async () => {
  assert.equal(regional.liveReady('id'), true)
  for (const [index, [plan, interval, product]] of regionalProducts.entries()) {
    const id = 10 + index
    await db.run("INSERT INTO users(id,plan) VALUES(?, 'free')", [id])
    const end = interval === 'monthly' ? '2090-02-01' : '2091-01-01'
    await deliver('active', id, end, product, 200, regional)
    assert.equal((await user(id)).plan, plan)
    assert.equal((await user(id)).plan_expires_at, end)
  }
})
