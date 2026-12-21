const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const os = require('node:os')
const net = require('node:net')
const { once } = require('node:events')
const { spawn } = require('node:child_process')
const { randomUUID } = require('node:crypto')
const { setTimeout: pause } = require('node:timers/promises')
const { openTestDb } = require('./fixtures/sqlite.cjs')
const { PDFDocument } = require('pdf-lib')
const copyBackend = require('./fixtures/copyBackend.cjs')

async function startApi(t, mockCallback = false, billing = false) {
  const secret = randomUUID()
  const adminPassword = randomUUID()
  const root = path.resolve(__dirname, '..')
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'smallpdf-routes-'))
  let child
  t.after(async () => {
    if (child?.pid && child.exitCode === null && !child.signalCode) {
      const closed = once(child, 'close')
      child.kill()
      await closed
    }
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 3 })
  })
  copyBackend(root, dir)
  const probe = net.createServer().listen(0, '127.0.0.1')
  await once(probe, 'listening')
  const port = probe.address().port
  await new Promise(resolve => probe.close(resolve))
  const base = 'http://127.0.0.1:' + port
  const preload = mockCallback ? ['--require', path.join(__dirname, 'fixtures/callbackTransport.cjs')] : []
  if (billing) preload.push("--require", path.join(__dirname, "fixtures/billingTransport.cjs"))
  child = spawn(process.execPath, [...preload, 'server.js'], {
    cwd: dir, windowsHide: true,
    env: {
      PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, HOME: dir, TEMP: dir, TMP: dir,
      NODE_PATH: path.join(root, 'node_modules'), PORT: String(port), BIND_HOST: '127.0.0.1',
      ...(billing && { RAZORPAY_KEY_ID: 'rzp_test_local', RAZORPAY_KEY_SECRET: secret, RAZORPAY_WEBHOOK_SECRET: secret, API_CREDIT_CHECKOUT: 'test', API_SUBSCRIPTIONS: 'test', DODO_MODE: 'test', FRONTEND_URL: 'http://localhost:3000', DODO_API_KEY: 'dodo_test_fake', DODO_WEBHOOK_SECRET: secret, API_DODO_SUBSCRIPTIONS: 'test' }),
      API_DODO_PACKS: 'test', JWT_SECRET: secret, ADMIN_USERNAME: 'test-admin', ADMIN_PASSWORD: adminPassword,
    },
  })
  let logs = ''
  child.on('error', err => { logs += err.message })
  for (const stream of [child.stdout, child.stderr]) stream.on('data', chunk => { logs += chunk })
  let health
  for (let i = 0; i < 100 && child.exitCode === null; i++) {
    health = await fetch(base + '/api/health').then(r => r.json()).catch(() => null)
    if (health) break
    await pause(200)
  }
  assert.equal(health?.status, 'ok', logs)
  assert.ok(health.conversions)
  assert.match(logs, /Database schema ready[\s\S]*Server running/)
  return { base, dir, secret, adminPassword, output: () => logs }
}

async function mergeForm() {
  const form = new FormData()
  for (const width of [320, 480]) {
    const doc = await PDFDocument.create()
    doc.addPage([width, 600])
    form.append('files', new Blob([await doc.save()], { type: 'application/pdf' }), width + '.pdf')
  }
  return form
}

test('isolated API registers routes, merges PDFs in order and deletes the guest result', { timeout: 45000 }, async t => {
  const { base, dir, output } = await startApi(t)
  let status
  for (let i = 0; i < 50; i++) {
    status = await (await fetch(base + '/api/status')).json()
    if (status.checkedAt) break
    await pause(100)
  }
  assert.equal(status.status, 'operational', JSON.stringify(status.services) + output())
  assert.equal(status.daily.length, 30)
  assert.equal(status.services.conversions, 'idle')
  assert.equal(status.uptime, 100)
  assert.equal((await fetch(base + '/api/status/ready')).status, 200)
  assert.doesNotMatch(JSON.stringify(status), /key_id|user_id|email|filename|redis|workers/)
  const db = await openTestDb(path.join(dir, 'database.sqlite'), true)
  try {
    const tables = (await db.all("SELECT name FROM sqlite_master WHERE type='table'")).map(r => r.name)
    for (const table of ['users', 'activity_logs', 'ip_analytics', 'rate_limits', 'user_files', 'api_keys', 'api_usage']) {
      assert.ok(tables.includes(table), table)
    }
    for (const ip of ['2001:db8::1', '2001:0db8:0:0:1234::5', '2001:db8:0:1::1']) {
      const response = await fetch(base + '/api/health', { headers: { 'X-Real-IP': ip } })
      assert.equal(response.status, 200)
    }
    const hits = ip => db.get("SELECT count FROM rate_limits WHERE bucket='api' AND ident=?", [ip])
    assert.equal((await hits('2001:db8::/64')).count, 2)
    assert.equal((await hits('2001:db8:0:1::/64')).count, 1)
  } finally {
    await db.close()
  }
  assert.equal((await fetch(base + '/api/admin/dash/conversion-queue')).status, 401)
  const response = await fetch(base + '/api/merge-pdf', { method: 'POST', body: await mergeForm() })
  assert.equal(response.status, 200, output())
  const result = await response.json()
  assert.ok(result.guestDeleteToken)
  const download = await fetch(base + result.downloadUrl)
  assert.equal(download.status, 200)
  const pdf = await PDFDocument.load(await download.arrayBuffer())
  assert.deepEqual(pdf.getPages().map(p => p.getWidth()), [320, 480])
  const deleted = await fetch(base + '/api/guest-file', {
    method: 'DELETE', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ token: result.guestDeleteToken }),
  })
  assert.equal(deleted.status, 200)
  assert.equal((await fetch(base + result.downloadUrl)).status, 404)
  assert.doesNotMatch(output(), /ExperimentalWarning|ERR_ERL_|ValidationError|SQLITE_ERROR|no such (table|column)|cleanup error|Skipping temp sweep/i)
})

test('batch admission, partial failure, grouped merge, retry, webhook and ownership', { timeout: 60000 }, async t => {
  const { base, dir, secret, output } = await startApi(t, true)
  const db = await openTestDb(path.join(dir, 'database.sqlite'))
  try {
    const { lastID } = await db.run('INSERT INTO users(name,email,password_hash,plan) VALUES(?,?,?,?)',
      ['Batch', randomUUID() + '@example.invalid', 'unused', 'free'])
    const auth = { Authorization: 'Bearer ' + require('jsonwebtoken').sign({ id: lastID }, secret, { expiresIn: '5m' }) }
    const account = base + '/api/keys'
    const key = async () => ({ 'X-API-Key': (await (await fetch(account, { method: 'POST', headers: auth })).json()).key })
    const headers = await key()
    const other = await key()
    const submit = (operation, body) => fetch(base + '/api/v1/batches/' + operation, { method: 'POST', headers, body })
    async function wait(response) {
      assert.equal(response.status, 202, output())
      const batch = await response.json()
      for (let n = 0; n < 100; n++) {
        const info = await (await fetch(base + batch.status_url, { headers })).json()
        if (info.finished_at) return info
        await pause(100)
      }
      assert.fail(output())
    }
    const config = await fetch(account + '/webhook', { method: 'PUT', headers: { ...auth, 'Content-Type': 'application/json' },
      body: JSON.stringify({ url: 'https://receiver.example.invalid/events' }) })
    assert.equal(config.status, 200)
    await db.run('UPDATE api_keys SET quota_override=1')
    assert.equal((await submit('rotate', await mergeForm())).status, 429)
    assert.equal((await db.all('SELECT * FROM api_jobs')).length, 0)
    await db.run('UPDATE api_keys SET quota_override=5')
    const form = await mergeForm()
    form.append('files', new Blob(['not a PDF']), 'private.txt')
    const batch = await wait(await submit('rotate?webhook=true', form))
    assert.equal(batch.status, 'partial', JSON.stringify(batch) + output())
    assert.equal(batch.progress, 100)
    assert.deepEqual(batch.items.map(i => i.status), ['completed', 'completed', 'failed'])
    assert.equal(batch.failed, 1)
    assert.equal(batch.completed, 2)
    assert.ok(!JSON.stringify(batch).includes('private.txt'))
    for (const url of [batch.status_url, batch.zip_url, batch.csv_url, batch.items[0].download_url]) {
      assert.equal((await fetch(base + url, { headers: other })).status, 404)
    }
    const csv = await (await fetch(base + batch.csv_url, { headers })).text()
    assert.match(csv, /failed,BAD_INPUT/)
    const zip = Buffer.from(await (await fetch(base + batch.zip_url, { headers })).arrayBuffer())
    assert.ok(zip.includes('001-rotated.pdf') && zip.includes('002-rotated.pdf') && !zip.includes('003-'))
    const retry = 'rotate?retry_of=' + batch.batch_id
    assert.equal((await submit(retry, await mergeForm())).status, 409)
    const fixed = new FormData()
    fixed.append('files', (await mergeForm()).get('files'))
    assert.equal((await wait(await submit(retry, fixed))).completed, 1)
    const group = await mergeForm()
    assert.equal((await submit('merge', group)).status, 400)
    group.append('groups', '2')
    const merged = await wait(await submit('merge', group))
    const pdf = await fetch(base + merged.items[0].download_url, { headers })
    assert.equal((await PDFDocument.load(await pdf.arrayBuffer())).getPageCount(), 2)
    const callback = path.join(dir, 'callback.json')
    for (let i = 0; i < 80 && !fs.existsSync(callback); i++) await pause(100)
    const event = JSON.parse(JSON.parse(fs.readFileSync(callback)).body)
    assert.equal(event.event, 'batch.partial')
    assert.equal(event.batch_id, batch.batch_id)
    const usage = await (await fetch(account + '/analytics', { headers: auth })).json()
    assert.equal(usage.usage.used, 4)
    const dashboard = await (await fetch(account + '/jobs', { headers: auth })).json()
    assert.equal(dashboard.batches.length, 3)
    assert.equal(dashboard.jobs.length, 0)
    await db.run('UPDATE api_batches SET expires_at=0')
    assert.equal((await fetch(base + batch.zip_url, { headers })).status, 404)
  } finally { await db.close() }
})

