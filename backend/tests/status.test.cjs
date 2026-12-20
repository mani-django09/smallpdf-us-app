const test = require('node:test')
const assert = require('node:assert/strict')
const { classify, summary, inspect, register } = require('../api/status')
const { transitions, readStatus } = require('../statusWatcher')
const { openTestDb } = require('./fixtures/sqlite.cjs')

const ok = { running: 0, concurrency: 2, waiting: 0, capacity: 20 }
const metrics = { total: 10, failed: 0, stalled: 0, overdue: 0 }

test('queue, database, HTTP probe, webhook and conversion states are independent', () => {
  assert.equal(classify(null, ok, metrics).api, 'outage')
  assert.equal(classify(1501, ok, null).database, 'outage')
  assert.equal(classify(1501, ok, metrics).api, 'degraded')
  assert.equal(classify(1, { ...ok, engine: 'bullmq', redis: true, workers: 0 }, metrics).queue, 'outage')
  assert.equal(classify(1, { ...ok, waiting: 18 }, metrics).queue, 'degraded')
  assert.equal(classify(1, ok, { ...metrics, failed: 10 }).conversions, 'outage')
  assert.equal(classify(1, ok, { ...metrics, failed: 1 }).conversions, 'degraded')
  assert.equal(classify(1, ok, { ...metrics, overdue: 1 }).webhooks, 'degraded')
})

test('observed uptime excludes missing checks and gaps do not imply recovery', () => {
  const now = Date.UTC(2026, 4, 1, 12)
  const sample = (ago, status) => ({ at: now - ago * 60000, checks: { api: status }, status, latency: 15 })
  assert.equal(summary([], now).uptime, null)
  const data = summary([sample(43200, 'outage'), sample(15, 'degraded'), sample(4, 'operational'),
    sample(3, 'degraded'), sample(2, 'outage'), sample(1, 'operational')], now)
  assert.equal(data.uptime, 80)
  assert.equal(data.daily.at(-1).checks, 5)
  assert.equal(data.daily.at(-2).checks, 0)
  assert.equal(data.incidents.length, 2)
  assert.equal(data.incidents[1].interrupted, true)
  assert.equal(data.incidents[0].resolved, now - 60000)
  assert.equal(data.incidents[0].status, 'outage')
  assert.deepEqual(data.incidents[0].affected, ['api'])
})

test('SQLite signals exclude 4xx, detect stuck jobs and overdue batch dispatch, fail stale readiness', async t => {
  const sql = await openTestDb()
  t.after(() => sql.close())
  const db = { dbGet: sql.get, dbRun: sql.run, dbAll: sql.all }
  await sql.exec(`CREATE TABLE api_jobs(created_at INTEGER, finished_at INTEGER, next_attempt INTEGER);
    CREATE TABLE api_batches(next_attempt INTEGER);
    CREATE TABLE api_keys(id INTEGER, key_prefix TEXT);
    INSERT INTO api_keys VALUES(1,'sk_live_demo'),(2,'sk_test_demo');
    CREATE TABLE api_requests(status INTEGER, finished_at INTEGER,key_id INTEGER);
    INSERT INTO api_jobs VALUES(1,NULL,NULL);
    INSERT INTO api_batches VALUES(2);
    INSERT INTO api_requests VALUES(402,999999,1),(200,999999,1),(503,999999,1),(500,2,1),(500,999999,2);`)
  assert.deepEqual(await inspect(db, 1000000), { total: 2, failed: 1, stalled: 1, overdue: 1 })
  const routes = {}
  const config = { app: { get: (path, fn) => { routes[path] = fn } }, db }
  await register(config)
  await sql.run("INSERT INTO api_status_samples VALUES(?,?,'operational',5,'{}')", [Math.floor(Date.now()/60000), Date.now()-150000])
  await register(config)
  const res = { set() { return this }, status(code) { this.code = code; return this }, json(body) { this.body = body } }
  routes['/api/status/ready']({}, res)
  assert.equal(res.code, 503)
  assert.equal(res.body.status, 'unknown')
})

test('watcher handles bad responses, debounces changes, retries delivery and notifies recovery once', async () => {
  const read = body => readStatus('https://example.invalid', async () => ({ ok: true, json: async () => body }))
  assert.equal(await read({ checkedAt: 0, status: 'operational' }), 'outage')
  assert.equal(await read({ checkedAt: Date.now(), status: 'degraded' }), 'degraded')
  assert.equal(await readStatus('unused', async () => { throw Error() }), 'outage')
  const sent = []
  let fail = true
  const notify = transitions(async s => {
    if (fail) { fail = false; throw Error('SMTP') }
    sent.push(s)
  })
  await notify('outage')
  await assert.rejects(notify('outage'))
  for (const s of ['outage','outage','operational','operational','operational']) await notify(s)
  assert.deepEqual(sent, ['outage','operational'])
})
