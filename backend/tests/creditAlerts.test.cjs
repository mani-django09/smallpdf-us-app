const test = require('node:test')
const assert = require('node:assert/strict')
const { openTestDb } = require('./fixtures/sqlite.cjs')
const alerts = require('../api/creditAlerts')

test('low credit alerts skip unverified and suspended accounts, retry SMTP and reset after refill', async t => {
  const sql = await openTestDb()
  t.after(() => sql.close())
  await sql.exec(`CREATE TABLE users(id INTEGER PRIMARY KEY,email TEXT,email_verified INTEGER,is_banned INTEGER);
    CREATE TABLE api_wallets(user_id INTEGER PRIMARY KEY,balance INTEGER);
    INSERT INTO users VALUES(1,'owner@example.invalid',1,0),(2,'unverified@example.invalid',0,0),(3,'banned@example.invalid',1,1);
    INSERT INTO api_wallets VALUES(1,10),(2,10),(3,10);` + require('../api/subscriptionSchema'))
  await sql.exec('INSERT INTO api_billing_prefs(user_id,notify) VALUES(1,1),(2,1),(3,1)')
  const messages = []
  let fail = true
  const transport = () => ({
    async sendMail(message) {
      if (fail) throw Error('offline')
      messages.push(message)
    },
  })
  const run = () => alerts({ dbAll: sql.all, dbRun: sql.run }, transport, 'test@example.invalid')
  await run()
  fail = false
  await run()
  assert.equal(messages.length, 0)
  await sql.exec('UPDATE api_billing_prefs SET retry_at=0')
  await Promise.all([run(), run()])
  assert.deepEqual(messages.map(m => m.to), ['owner@example.invalid'])
  await sql.exec('UPDATE api_billing_prefs SET retry_at=0')
  await run()
  assert.equal(messages.length, 1)
  await sql.exec('UPDATE api_wallets SET balance=150 WHERE user_id=1; UPDATE api_wallets SET balance=50 WHERE user_id=1')
  await run()
  assert.equal(messages.length, 2)
})