test('async conversions, account isolation, quota and result downloads', { timeout: 60000 }, async t => {
  const { base, dir, secret, output } = await startApi(t, true)
  const db = await openTestDb(path.join(dir, 'database.sqlite'))
  try {
    const { lastID } = await db.run('INSERT INTO users(name,email,password_hash,plan) VALUES(?,?,?,?)',
      ['Async', randomUUID() + '@example.invalid', 'unused', 'free'])
    const auth = { Authorization: 'Bearer ' + require('jsonwebtoken').sign({ id: lastID }, secret, { expiresIn: '5m' }) }
    const dashboard = base + '/api/keys'
    async function key() {
      return { 'X-API-Key': (await (await fetch(dashboard, { method: 'POST', headers: auth })).json()).key }
    }
    const headers = await key()
    const other = await key()
    const submit = (body, suffix = '') => fetch(base + '/api/v1/merge?async=true' + suffix, { method: 'POST', headers, body })
    const wait = async response => {
      assert.equal(response.status, 202, output())
      const job = await response.json()
      for (let i = 0; i < 80; i++) {
        const current = await (await fetch(base + job.status_url, { headers })).json()
        if (current.finished_at) return current
        await pause(100)
      }
      assert.fail(output())
    }
    assert.equal((await submit(await mergeForm(), '&webhook=true')).status, 400)
    const configure = url => fetch(dashboard + '/webhook', {
      method: 'PUT', headers: { ...auth, 'Content-Type': 'application/json' }, body: JSON.stringify({ url }),
    })
    assert.equal((await configure('https://localhost/events')).status, 400)
    const hook = await (await configure('https://receiver.example.invalid/events')).json()
    assert.ok(hook.secret)
    const failed = await wait(await submit())
    assert.equal(failed.status, 'failed')
    assert.equal(failed.code, 'BAD_INPUT')
    assert.equal((await fetch(base + failed.status_url + '/result', { headers })).status, 409)
    await db.run('UPDATE api_keys SET quota_override=1')
    const done = await wait(await submit(await mergeForm(), '&webhook=true'))
    assert.equal(done.status, 'completed', JSON.stringify(done) + output())
    assert.equal((await submit(await mergeForm())).status, 429)
    assert.equal((await fetch(base + done.status_url, { headers: other })).status, 404)
    assert.equal((await fetch(base + done.download_url, { headers: other })).status, 404)
    assert.equal((await fetch(base + done.download_url)).status, 401)
    const pdf = await fetch(base + done.download_url, { headers })
    assert.equal(pdf.status, 200)
    assert.equal((await PDFDocument.load(await pdf.arrayBuffer())).getPageCount(), 2)
    const callback = path.join(dir, 'callback.json')
    for (let i = 0; i < 80 && !fs.existsSync(callback); i++) await pause(100)
    const event = JSON.parse(fs.readFileSync(callback, 'utf8'))
    assert.equal(JSON.parse(event.body).job_id, done.job_id)
    const signature = require('node:crypto').createHmac('sha256', hook.secret)
      .update(event.headers['X-SmallPDF-Timestamp'] + '.' + event.body).digest('hex')
    assert.equal(event.headers['X-SmallPDF-Signature'], 'v1=' + signature)
    const list = await (await fetch(dashboard + '/jobs', { headers: auth })).json()
    assert.ok(!JSON.stringify(list).includes(hook.secret))
    assert.equal(list.jobs.find(j => j.job_id === done.job_id).webhook, 'delivered')
    assert.equal((await fetch(dashboard + '/webhook', { method: 'DELETE', headers: auth })).status, 204)
    assert.equal(list.jobs.length, 2)
    const report = await (await fetch(dashboard + '/analytics', { headers: auth })).json()
    assert.equal(report.usage.used, 1)
    assert.equal(report.ok, 1)
    const remove = h => fetch(base + done.download_url, { method:'DELETE', headers:h })
    assert.equal((await remove(other)).status, 404)
    assert.equal((await remove(headers)).status, 204)
    assert.equal((await remove(headers)).status, 204)
    assert.equal((await fetch(base + done.download_url, { headers })).status, 410)
    const deleted = await (await fetch(base + done.status_url, { headers })).json()
    assert.ok(deleted.deleted_at)
    assert.equal(deleted.download_url,null)
    await db.run('UPDATE api_jobs SET expires_at=0')
    assert.equal((await fetch(base + done.download_url, { headers })).status, 404)
  } finally { await db.close() }
})

test('developer analytics isolates accounts and separates requests from monthly usage', { timeout: 60000 }, async t => {
  const { base, dir, secret } = await startApi(t)
  const db = await openTestDb(path.join(dir, 'database.sqlite'))
  try {
    async function account() {
      const { lastID } = await db.run('INSERT INTO users(name,email,password_hash,plan) VALUES(?,?,?,?)',
        ['Analytics', randomUUID() + '@example.invalid', 'unused', 'free'])
      return { Authorization: 'Bearer ' + require('jsonwebtoken').sign({ id: lastID }, secret, { expiresIn: '5m' }) }
    }
    const headers = await account()
    const url = base + '/api/keys'
    const analytics = url + '/analytics'
    assert.equal((await fetch(analytics)).status, 401)
    assert.equal((await fetch(analytics + '?days=999', { headers })).status, 400)
    const { key } = await (await fetch(url, { method: 'POST', headers })).json()
    assert.ok(key)
    const post = body => fetch(base + '/api/v1/merge?private=secret', {
      method: 'POST', headers: { 'X-API-Key': key }, body
    })
    const result = await post(await mergeForm())
    assert.equal(result.status, 200)
    await result.arrayBuffer()
    const invalid = await post()
    assert.equal(invalid.status, 400)
    const failedId = invalid.headers.get('x-request-id')
    assert.ok(failedId)
    assert.equal((await invalid.json()).request_id, failedId)
    const lookup = url + '/requests/' + failedId
    const found = await (await fetch(lookup, { headers })).json()
    assert.equal(found.rows[0].error_code, 'BAD_INPUT')
    assert.equal(found.rows[0].status, 400)
    assert.equal((await fetch(lookup, { headers: await account() })).status, 404)
    const data = await (await fetch(analytics + '?days=30', { headers })).json()
    assert.equal(data.total, 2)
    assert.equal(data.ok, 1)
    assert.equal(data.usage.used, 1)
    assert.equal(data.daily.length, 30)
    assert.equal(data.daily.reduce((n, d) => n + d.total, 0), 2)
    assert.deepEqual(data.recent.map(r => r.status), [400, 200])
    assert.deepEqual(data.endpoints, [{ name: '/merge', total: 2, ok: 1 }])
    assert.equal(data.keys[0].total, 2)
    assert.ok(data.averageMs >= 0)
    assert.doesNotMatch(JSON.stringify(data), /secret|sk_live_|320.pdf/)
    const other = await (await fetch(analytics, { headers: await account() })).json()
    assert.equal(other.total, 0)
    assert.deepEqual(other.recent, [])
    const id = data.keys[0].name
    const playground = url + '/playground/' + id + '/merge'
    const run = async auth => fetch(playground, { method: 'POST', headers: auth, body: await mergeForm() })
    assert.equal((await run({ 'X-API-Key': key })).status, 401)
    assert.equal((await run(await account())).status, 404)
    const pdf = await run(headers)
    assert.equal(pdf.status, 200)
    assert.equal((await PDFDocument.load(await pdf.arrayBuffer())).getPageCount(), 2)
    await db.run('UPDATE api_keys SET quota_override=2 WHERE id=?', [id])
    assert.equal((await run(headers)).status, 429)
    const updated = await (await fetch(analytics, { headers })).json()
    assert.equal(updated.usage.used, 2)
    assert.equal(updated.total, 4)
    assert.equal(updated.ok, 2)
    await db.run('UPDATE api_keys SET quota_override=NULL WHERE id=?', [id])
    const catalog = await (await fetch(base + '/api/developer-plans')).json()
    assert.equal(catalog.monthlyCalls.free, updated.usage.quota)
    assert.equal(catalog.rates['/compress'], 1)
    const form = new FormData()
    const sample = fs.readFileSync(path.join(__dirname, '../../frontend/public/demos/input.pdf'))
    form.append('file', new Blob([sample], { type: 'application/pdf' }), 'input.pdf')
    form.append('target_kb', '100')
    const demo = await fetch(url + '/playground/' + id + '/compress?expected_cost=0', { method: 'POST', headers, body: form })
    assert.equal(demo.status, 200)
    assert.equal(demo.headers.get('x-target-reached'), 'true')
    const compressed = await demo.arrayBuffer()
    assert.ok(compressed.byteLength <= 102400 && sample.length > 102400)
    assert.equal((await PDFDocument.load(compressed)).getPageCount(), 1)
    assert.equal((await fetch(url + '/' + id, { method: 'DELETE', headers })).status, 200)
    assert.equal((await run(headers)).status, 404)
  } finally { await db.close() }
})

