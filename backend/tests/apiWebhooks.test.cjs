const test = require('node:test')
const assert = require('node:assert/strict')
const { createHmac, randomUUID } = require('node:crypto')
const { destination, publicAddress, secret, deliver, dispatch } = require('../api/jobWebhooks')
const { openTestDb } = require('./fixtures/sqlite.cjs')

test('callbacks require public HTTPS and validate all DNS records', async () => {
  for (const url of ['http://example.com/a', 'https://user@example.com', 'https://localhost/', 'https://[::1]/',
    'https://example.com:444/', 'https://example.com/?token=abc', 'https://127.0.0.1']) {
    assert.throws(() => destination(url))
  }
  const url = destination('https://hooks.example.com/callback')
  for (const ip of ['127.0.0.1', '10.0.0.1', '169.254.169.254', '192.168.1.1', '100.64.1.1']) {
    await assert.rejects(publicAddress(url, async () => ['8.8.8.8', ip]))
  }
  assert.equal(await publicAddress(url, async () => ['8.8.8.8']), '8.8.8.8')
})

test('signed payload uses exact bytes and excludes private fields', async t => {
  const old = process.env.WEBHOOK_SIGNING_KEY
  process.env.WEBHOOK_SIGNING_KEY = randomUUID()
  t.after(() => {
    if (old === undefined) delete process.env.WEBHOOK_SIGNING_KEY
    else process.env.WEBHOOK_SIGNING_KEY = old
  })
  const job = { id: randomUUID(), hook_id: randomUUID(), url: 'https://example.com/hook',
    status: 'completed', endpoint: '/merge', filename: 'private.pdf', password: 'private' }
  await deliver({ ...job, period: 'sandbox' }, async (_, raw) => {
    assert.equal(JSON.parse(raw).event, 'sandbox.conversion.completed')
    assert.equal(JSON.parse(raw).test, true)
  })
  for (const scenario of ['completed', 'failed']) {
    const result = await require('../api/jobWebhooks').testDelivery({ id: job.hook_id, url: job.url }, async () => 204, scenario)
    assert.equal(result.event.event, 'sandbox.conversion.' + scenario)
    assert.equal(result.event.simulated, true)
    assert.equal(result.delivered, true)
  }
  await deliver(job, async (url, raw, headers) => {
    const signed = headers['X-SmallPDF-Timestamp'] + '.' + raw
    const mac = createHmac('sha256', secret(job.hook_id)).update(signed).digest('hex')
    assert.equal(headers['X-SmallPDF-Signature'], 'v1=' + mac)
    assert.equal(JSON.parse(raw).event, 'conversion.completed')
    assert.equal(JSON.parse(raw).job_id, job.id)
    assert.ok(!raw.includes(job.hook_id) && !raw.includes('private'))
  })
})

test('delivery lease, retry, success and cancellation after rotation', async t => {
  const sql = await openTestDb()
  t.after(() => sql.close())
  const db = { dbRun: sql.run, dbAll: sql.all, dbGet: sql.get }
  await sql.exec("CREATE TABLE api_hooks(id,user_id,url); INSERT INTO api_hooks VALUES('hook',1,'https://example.com');" +
    "CREATE TABLE api_jobs(id,user_id,hook_id,attempts,next_attempt,delivery,expires_at);" +
    "INSERT INTO api_jobs VALUES('id',1,'hook',0,0,'pending',9999999999999)")
  let count = 0
  const fail = async () => { count++; throw Error() }
  await Promise.all([dispatch(db, fail), dispatch(db, fail)])
  assert.equal(count, 1)
  const read = () => sql.get('SELECT * FROM api_jobs')
  assert.equal((await read()).delivery, 'retrying')
  await sql.run('UPDATE api_jobs SET next_attempt=0')
  await dispatch(db, async () => { count++ })
  assert.equal((await read()).delivery, 'delivered')
  assert.equal((await read()).attempts, 2)
  await sql.exec("UPDATE api_hooks SET id='new'; UPDATE api_jobs SET next_attempt=0")
  await dispatch(db, fail)
  assert.equal((await read()).delivery, 'cancelled')
  assert.equal(count, 2)
})
