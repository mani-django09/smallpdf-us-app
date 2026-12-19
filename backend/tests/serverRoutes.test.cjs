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

async function startApi(t) {
  const secret = randomUUID()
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
  child = spawn(process.execPath, ['server.js'], {
    cwd: dir, windowsHide: true,
    env: {
      PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, HOME: dir, TEMP: dir, TMP: dir,
      NODE_PATH: path.join(root, 'node_modules'), PORT: String(port), BIND_HOST: '127.0.0.1',
      JWT_SECRET: secret, ADMIN_USERNAME: 'test-admin', ADMIN_PASSWORD: randomUUID(),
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
  return { base, dir, secret, output: () => logs }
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
        const start = Date.now()
        const file = await merge(owner)
        const created = file.expiresAt - minutes * 60000
        assert.ok(created >= start && created <= Date.now(), String(file.expiresAt))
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