test('My Files account lifecycle with real merged PDFs', { timeout: 60000 }, async t => {
  const { base, dir, secret } = await startApi(t)
  const jwt = require('jsonwebtoken')
  const db = await openTestDb(path.join(dir, 'database.sqlite'))
  try {
    const account = base + '/api/my-files'
    async function user(plan, expiry = null) {
      const { lastID } = await db.run(
        'INSERT INTO users(name,email,password_hash,plan,plan_expires_at) VALUES(?,?,?,?,?)',
        ['Test', randomUUID() + '@example.invalid', 'unused', plan, expiry])
      const token = jwt.sign({ id: lastID, plan }, secret, { expiresIn: '5m' })
      return { headers: { Authorization: 'Bearer ' + token } }
    }
    async function list(owner) {
      const res = await fetch(account, owner)
      assert.equal(res.status, 200)
      return (await res.json()).files
    }
    async function merge(owner) {
      const res = await fetch(base + '/api/merge-pdf', { ...owner, method: 'POST', body: await mergeForm() })
      assert.equal(res.status, 200)
      const data = await res.json()
      assert.equal(data.guestDeleteToken, undefined)
      const files = await list(owner)
      assert.equal(files.length, 1)
      assert.equal(files[0].downloadUrl, data.downloadUrl)
      assert.equal(files[0].tool, 'merge-pdf')
      assert.ok(files[0].size > 0)
      return files[0]
    }
    for (const [plan, minutes, expired] of [
      ['free', 55], ['starter', 1440], ['pro', 2880], ['agency', 2880], ['enterprise', 2880],
      ['pro', 55, true],
    ]) {
      await t.test((expired ? 'expired ' : '') + plan + ' retains output for ' + minutes + ' minutes', async () => {
        const owner = await user(plan, expired ? '2000-01-01T00:00:00Z' : null)
        const start = performance.now()
        const file = await merge(owner)
        const ttl = minutes * 60000
        assert.ok(file.expiresInMs <= ttl && file.expiresInMs >= ttl - (performance.now() - start) - 1000, String(file.expiresInMs))
      })
    }
    await t.test('only the owner can list, download and delete via My Files', async () => {
      const owner = await user('pro')
      const other = await user('free')
      const file = await merge(owner)
      const url = account + '/' + file.id
      assert.deepEqual(await list(other), [])
      for (const [opts, status] of [[{}, 401], [other, 404]]) {
        assert.equal((await fetch(url + '/download', opts)).status, status)
        assert.equal((await fetch(url, { ...opts, method: 'DELETE' })).status, status)
      }
      const download = await fetch(url + '/download', owner)
      assert.equal(download.status, 200)
      const pdf = await PDFDocument.load(await download.arrayBuffer())
      assert.equal(pdf.getPageCount(), 2)
      const remove = () => fetch(url, { ...owner, method: 'DELETE' })
      assert.equal((await remove()).status, 200)
      assert.equal((await remove()).status, 404)
      assert.deepEqual(await list(owner), [])
      assert.equal((await fetch(base + file.downloadUrl)).status, 404)
    })
    await t.test('expired entries disappear before the scheduled disk sweep', async () => {
      const owner = await user('starter')
      const file = await merge(owner)
      await db.run('UPDATE user_files SET expires_at=0 WHERE id=?', [file.id])
      assert.deepEqual(await list(owner), [])
      assert.equal((await fetch(account + '/' + file.id + '/download', owner)).status, 410)
    })
  } finally {
    await db.close()
  }
})

test('a failed schema migration stops the server before cleanup or listening', { timeout: 25000 }, async t => {
  const root = path.resolve(__dirname, '..')
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'smallpdf-bad-schema-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 3 }))
  copyBackend(root, dir)
  const db = await openTestDb(path.join(dir, 'database.sqlite'))
  await db.exec('CREATE TABLE rate_limits (broken INTEGER)')
  await db.close()
  const output = path.join(dir, 'uploads', 'sentinel.pdf')
  fs.mkdirSync(path.dirname(output))
  fs.writeFileSync(output, 'preserve')
  fs.utimesSync(output, 1, 1)
  const child = spawn(process.execPath, ['server.js'], {
    cwd: dir, windowsHide: true, timeout: 15000,
    env: {
      PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, HOME: dir, TEMP: dir, TMP: dir,
      NODE_PATH: path.join(root, 'node_modules'), PORT: '0', BIND_HOST: '127.0.0.1', JWT_SECRET: randomUUID(),
    },
  })
  let logs = ''
  for (const stream of [child.stdout, child.stderr]) stream.on('data', chunk => { logs += chunk })
  const [code] = await once(child, 'close')
  assert.equal(code, 1, logs)
  assert.match(logs, /Backend startup failed:.*expires_at/)
  assert.doesNotMatch(logs, /Server running|Database schema ready/)
  assert.equal(fs.readFileSync(output, 'utf8'), 'preserve')
})

