const test = require('node:test')
const assert = require('node:assert/strict')
const { once } = require('node:events')
const { promisify } = require('node:util')
const express = require('express')
const jwt = require('jsonwebtoken')
const sqlite3 = require('sqlite3')

test('local exports share the daily conversion allowance with server tools', async t => {
  const db = new sqlite3.Database(':memory:')
  const dbRun = promisify(db.run.bind(db))
  const dbGet = promisify(db.get.bind(db))
  await dbRun('CREATE TABLE rate_limits (bucket TEXT, ident TEXT, count INTEGER, expires_at INTEGER, PRIMARY KEY(bucket, ident))')
  process.env.JWT_SECRET = 'local-usage-test-only'
  require.cache[require.resolve('../database')] = { exports: { dbRun, dbGet } }
  const { dailyConversionLimiter } = require('../middleware/sqliteRateStore')
  const app = express()
  app.use(express.json())
  require('../routes/localPdfUsage')({ app, dailyConversionLimiter })
  app.post('/other', dailyConversionLimiter(), (_, res) => res.sendStatus(204))
  const server = app.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => { server.close(); db.close() })

  async function use(tool, plan, device) {
    const headers = { 'Content-Type': 'application/json', 'X-Client-Id': device }
    if (plan) headers.Authorization = 'Bearer ' + jwt.sign({ id: 42, plan }, process.env.JWT_SECRET)
    const path = tool === 'other' ? '/other' : '/api/local-pdf-usage'
    return fetch('http://127.0.0.1:' + server.address().port + path, {
      method: 'POST', headers, body: JSON.stringify({ tool }),
    })
  }

  for (const plan of [null, 'free']) {
    const device = 'client-' + (plan || 'guest')
    assert.equal((await use('invalid', plan, device)).status, 400)
    for (const tool of ['other', 'sign-pdf', 'add-watermark-pdf', 'sign-pdf', 'add-watermark-pdf']) {
      assert.equal((await use(tool, plan, device)).status, 204)
    }
    for (const tool of ['sign-pdf', 'add-watermark-pdf', 'other']) {
      const response = await use(tool, plan, device)
      assert.equal(response.status, 429)
      const data = await response.json()
      assert.equal(data.error, 'DAILY_LIMIT_EXCEEDED')
      assert.equal(data.limit, 5)
      assert.equal(data.isGuest, !plan)
    }
    for (const paid of ['starter', 'pro']) {
      assert.equal((await use('sign-pdf', paid, device)).status, 204)
      assert.equal((await use('add-watermark-pdf', paid, device)).status, 204)
    }
  }
  await dbRun('UPDATE rate_limits SET expires_at = 0')
  assert.equal((await use('sign-pdf', 'free', 'client-free')).status, 204)
})
