const test = require('node:test')
const assert = require('node:assert/strict')
const { openTestDb } = require('./fixtures/sqlite.cjs')
const { initUsersTable } = require('../auth/userSchema')
const { rateLimitKey } = require('../middleware/rateLimitKey')

test('rate limit groups compressed and expanded IPv6 by /64', () => {
  assert.equal(rateLimitKey({ ip: '2001:0db8:0:0:ffff:0000:0000:0001' }), '2001:db8::/64')
  assert.equal(rateLimitKey({ ip: '2001:db8::1' }), '2001:db8::/64')
  assert.equal(rateLimitKey({ clientIP: '2001:db8:0:1::1', ip: '::1' }), '2001:db8:0:1::/64')
  assert.equal(rateLimitKey({ ip: '::ffff:192.0.2.1' }), '192.0.2.1')
  assert.equal(rateLimitKey({ ip: '::ffff:c000:201' }), '192.0.2.1')
  assert.equal(rateLimitKey({ ip: '192.0.2.1' }), '192.0.2.1')
  assert.equal(rateLimitKey({}), 'unknown')
})

test('older user tables get reminder and expiry columns without losing rows on restart', async t => {
  const db = await openTestDb()
  t.after(() => db.close())
  await db.exec(`CREATE TABLE users (id INTEGER PRIMARY KEY, email TEXT, reset_token TEXT, email_verify_token TEXT);
    INSERT INTO users(id, email) VALUES(1, 'demo@example.invalid')`)
  const { run, all } = db
  await initUsersTable(run, all)
  await initUsersTable(run, all)
  const user = await db.get('SELECT * FROM users WHERE id=1')
  assert.equal(user.email, 'demo@example.invalid')
  assert.equal(user.plan_expires_at, null)
  assert.equal(user.razorpay_subscription_id, null)
})