test('prepaid wallet, concurrent duplicate, partial batch, capture replay and refund', { timeout: 60000 }, async t => {
  const { base, dir, secret, output } = await startApi(t, false, true)
  const db = await openTestDb(path.join(dir, 'database.sqlite'))
  try {
    async function account() {
      const { lastID } = await db.run('INSERT INTO users(name,email,password_hash,plan) VALUES(?,?,?,?)',
        ['Customer', randomUUID() + '@example.invalid', 'unused', 'free'])
      return { Authorization: 'Bearer ' + require('jsonwebtoken').sign({ id: lastID }, secret), 'Content-Type': 'application/json' }
    }
    const auth = await account()
    const other = await account()
    const url = base + '/api/keys'
    const request = (path, data, headers = auth, method = 'POST') => fetch(url + '/billing' + path, { method, headers, body: JSON.stringify(data) })
    const wallet = async () => (await fetch(url + '/billing', { headers: auth })).json()
    const key = (await (await fetch(url, { method: 'POST', headers: auth })).json()).key
    const convert = async (tag, body, path = 'merge') => fetch(base + '/api/v1/' + path, {
      method: 'POST', headers: { 'X-API-Key': key, 'Idempotency-Key': tag }, body: body || await mergeForm(),
    })
    assert.deepEqual((await wallet()).prepaid, [], output())
    assert.equal((await request('/keys/1', { prepaid: true }, other, 'PUT')).status, 404)
    assert.equal((await request('/keys/1', { prepaid: true }, auth, 'PUT')).status, 200)
    assert.equal((await convert('first')).status, 402)
    const order = await (await request('/orders', { pack: 'small', amount: 1 })).json()
    assert.equal(order.amount, 9900, output())
    const sign = value => require('node:crypto').createHmac('sha256', secret).update(value).digest('hex')
    const proof = { razorpay_order_id: order.order_id, razorpay_payment_id: 'pay_1', razorpay_signature: sign(order.order_id + '|pay_1') }
    assert.equal((await request('/verify', proof, other)).status, 404)
    assert.equal((await request('/verify', { ...proof, razorpay_signature: sign('wrong') })).status, 400)
    assert.equal((await wallet()).balance, 0)
    const webhook = async (refund = false) => {
      const body = JSON.stringify({ event: refund ? 'refund.processed' : 'payment.captured', payload: refund
        ? { refund: { entity: { payment_id: 'pay_1' } } }
        : { payment: { entity: { order_id: order.order_id, id: 'pay_1' } } } })
      return fetch(base + '/api/payments/webhook', { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-razorpay-signature': sign(body) }, body })
    }
    for (const r of await Promise.all([webhook(), request('/verify', proof), request('/verify', proof)])) assert.equal(r.status, 200, output())
    assert.equal((await wallet()).balance, 500)
    const stale = await fetch(url + '/playground/1/merge?expected_cost=0', { method: 'POST',
      headers: { Authorization: auth.Authorization }, body: await mergeForm() })
    assert.equal(stale.status, 409)
    const bad = new FormData()
    bad.append('file', new Blob(['bad input']), 'bad.txt')
    const failed = await convert('failed', bad, 'word-to-pdf?async=true')
    assert.equal(failed.status, 202)
    assert.equal(failed.headers.get('x-credit-cost'), '3')
    for (let i = 0; i < 100 && (await wallet()).held; i++) await pause(100)
    assert.equal((await wallet()).available, 500)
    const results = await Promise.all([convert('first'), convert('first')])
    assert.deepEqual(results.map(r => r.status).sort(), [200,409], output())
    const form = await mergeForm()
    form.append('files', new Blob(['broken']), 'private.txt')
    const batch = await convert('batch', form, 'batches/rotate')
    assert.equal(batch.status, 202, output())
    for (let i = 0; i < 100 && (await wallet()).held; i++) await pause(100)
    const after = await wallet()
    assert.equal(after.spent, 3, JSON.stringify(after.ledger))
    assert.equal(after.available, 497)
    assert.equal((await db.all('SELECT * FROM api_usage')).length, 0)
    fs.writeFileSync(path.join(dir, 'refund.txt'), '9820')
    assert.equal((await webhook(true)).status, 200)
    assert.equal((await wallet()).available, 1)
    assert.equal((await convert('expensive', await mergeForm(), 'batches/rotate')).status, 402)
    const last = await Promise.all([convert('a'), convert('b')])
    assert.deepEqual(last.map(r => r.status).sort(), [200,402])
    fs.writeFileSync(path.join(dir, 'refund.txt'), '9900')
    await webhook(true)
    await webhook(true)
    assert.equal((await wallet()).balance, -4)
    assert.equal((await wallet()).ledger.length, 7)
  } finally { await db.close() }
})

test('admin API controls protect credits, keys, price snapshots, payment reports and audit history', { timeout: 60000 }, async t => {
  const { base, dir, adminPassword, secret, output } = await startApi(t, false, true)
  const db = await openTestDb(path.join(dir, 'database.sqlite'))
  try {
    const { lastID: id } = await db.run('INSERT INTO users(name,email,password_hash,plan) VALUES(?,?,?,?)',
      ['API customer', 'developer@example.invalid', 'unused', 'free'])
    const json = { 'Content-Type': 'application/json' }
    const owner = { ...json, Authorization: 'Bearer ' + require('jsonwebtoken').sign({ id }, secret) }
    const post = (path, headers, body) => fetch(base + path, { method: 'POST', headers, body: JSON.stringify(body) })
    const { key } = await (await post('/api/keys', owner, {})).json()
    const login = await post('/api/admin/login', json, { username: 'test-admin', password: adminPassword })
    assert.equal(login.status, 200, output())
    const admin = { ...json, Authorization: 'Bearer ' + (await login.json()).token }
    const prefix = '/api/admin/dash/developer/'
    const get = async path => {
      const response = await fetch(base + prefix + path, { headers: admin })
      assert.equal(response.status, 200, output())
      return response.json()
    }
    const change = (action, target, expected, value, requestId = randomUUID()) =>
      post(prefix + 'changes', admin, { action, target, value, expected, reason: 'Support case 104', requestId })
    assert.equal((await fetch(base + prefix + 'customers', { headers: owner })).status, 401)
    assert.equal((await post(prefix + 'changes', owner, {})).status, 401)
    assert.equal((await post(prefix + 'changes', admin, {})).status, 400)
    assert.equal((await get('customers?q=example.invalid')).rows.length, 1)
    const details = await get('customers/' + id)
    assert.ok(!JSON.stringify(details).includes(key))
    const keyId = details.keys[0].id
    const toMerge = async () => fetch(base + '/api/v1/merge', { method: 'POST', headers: { 'X-API-Key': key }, body: await mergeForm() })
    assert.equal((await change('block', keyId, 0, 1)).status, 200, output())
    assert.equal((await toMerge()).status, 403)
    assert.equal((await post('/api/keys/playground/' + keyId + '/merge', owner, {})).status, 403)
    assert.equal((await change('block', keyId, 1, 0)).status, 200)
    assert.equal((await change('limit', keyId, 0, 1)).status, 200)
    assert.equal((await toMerge()).status, 200)
    assert.equal((await toMerge()).status, 429)
    assert.equal((await change('limit', keyId, 1, 0)).status, 200)
    const ref = randomUUID()
    const grant = () => change('credits', id, 0, 100, ref)
    assert.deepEqual((await Promise.all([grant(), grant()])).map(r => r.status).sort(), [200,409])
    await db.run("INSERT INTO api_holds(id,user_id,key_id,endpoint,period,cost,created_at) VALUES('test',?,?,'/merge','test',3,?)", [id,keyId,Date.now()])
    assert.equal((await change('credits', id, 100, -98)).status, 409)
    assert.equal((await change('credits', id, 100, -97)).status, 200)
    assert.equal((await get('customers/' + id)).wallet.available, 0)
    const buy = amount => post('/api/keys/billing/orders', owner, { pack: 'small', expectedAmount: amount })
    assert.equal((await buy(9900)).status, 200)
    assert.equal((await change('price', 'small', 9900, 10900)).status, 200)
    assert.equal((await change('price', 'small', 9900, 11900)).status, 409)
    assert.equal((await buy(9900)).status, 409)
    assert.equal((await get('packs')).rows[0].amount, 10900)
    assert.equal((await (await buy(10900)).json()).amount, 10900)
    await db.run("UPDATE api_credit_orders SET payment_id='pay_1',paid_at=?,refunded=900,reversed=46 WHERE id='order_1'", [Date.now()])
    await db.run("INSERT INTO api_subscriptions(id,user_id,offer_id,status,ending,created_at) VALUES('sample-usd',?,-2,'active',0,?)", [id, Date.now()])
    const payments = await get('payments?filter=refunded')
    assert.deepEqual(payments.subscriptions[0], { currency:'USD', active:1, ending:0, mrr:333 })
    assert.deepEqual(payments.totals, { paid: 1, gross: 9900, refunds: 900, net: 9000 })
    assert.equal(payments.trend[0].net, 9000)
    assert.equal(payments.trend[0].buyers, 1)
    assert.equal(payments.trend[0].recurring, 0)
    assert.equal(payments.products[0].net, 9000)
    assert.equal(payments.products[0].buyers, 1)
    assert.equal(payments.environment, 'test')
    assert.equal(payments.rows.length, 1)
    assert.equal((await get('payments?filter=pending')).rows.length, 1)
    for (let n = 0; n < 10; n++) await db.run("INSERT INTO api_requests(user_id,key_id,endpoint,status,duration_ms,finished_at) VALUES(?,?,'/merge',429,1,?)", [id,keyId,Date.now()])
    assert.equal((await get('review')).rows[0].id, keyId)
    await db.run('UPDATE api_keys SET revoked=1')
    assert.equal((await change('block', keyId, 0, 1)).status, 409)
    const audit = (await get('audit')).rows
    assert.equal(audit.length, 7)
    assert.ok(audit.every(row => row.actor === 'test-admin' && row.reason === 'Support case 104'))
  } finally { await db.close() }
})

test('regional API catalogues and Dodo checkout, renewal, refund and cancellation', { timeout: 60000 }, async t => {
  const { base, dir, secret, adminPassword } = await startApi(t, false, true)
  const db = await openTestDb(path.join(dir, 'database.sqlite'))
  try {
    const json = { 'Content-Type': 'application/json' }
    const post = (path, headers, body) => fetch(base + path, { method: 'POST', headers, body: JSON.stringify(body) })
    const catalog = async ip => (await fetch(base + '/api/developer-plans', { headers: { 'x-forwarded-for': ip } })).json()
    const india = await catalog('49.36.0.1'), world = await catalog('8.8.8.8')
    assert.equal(india.currency, 'INR')
    assert.equal(world.currency, 'USD')
    assert.deepEqual(world.plans.filter(p => p.period === 'monthly').map(p => p.amount), [400, 1200, 4900])
    assert.deepEqual(world.plans.filter(p => p.period === 'yearly').map(p => p.amount), [4000, 12000, 49000])
    const login = await post('/api/admin/login', json, { username: 'test-admin', password: adminPassword })
    const admin = { ...json, Authorization: 'Bearer ' + (await login.json()).token }
    const published = await post('/api/admin/dash/developer/plans', admin, { id: -1, enabled: true,
      provider: 'pdt_apiStarter', reason: 'Regional test', credits: 2000, amount: 400 })
    assert.equal(published.status, 200)
    const { lastID } = await db.run("INSERT INTO users(name,email,password_hash,plan) VALUES('Developer','dev@example.invalid','unused','free')")
    const owner = { ...json, Authorization: 'Bearer ' + require('jsonwebtoken').sign({ id: lastID }, secret) }
    const url = '/api/keys/billing'
    const state = async () => (await fetch(base + url, { headers: owner })).json()
    const plan = (await catalog('8.8.8.8')).plans.find(p => p.available)
    const create = { action: 'create', subscriptionId: null, id: plan.id }
    assert.equal((await post(url + '/subscription', { ...owner, 'x-forwarded-for': '49.36.0.1' }, create)).status, 409)
    const developer = { ...owner, 'x-forwarded-host': 'developers.smallpdf.us' }
    assert.equal((await (await post(url + '/subscription', developer, create)).json()).checkoutUrl, 'https://checkout.example.invalid/api')
    assert.equal((await state()).balance, 0)
    const deliver = async (type, payment_id) => {
      const event = { type, data: { subscription_id: payment_id.startsWith('pay_pack') ? undefined : 'sub_api', payment_id } }
      const id = randomUUID(), ts = Math.floor(Date.now() / 1000)
      const signature = require('node:crypto').createHmac('sha256', secret).update([id, ts, JSON.stringify(event)].join('.')).digest('base64')
      return post('/api/dodo/webhook', { ...json, 'webhook-id': id, 'webhook-timestamp': String(ts), 'webhook-signature': 'v1,' + signature }, event)
    }
    for (const payment of ['pay_usd1','pay_usd1','pay_usd2']) assert.equal((await deliver('payment.succeeded', payment)).status, 200)
    assert.equal((await state()).balance, 4000)
    fs.writeFileSync(path.join(dir, 'dodo-refund.txt'), '1')
    for (let i = 0; i < 2; i++) assert.equal((await deliver('refund.succeeded', 'pay_usd1')).status, 200)
    const account = await state()
    assert.equal(account.balance, 3000)
    assert.equal(account.orders[0].currency, 'USD')
    assert.equal((await db.get('SELECT plan FROM users WHERE id=?', [lastID])).plan, 'free')
    assert.equal((await post(url + '/subscription', owner, { action: 'cancel', subscriptionId: account.recurring.subscription.id })).status, 200)
    assert.equal((await state()).recurring.subscription.ending, true)
    const buy = { pack: 'small', expectedAmount: 149 }
    assert.deepEqual((await state()).usdPacks.map(p => p.amount), [149,599,1499])
    assert.equal((await post(url + '/dodo-packs', { ...owner, 'x-forwarded-for': '49.36.0.1' }, buy)).status, 409)
    assert.equal((await post(url + '/dodo-packs', owner, { ...buy, expectedAmount: 1 })).status, 409)
    assert.equal((await (await post(url + '/dodo-packs', owner, buy)).json()).checkoutUrl, 'https://checkout.example.invalid/pack')
    assert.equal((await deliver('payment.succeeded', 'pay_pack_other')).status, 500)
    assert.equal((await state()).balance, 3000)
    for (let i=0;i<2;i++) assert.equal((await deliver('payment.succeeded', 'pay_pack')).status, 200)
    assert.equal((await state()).balance, 3500)
    fs.writeFileSync(path.join(dir, 'pack-refund.txt'), '1')
    for (let i=0;i<2;i++) assert.equal((await deliver('refund.succeeded', 'pay_pack')).status, 200)
    assert.equal((await state()).balance, 3000)
  } finally { await db.close() }
})

test('API subscriptions isolate website plans, verify charges, roll over once and protect invoices', { timeout: 60000 }, async t => {
  const { base, dir, adminPassword, secret, output } = await startApi(t, false, true)
  const db = await openTestDb(path.join(dir, 'database.sqlite'))
  try {
    const json = { 'Content-Type': 'application/json' }
    const post = (path, headers, body, method = 'POST') => fetch(base + path, { method, headers, body: JSON.stringify(body) })
    const user = async () => {
      const { lastID } = await db.run('INSERT INTO users(name,email,password_hash,plan,email_verified) VALUES(?,?,?,?,1)',
        ['Tester', randomUUID() + '@example.invalid', 'unused', 'free'])
      return { ...json, Authorization: 'Bearer ' + require('jsonwebtoken').sign({ id: lastID }, secret) }
    }
    const owner = await user(), other = await user()
    const login = await post('/api/admin/login', json, { username: 'test-admin', password: adminPassword })
    const admin = { ...json, Authorization: 'Bearer ' + (await login.json()).token }
    const root = '/api/keys/billing'
    const plans = '/api/admin/dash/developer/plans'
    const state = async () => (await fetch(base + root, { headers: owner })).json()
    const manage = body => post(root + '/subscription', { ...owner, 'x-forwarded-for': '49.36.0.1' }, body)
    const publish = (id, provider, amount, credits) => post(plans, admin,
      { id, provider, amount, credits, enabled: true, reason: 'Test offer' })
    const catalog = async () => (await (await fetch(base + '/api/developer-plans', { headers: { 'x-forwarded-for': '49.36.0.1' } })).json()).plans
    assert.ok((await catalog()).every(p => !p.available))
    assert.equal((await publish(1, 'plan_month', 400, 2000)).status, 409)
    assert.equal((await publish(1, 'plan_month', 29900, 2000)).status, 200, output())
    assert.equal((await publish(2, 'plan_year', 299000, 24000)).status, 200)
    const enabled = (await catalog()).filter(p => p.available)
    const create = { action: 'create', id: enabled[0].id, subscriptionId: null }
    const start = await manage(create)
    assert.equal(start.status, 200, output())
    const { subscription_id: subscriptionId } = await start.json()
    assert.equal((await manage(create)).status, 409)
    const sign = value => require('node:crypto').createHmac('sha256', secret).update(value).digest('hex')
    const proof = { razorpay_payment_id: 'pay_first', razorpay_subscription_id: subscriptionId, razorpay_signature: sign('pay_first|' + subscriptionId) }
    assert.equal((await post(root + '/subscription/verify', other, proof)).status, 404)
    assert.equal((await post(root + '/subscription/verify', owner, proof)).status, 200)
    assert.equal((await state()).balance, 0)
    const charge = (cycle, name, annual = false, amount = annual ? 299000 : 29900) => {
      const body = JSON.stringify({ event: 'subscription.charged', payload: {
        subscription: { entity: { id: subscriptionId, plan_id: annual ? 'plan_year' : 'plan_month', paid_count: cycle } },
        payment: { entity: { id: 'pay_' + name, order_id: 'order_' + name, currency: 'INR', amount } },
      } })
      return fetch(base + '/api/payments/webhook', { method: 'POST', headers: { ...json, 'x-razorpay-signature': sign(body) }, body })
    }
    assert.equal((await charge(1, 'bad', false, 500)).status, 503)
    for (const response of await Promise.all([charge(1, 'first'), charge(1, 'first')])) assert.equal(response.status, 200, output())
    assert.equal((await state()).balance, 2000)
    const settings = { reserve: 1000, step: 100, threshold: 999, notify: true, expectedReserve: 0 }
    assert.equal((await post(root + '/preferences', owner, settings, 'PUT')).status, 200)
    assert.equal((await state()).available, 1000)
    const { key } = await (await post('/api/keys', owner, {})).json()
    await post(root + '/keys/1', owner, { prepaid: true }, 'PUT')
    assert.equal((await fetch(base + '/api/v1/merge', { method: 'POST', headers: { 'X-API-Key': key }, body: await mergeForm() })).status, 200)
    const after = await state()
    assert.equal(after.reserve, 900)
    assert.equal(after.available, 1099)
    const invoice = base + root + '/invoice/order_first'
    assert.equal((await fetch(invoice, { headers: other })).status, 404)
    const pdf = await PDFDocument.load(await (await fetch(invoice, { headers: owner })).arrayBuffer())
    assert.equal(pdf.getPageCount(), 1)
    assert.equal((await manage({ action: 'change', subscriptionId, id: enabled[1].id })).status, 200)
    assert.equal((await state()).recurring.subscription.next.period, 'yearly')
    fs.writeFileSync(path.join(dir, 'year.txt'), '1')
    assert.equal((await charge(2, 'annual', true)).status, 200)
    assert.equal((await charge(1, 'first')).status, 200)
    assert.equal((await state()).balance, 25999)
    assert.equal((await state()).recurring.subscription.plan.period, 'yearly')
    assert.equal((await manage({ action: 'cancel', subscriptionId })).status, 200)
    assert.equal((await state()).recurring.subscription.ending, true)
    assert.equal((await db.get('SELECT plan FROM users WHERE id=1')).plan, 'free')
  } finally { await db.close() }
})

test('organization invites, project permissions, shared spending and atomic monthly budget', { timeout: 60000 }, async t => {
  const { base, dir, secret } = await startApi(t)
  const db = await openTestDb(path.join(dir,'database.sqlite'))
  try {
    const account = async email => {
      const { lastID } = await db.run("INSERT INTO users(name,email,password_hash,email_verified) VALUES(?,?,'unused',1)",[email,email])
      return { 'Content-Type':'application/json', Authorization:'Bearer '+require('jsonwebtoken').sign({id:lastID},secret) }
    }
    const owner = await account('owner@example.invalid'), dev = await account('dev@example.invalid'), outsider = await account('other@example.invalid')
    const post = (headers,action,params={}) => fetch(base+'/api/teams',{method:'POST',headers,body:JSON.stringify({action,org:1,...params})})
    const get = async (headers,path='') => (await fetch(base+'/api/teams'+path,{headers})).json()
    assert.equal((await post(owner,'create',{name:'Studio'})).status,200)
    assert.equal((await post(owner,'project',{name:'Portal'})).status,200)
    assert.equal((await post(owner,'invite',{email:'dev@example.invalid',role:'developer'})).status,200)
    const invite = (await get(dev)).invitations[0]
    assert.equal((await post(outsider,'accept',{target:invite.id})).status,404)
    assert.equal((await post(dev,'accept',{target:invite.id})).status,200)
    assert.equal((await post(dev,'project',{name:'Other'})).status,403)
    assert.equal((await post(owner,'member',{target:2,role:'developer',cap:1})).status,200)
    const {key} = await (await post(dev,'key',{target:1,name:'Dev'})).json()
    await db.run("INSERT INTO api_credit_ledger(user_id,delta,kind,ref,created_at) VALUES(1,10,'adjustment','team-test',?)",[Date.now()])
    const batch = await fetch(base+'/api/v1/batches/rotate',{method:'POST',headers:{'X-API-Key':key},body:await mergeForm()})
    assert.equal(batch.status,429)
    const convert = async () => fetch(base+'/api/v1/merge',{method:'POST',headers:{'X-API-Key':key},body:await mergeForm()})
    assert.deepEqual((await Promise.all([convert(),convert()])).map(r=>r.status).sort(),[200,429])
    const detail = await get(dev,'/1')
    assert.equal(detail.projects[0].spent,1)
    assert.equal(detail.available,9)
    assert.equal((await post(dev,'projectBudget',{target:1,cap:2})).status,403)
    assert.equal((await post(owner,'member',{target:2,role:'developer',cap:null})).status,200)
    assert.equal((await post(owner,'projectBudget',{target:1,cap:2})).status,200)
    const attempts = await Promise.all([convert(),convert()])
    assert.deepEqual(attempts.map(r=>r.status).sort(),[200,429])
    assert.equal((await attempts.find(r=>r.status===429).json()).code,'PROJECT_LIMIT')
    const usage = await get(owner,'/1')
    assert.equal(usage.projects[0].cap,2)
    assert.equal(usage.statement[0].spent,2)
    assert.equal((await post(owner,'projectBudget',{target:1,cap:null})).status,200)
    assert.ok(detail.events.some(e=>e.action==='key'))
    assert.equal((await post(owner,'member',{target:2,role:'viewer',cap:null})).status,200)
    assert.equal((await convert()).status,401)
    assert.equal((await post(dev,'key',{target:1,name:'no'})).status,403)
  } finally { await db.close() }
})

test('scoped keys and sandbox jobs isolate live usage and downloads', { timeout: 60000 }, async t => {
  const { base, dir, secret, output } = await startApi(t, true)
  const db = await openTestDb(path.join(dir, 'database.sqlite'))
  try {
    const { lastID } = await db.run('INSERT INTO users(name,email,password_hash,plan) VALUES(?,?,?,?)',
      ['Developer', randomUUID() + '@example.invalid', 'unused', 'free'])
    const headers = { Authorization: 'Bearer ' + require('jsonwebtoken').sign({ id: lastID }, secret, { expiresIn: '5m' }),
      'Content-Type': 'application/json' }
    const manage = (data, path = '') => fetch(base + '/api/keys' + path, {
      method: path ? 'PUT' : 'POST', headers, body: JSON.stringify(data) })
    const key = await (await manage({ environment: 'sandbox', allowedOperations: ['merge'] })).json()
    if (process.env.PHP_TEST_BIN) {
      const file = path.join(dir, 'sdk-test.pdf')
      fs.writeFileSync(file, Buffer.from(await (await mergeForm()).get('files').arrayBuffer()))
      const args = process.platform === 'win32' ? ['-d', 'extension_dir=' + path.join(path.dirname(process.env.PHP_TEST_BIN), 'ext'),
        '-d', 'extension=curl', '-d', 'extension=fileinfo'] : []
      await require('node:util').promisify(require('node:child_process').execFile)(process.env.PHP_TEST_BIN,
        [...args, path.join(__dirname, 'sdk_php.php'), base + '/api/v1', file],
        { env: { ...process.env, SMALLPDF_API_KEY: key.key }, windowsHide: true, timeout: 30000 })
    }
    const live = await (await manage({})).json()
    const post = (path, body, token = key.key) => fetch(base + '/api/v1/' + path,
      { method: 'POST', headers: { 'X-API-Key': token }, body })
    assert.equal((await manage({ allowedOperations: [] })).status, 400)
    assert.equal((await post('rotate')).status, 403)
    assert.equal((await post('workflows?steps=rotate,compress')).status, 403)
    assert.equal((await post('batches/rotate?sandbox_jobs=true')).status, 403)
    assert.equal((await post('merge?async=true&sandbox_jobs=true', null, live.key)).status, 400)
    const big = await mergeForm()
    for (const file of (await mergeForm()).getAll('files')) big.append('files', file)
    assert.equal((await post('batches/merge?sandbox_jobs=true', big)).status, 400)
    for (const path of ['merge?async=true&sandbox_jobs=true', 'batches/merge?sandbox_jobs=true']) {
      const form = await mergeForm()
      form.append('groups', '2')
      const response = await post(path, form)
      assert.equal(response.status, 202, output())
      const job = await response.json()
      const get = (url, token = key.key) => fetch(base + url, { headers: { 'X-API-Key': token } })
      assert.equal((await get(job.status_url, live.key)).status, 404)
      let status
      for (let n = 0; n < 100; n++) {
        status = await (await get(job.status_url)).json()
        if (status.finished_at) break
        await pause(100)
      }
      assert.equal(status.status, 'completed', output())
      const result = await get(status.download_url || status.zip_url)
      assert.equal(result.status, 200)
      assert.ok((await result.arrayBuffer()).byteLength)
    }
    for (const table of ['api_usage', 'api_holds', 'api_credit_ledger']) {
      assert.equal((await db.get('SELECT count(*) n FROM ' + table + ' WHERE user_id=?', [lastID])).n, 0)
    }
    assert.equal((await manage({ allowedOperations: ['rotate'] }, '/' + live.id + '/permissions')).status, 200)
    assert.equal((await post('merge', null, live.key)).status, 403)
    assert.equal((await manage({ allowedOperations: null }, '/' + live.id + '/permissions')).status, 200)
    assert.equal((await post('merge', await mergeForm(), live.key)).status, 200)
  } finally { await db.close() }
})

test('sandbox conversions, log pagination and signed webhook tests stay separate from live usage', { timeout: 60000 }, async t => {
  const { base, dir, secret, output } = await startApi(t, true)
  const db = await openTestDb(path.join(dir, 'database.sqlite'))
  try {
    const { lastID } = await db.run('INSERT INTO users(name,email,password_hash,plan) VALUES(?,?,?,?)',
      ['Developer', randomUUID() + '@example.invalid', 'unused', 'free'])
    const headers = { Authorization: 'Bearer ' + require('jsonwebtoken').sign({ id: lastID }, secret, { expiresIn: '5m' }),
      'Content-Type': 'application/json' }
    const account = base + '/api/keys'
    const send = (path, data, method = 'POST') => fetch(account + path, { method, headers, body: JSON.stringify(data) })
    const key = await (await send('', { environment: 'sandbox' })).json()
    assert.match(key.key, /^sk_test_/)
    const live = await (await send('', {})).json()
    assert.match(live.key, /^sk_live_/)
    const post = (path, body) => fetch(base + '/api/v1/' + path, { method: 'POST', headers: { 'X-API-Key': key.key }, body })
    const response = await post('merge', await mergeForm())
    assert.equal(response.status, 200, output())
    assert.equal(response.headers.get('x-api-billing'), 'sandbox')
    assert.equal((await PDFDocument.load(await response.arrayBuffer())).getPageCount(), 2)
    const logs = async query => (await fetch(account + '/requests?' + query, { headers })).json()
    const filtered = await logs('environment=sandbox&status=ok&endpoint=/merge&key=' + key.id)
    assert.deepEqual(filtered.sandbox, { limit: 10, remaining: 9 })
    assert.equal(filtered.rows[0].request_id, response.headers.get('x-request-id'))
    assert.equal((await logs('environment=live')).rows.length, 0)
    assert.equal((await fetch(account + '/requests?from=2026-02-31', { headers })).status, 400)
    const other = await db.run('INSERT INTO users(name,email,password_hash,plan) VALUES(?,?,?,?)',
      ['Other', randomUUID() + '@example.invalid', 'unused', 'free'])
    const otherHeaders = { Authorization: 'Bearer ' + require('jsonwebtoken').sign({ id: other.lastID }, secret, { expiresIn: '5m' }) }
    const isolated = await fetch(account + '/requests?key=' + key.id, { headers: otherHeaders })
    assert.deepEqual((await isolated.json()).rows, [])
    assert.equal((await send('/billing/keys/' + key.id, { prepaid: true }, 'PUT')).status, 404)
    for (const path of ['merge?async=true','batches/merge']) {
      assert.equal((await (await post(path)).json()).code, 'SANDBOX_SYNC_ONLY')
    }
    const large = new FormData()
    large.append('file', new Blob([Buffer.alloc(2100000)]), 'large.pdf')
    assert.equal((await (await post('rotate', large)).json()).code, 'SANDBOX_UPLOAD')
    const demo = await fetch(account + '/playground/' + key.id + '/merge', {
      method: 'POST', headers: { Authorization: headers.Authorization }, body: await mergeForm() })
    assert.equal(demo.headers.get('x-api-billing'), 'sandbox')
    assert.equal(demo.status, 200)
    await demo.arrayBuffer()
    const attempts = await Promise.all(Array.from({ length: 9 }, () => post('merge')))
    assert.equal(attempts.filter(r => r.status === 429).length, 2)
    const analytics = await (await fetch(account + '/analytics', { headers })).json()
    assert.equal(analytics.total, 0)
    assert.equal(analytics.usage.used, 0)
    assert.equal((await db.get('SELECT COUNT(*) n FROM api_holds WHERE user_id=?', [lastID])).n, 0)
    const now = Date.now()
    for (let i = 0; i < 51; i++) await db.run('INSERT INTO api_requests(user_id,key_id,endpoint,status,duration_ms,finished_at) VALUES(?,?,?,?,?,?)',
      [lastID, live.id, '/merge', 200, 500, now])
    const first = await logs('environment=live&minMs=500')
    assert.equal(first.rows.length, 50)
    assert.equal((await logs('environment=live&before=' + first.next)).rows.length, 1)
    const url = 'https://receiver.example.invalid/events'
    assert.equal((await send('/webhook/test', { url })).status, 400)
    const saved = await (await send('/webhook', { url }, 'PUT')).json()
    const result = await (await send('/webhook/test', { url })).json()
    assert.equal(result.status, 204)
    const callback = JSON.parse(fs.readFileSync(path.join(dir, 'callback.json')))
    assert.equal(JSON.parse(callback.body).event, 'webhook.test')
    const signature = require('node:crypto').createHmac('sha256', saved.secret)
      .update(callback.headers['X-SmallPDF-Timestamp'] + '.' + callback.body).digest('hex')
    assert.equal(callback.headers['X-SmallPDF-Signature'], 'v1=' + signature)
    assert.equal((await send('/webhook/test', { url })).status, 429)
    await db.run("UPDATE api_test_limits SET reset_at=0 WHERE user_id=? AND feature='sandbox'", [lastID])
    assert.equal((await logs('')).sandbox.remaining, 10)
    assert.equal((await post('merge', await mergeForm())).status, 200)
    await send('/' + key.id, undefined, 'DELETE')
    assert.equal((await post('merge')).status, 401)
  } finally { await db.close() }
})

test('PDF template generation enforces key scope, ownership, sandbox usage and page limits', { timeout: 90000 }, async t => {
  const { base, dir, secret } = await startApi(t)
  const db = await openTestDb(path.join(dir, 'database.sqlite'))
  try {
    const account = async () => {
      const {lastID} = await db.run('INSERT INTO users(name,email,password_hash) VALUES(?,?,?)', ['Template',randomUUID()+'@example.invalid','unused'])
      return { Authorization:'Bearer '+require('jsonwebtoken').sign({id:lastID},secret), 'Content-Type':'application/json' }
    }
    const auth = await account(), other = await account()
    const post = (url,headers,body) => fetch(base+'/api/'+url,{method:'POST',headers,body:JSON.stringify(body)})
    const key = async (headers,environment='live',op='templates/render') => (await (await post('keys',headers,{environment,allowedOperations:[op]})).json()).key
    const live = await key(auth), testKey = await key(auth,'sandbox'), foreign = await key(other)
    const render = (k,template_id,data,suffix='') => post('v1/templates/render'+suffix,{'X-API-Key':k,'Content-Type':'application/json'},{template_id,data})
    const saved = await (await post('keys/templates',auth,{title:'Order',body:'Customer {{name}}'})).json()
    assert.ok(saved.id)
    const input = {name:'Sample'}
    assert.equal((await render(foreign,saved.id,input)).status,404)
    assert.equal((await render(await key(other,'live','merge'),saved.id,input)).status,403)
    assert.equal((await render(live,saved.id,{})).status,400)
    assert.equal((await render(live,saved.id,input,'?async=true')).status,400)
    const long = await (await post('keys/templates',auth,{title:'Long',body:'{{name}}\n'.repeat(34)})).json()
    assert.equal((await render(live,long.id,input)).status,400)
    const pdf = await render(live,saved.id,input)
    assert.equal(pdf.status,200)
    assert.equal((await PDFDocument.load(await pdf.arrayBuffer())).getPageCount(),1)
    const demo = await render(testKey,'receipt',{customer:'Demo',amount:100,date:'Jan 1'},'?format=json')
    assert.equal(demo.headers.get('X-API-Billing'),'sandbox')
    assert.ok((await demo.json()).data.startsWith('JVBER'))
    const paid = await (await post('keys',auth,{name:'Prepaid template'})).json()
    const { user_id } = await db.get('SELECT user_id FROM api_keys WHERE id=?',[paid.id])
    await db.run("INSERT INTO api_credit_ledger(user_id,delta,kind,ref,created_at) VALUES(?,2,'adjustment','template-test',?)",[user_id,Date.now()])
    await db.run('INSERT INTO api_credit_keys VALUES(?)',[paid.id])
    const balance = async () => (await (await fetch(base+'/api/keys/billing',{headers:auth})).json()).available
    assert.equal((await render(paid.key,saved.id,{})).status,400)
    assert.equal(await balance(),2)
    const billed = await render(paid.key,saved.id,input)
    assert.equal(billed.status,200)
    assert.equal(billed.headers.get('X-Credit-Cost'),'1')
    await billed.arrayBuffer()
    assert.equal(await balance(),1)
    assert.equal((await fetch(base+'/api/keys/templates/'+saved.id,{method:'DELETE',headers:other})).status,404)
    assert.equal((await fetch(base+'/api/keys/templates/'+saved.id,{method:'DELETE',headers:auth})).status,204)
    assert.equal((await render(live,saved.id,input)).status,404)
    assert.equal((await (await fetch(base+'/api/keys/analytics',{headers:auth})).json()).usage.used,1)
  } finally { await db.close() }
})

test('concurrent merge throughput on an isolated API', { timeout: 90000 }, async t => {
  const { base, dir, secret } = await startApi(t)
  const db = await openTestDb(path.join(dir, 'database.sqlite'))
  try {
    const { lastID } = await db.run('INSERT INTO users(name,email,password_hash) VALUES(?,?,?)', ['Load', randomUUID() + '@example.invalid', 'unused'])
    const { key } = await (await fetch(base + '/api/keys', { method: 'POST', body: '{}', headers: {
      Authorization: 'Bearer ' + require('jsonwebtoken').sign({ id: lastID }, secret), 'Content-Type': 'application/json',
    } })).json()
    const forms = await Promise.all(Array.from({ length: 10 }, () => mergeForm()))
    const start = performance.now()
    const results = await Promise.all(forms.map(async body => {
      const response = await fetch(base + '/api/v1/merge', { method: 'POST', headers: { 'X-API-Key': key }, body })
      assert.equal(response.status, 200)
      const bytes = await response.arrayBuffer()
      return { ms: performance.now() - start, bytes }
    }))
    const times = results.map(r => r.ms).sort((a,b) => a-b)
    t.diagnostic('10 concurrent merges p50=' + Math.round(times[4]) + 'ms p95=' + Math.round(times[9]) + 'ms throughput=' + (10000/times[9]).toFixed(2) + '/s')
    for (const result of results) assert.deepEqual((await PDFDocument.load(result.bytes)).getPages().map(p => p.getWidth()), [320,480])
  } finally { await db.close() }
})

test('saved workflow revisions, key scopes, named webhook routing and worker metrics', {timeout:90000}, async t => {
  const { base, dir, secret, output, adminPassword } = await startApi(t, true)
  const db = await openTestDb(path.join(dir, 'database.sqlite'))
  try {
    const account = async () => {
      const { lastID } = await db.run('INSERT INTO users(name,email,password_hash) VALUES(?,?,?)', ['Test', randomUUID() + '@example.invalid', 'unused'])
      return { Authorization: 'Bearer ' + require('jsonwebtoken').sign({id:lastID},secret), 'Content-Type':'application/json' }
    }
    const auth = await account(), other = await account()
    const manage = (path, body, method = 'POST', headers = auth) => fetch(base + '/api/keys' + path, { method, headers, body: JSON.stringify(body) })
    const create = async (h, allowedOperations) => (await manage('', { allowedOperations }, 'POST', h)).json()
    const key = await create(auth), restricted = await create(auth, ['rotate']), foreign = await create(other)
    const value = { name: 'Publish', steps: ['rotate', 'watermark-pdf'], options: { angle: '180' } }
    assert.equal((await manage('/workflows', { ...value, options: { password:'secret' } })).status,400)
    assert.equal((await manage('/workflows', { ...value, options: { opacity:'101' } })).status,400)
    assert.equal((await manage('/workflows', { ...value, options: { width:'500' } })).status,400)
    const flow = await (await manage('/workflows',value)).json()
    assert.equal(flow.cost,2)
    assert.equal((await (await manage('/workflows',undefined,'GET',other)).json()).workflows.length,0)
    const url = '/workflows/' + flow.id
    const update = () => manage(url, { ...value, revision: 1 }, 'PUT')
    assert.equal((await update()).status,200)
    assert.equal((await update()).status,409)
    async function submit(k, query='') {
      const body = new FormData()
      body.append('file', (await mergeForm()).get('files'), 'test.pdf')
      return fetch(base + '/api/v1' + url + '/run' + query, { method:'POST', headers:{'X-API-Key': k.key}, body })
    }
    assert.equal((await submit(key,'?revision=1')).status,409)
    assert.equal((await submit(restricted)).status,403)
    assert.equal((await submit(foreign)).status,404)
    const result = await submit(key,'?revision=2')
    assert.equal(result.status,200,output())
    assert.equal((await PDFDocument.load(await result.arrayBuffer())).getPages()[0].getRotation().angle,180)
    const hook = await (await manage('/webhooks', { name:'Sales', url:'https://receiver.example.invalid/events' })).json()
    assert.match(hook.id,/^wh_/)
    assert.equal((await manage('/webhooks/'+hook.id,undefined,'DELETE',other)).status,404)
    const queued = await submit(key,'?async=true&webhook=true&webhook_id='+hook.id)
    assert.equal(queued.status,202,output())
    const job = await queued.json()
    for (let i=0;i<100;i++) {
      if ((await db.get('SELECT delivery FROM api_jobs WHERE id=?',[job.job_id])).delivery === 'delivered') break
      await pause(150)
    }
    const event = JSON.parse(fs.readFileSync(path.join(dir,'callback.json'),'utf8'))
    assert.equal(JSON.parse(event.body).job_id,job.job_id)
    assert.equal(event.headers['X-SmallPDF-Signature'], 'v1=' + require('node:crypto').createHmac('sha256',hook.secret)
      .update(event.headers['X-SmallPDF-Timestamp']+'.'+event.body).digest('hex'))
    assert.equal((await manage('/webhooks/'+hook.id,undefined,'DELETE')).status,204)
    assert.equal((await submit(key,'?async=true&webhook=true&webhook_id='+hook.id)).status,400)
    assert.equal((await manage(url+'?revision=2',undefined,'DELETE')).status,204)
    assert.equal((await submit(key)).status,404)
    const stats = base + '/api/admin/dash/developer/performance'
    assert.equal((await fetch(stats,{headers:auth})).status,401)
    const login = await fetch(base+'/api/admin/login',{ method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({username:'test-admin',password:adminPassword}) })
    const report = await (await fetch(stats,{headers:{Authorization:'Bearer '+(await login.json()).token}})).json()
    assert.equal(report.rows[0].runs,2)
    assert.ok(report.rows[0].ms > 0 && report.rows[0].bytes > 0)
  } finally { await db.close() }
})

test('job recovery reuses the original hold and never charges a missing input', {timeout:100000}, async t => {
  const { base, dir, secret, output } = await startApi(t)
  const db = await openTestDb(path.join(dir,'database.sqlite'))
  try {
    const { lastID } = await db.run("INSERT INTO users(name,email,password_hash) VALUES('Recover','recover@example.invalid','unused')")
    const headers = { Authorization: 'Bearer ' + require('jsonwebtoken').sign({ id:lastID },secret), 'Content-Type':'application/json' }
    const key = await (await fetch(base + '/api/keys', {method:'POST',headers,body:'{}'})).json()
    const ids = [randomUUID(),randomUUID()]
    const now = Date.now()
    const file = Buffer.from(await (await mergeForm()).get('files').arrayBuffer())
    const child = spawn(process.execPath,['-e','process.exit(0)'],{windowsHide:true})
    await once(child,'close')
    for (const id of ids) {
      const name = id+'.pdf'
      if (id === ids[0]) fs.writeFileSync(path.join(dir,'temp',name),file)
      await db.run("INSERT INTO api_holds(id,user_id,key_id,endpoint,period,cost,created_at) VALUES(?,?,?,'/rotate','test',0,?)",[id,lastID,key.id,now])
      await db.run("INSERT INTO api_jobs(id,user_id,key_id,endpoint,period,created_at,expires_at) VALUES(?,?,?,'/rotate','test',?,?)",[id,lastID,key.id,now,now+3300000])
      const input = { files:[{name,dir:1,size:file.length,type:'application/pdf'}],body:{angle:'180'},multi:false }
      await db.run('INSERT INTO api_job_recovery(id,host,pid,payload) VALUES(?,?,?,?)',[id,os.hostname(),child.pid,JSON.stringify(input)])
    }
    for (let n=0;n<100;n++) {
      if ((await db.get('SELECT count(*) AS n FROM api_jobs WHERE finished_at IS NOT NULL')).n === 2) break
      await pause(500)
    }
    const result = await fetch(base+'/api/v1/jobs/'+ids[0]+'/result',{headers:{'X-API-Key':key.key}})
    assert.equal(result.status,200,output())
    assert.equal((await PDFDocument.load(await result.arrayBuffer())).getPages()[0].getRotation().angle,180)
    assert.equal((await db.get('SELECT error_code FROM api_jobs WHERE id=?',[ids[1]])).error_code,'INTERRUPTED')
    assert.equal((await db.get("SELECT count FROM api_usage WHERE period='test'")).count,1)
    assert.equal((await db.get('SELECT count(*) n FROM api_holds')).n,0)
    assert.equal((await db.get('SELECT count(*) n FROM api_job_recovery')).n,0)
  } finally { await db.close() }
})

test('workflows validate step order, meter once, release failures and report live latency', {timeout:60000}, async t => {
  const { base, dir, secret, output } = await startApi(t)
  const db = await openTestDb(path.join(dir,'database.sqlite'))
  try {
    const { lastID } = await db.run("INSERT INTO users(name,email,password_hash) VALUES('Flow','flow@example.invalid','unused')")
    const auth = { Authorization: 'Bearer ' + require('jsonwebtoken').sign({ id:lastID },secret), 'Content-Type':'application/json' }
    const api = base + '/api/keys'
    const create = async environment => (await fetch(api,{method:'POST',headers:auth,body:JSON.stringify({environment})})).json()
    const live = await create('live'), sandbox = await create('sandbox')
    const source = (await mergeForm()).get('files')
    const run = async (key,steps='rotate,watermark-pdf',fields={},extra='') => {
      const form = new FormData()
      form.append('file', source, 'input.pdf')
      for (const [k,v] of Object.entries(fields)) form.append(k,v)
      return fetch(base+'/api/v1/workflows?steps='+steps+extra,{method:'POST',headers:{'X-API-Key':key.key},body:form})
    }
    assert.equal((await run(live,'pdf-to-text,rotate')).status,400)
    assert.equal((await run(sandbox)).status,200)
    const response = await run(live)
    assert.equal(response.status,200,output())
    assert.equal((await PDFDocument.load(await response.arrayBuffer())).getPages()[0].getRotation().angle,90)
    const get = async path => (await fetch(api+path,{headers:auth})).json()
    assert.equal((await get('/analytics')).usage.used,1)
    await db.run("INSERT INTO api_credit_ledger(user_id,delta,kind,ref,created_at) VALUES(?,10,'adjustment','flow-test',?)",[lastID,Date.now()])
    await db.run('INSERT INTO api_credit_keys VALUES(?)',[live.id])
    const failed = await run(live,undefined,{opacity:'101'})
    assert.equal((await failed.json()).step,2)
    assert.equal((await get('/billing')).available,10)
    const pending = await run(live,undefined,{},'&async=true')
    assert.equal(pending.status,202)
    assert.equal(pending.headers.get('x-credit-cost'),'2')
    const job = await pending.json()
    let status
    for(let i=0;i<50;i++){
      status = await (await fetch(base+job.status_url,{headers:{'X-API-Key':live.key}})).json()
      if(status.finished_at) break
      await pause(100)
    }
    assert.equal(status.status,'completed',output())
    assert.equal((await get('/billing')).available,8)
    const perf = await get('/analytics/advanced?days=7')
    assert.equal(perf.latency[0].total,2)
    assert.ok(perf.latency[0].p99>=perf.latency[0].p50)
    assert.equal(perf.errors[0].total,1)
  } finally { await db.close() }
})
