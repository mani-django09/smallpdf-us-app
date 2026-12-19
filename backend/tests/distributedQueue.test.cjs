// Linux integration test. Run in an isolated temp directory with a private
// Redis socket, fresh database and generated documents. Never reads .env.
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const os = require('node:os')
const { spawn } = require('node:child_process')
const { randomUUID } = require('node:crypto')
const { setTimeout: pause } = require('node:timers/promises')
const { PDFDocument } = require('pdf-lib')

test('Redis, two workers, web merge, API binary, outage and recovery', {
  skip: process.platform !== 'linux', timeout: 100000,
}, async t => {
  const root = path.resolve(__dirname, '..')
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'spq-'))
  const port = 35119
  const base = 'http://127.0.0.1:' + port + '/api/'
  const secret = randomUUID()
  const children = []
  const logs = []
  const env = {
    PATH: process.env.PATH, HOME: dir, NODE_PATH: [path.join(root, 'node_modules'), process.env.NODE_PATH].filter(Boolean).join(':'),
    PORT: String(port), BIND_HOST: '127.0.0.1', CONVERSION_RUNTIME: dir,
    CONVERSION_ENGINE: 'bullmq', CONVERSION_CONCURRENCY: '2',
    CONVERSION_QUEUE_WAIT_MS: '3000', CONVERSION_QUEUE_SIZE: '1',
    RAPIDAPI_PROXY_SECRET: secret, JWT_SECRET: randomUUID(),
    ADMIN_USERNAME: 'test-admin', ADMIN_PASSWORD: randomUUID(),
  }
  for (const folder of ['.', 'middleware', 'api', 'admin', 'payments', 'auth']) {
    fs.mkdirSync(path.join(dir, folder), { recursive: true })
    for (const file of fs.readdirSync(path.join(root, folder))) {
      if (file.endsWith('.js')) fs.copyFileSync(path.join(root, folder, file), path.join(dir, folder, file))
    }
  }
  function launch(bin, args, extra) {
    const child = spawn(bin, args, { cwd: dir, env: { ...env, ...extra } })
    children.push(child)
    child.stderr.on('data', data => logs.push(String(data)))
    child.stdout.resume()
    return child
  }
  t.after(async () => {
    for (const child of children) if (child.exitCode == null && !child.signalCode) child.kill('SIGKILL')
    await pause(150)
    fs.rmSync(dir, { recursive: true, force: true })
  })
  async function until(fn) {
    for (let i = 0; i < 100; i++) {
      if (await fn()) return
      await pause(180)
    }
    assert.fail('Service readiness timeout: ' + logs.join('').slice(-1200))
  }
  const health = () => fetch(base + 'health').then(r => r.json()).then(x => x.conversions).catch(() => null)
  const redis = () => launch('redis-server', ['--port', '0', '--unixsocket', path.join(dir, 'redis.sock'), '--save', ''])
  const worker = (id = 1) => launch(process.execPath, ['server.js'], {
    CONVERSION_ROLE: 'worker', CONVERSION_WORKER_ID: String(id),
  })
  let cache = redis()
  await until(() => fs.existsSync(path.join(dir, 'redis.sock')))
  const api = launch(process.execPath, ['server.js'])
  await until(async () => (await health())?.redis)
  assert.equal(api.exitCode, null)
  const a = worker()
  const b = worker(2)
  await until(async () => (await health())?.workers === 2)
  const url = base + 'admin/dash/conversion-queue'
  assert.equal((await fetch(url)).status, 401)
  const login = await fetch(base + 'admin/login', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: env.ADMIN_USERNAME, password: env.ADMIN_PASSWORD }),
  })
  const { token } = await login.json()
  async function dashboard() {
    const response = await fetch(url, { headers: { Authorization: 'Bearer ' + token } })
    assert.equal(response.status, 200)
    assert.match(response.headers.get('cache-control'), /no-store/)
    return response.json()
  }
  await until(async () => (await dashboard()).bullmq === 'ready')
  assert.deepEqual((await dashboard()).workers.map(w => w.state), ['idle', 'idle'])
  const pdf = await PDFDocument.create()
  for (let i = 0; i < 30; i++) pdf.addPage().drawText('Worker test ' + i)
  const blob = new Blob([await pdf.save()], { type: 'application/pdf' })
  function post(web = false, signal, progressId) {
    const body = new FormData()
    for (const name of ['one.pdf', 'two.pdf']) body.append('files', blob, name)
    return fetch(base + (web ? 'merge-pdf' : 'v1/merge') + (progressId ? '?progressId=' + progressId : ''), {
      method: 'POST', body, signal, headers: web ? {} : { 'x-rapidapi-proxy-secret': secret },
    })
  }
  async function binary() {
    const response = await post()
    assert.equal(response.status, 200, logs.join('').slice(-800))
    assert.match(response.headers.get('content-type'), /application\/pdf/)
    assert.equal((await PDFDocument.load(await response.arrayBuffer())).getPageCount(), 60)
  }
  const web = await post(true)
  assert.equal(web.status, 200, logs.join('').slice(-800))
  assert.ok((await web.json()).success)
  await Promise.all(Array.from({ length: 3 }, binary))
  await Promise.all([binary(), binary()])
  await until(async () => (await health())?.running === 0)
  const stats = await health()
  assert.equal(stats.started, 6)
  assert.equal(stats.failed, 0)
  const bad = new FormData()
  for (const f of ['bad-a.pdf', 'bad-b.pdf']) bad.append('files', new Blob(['invalid PDF']), f)
  const rejected = await fetch(base + 'v1/merge', { method: 'POST', body: bad, headers: { 'x-rapidapi-proxy-secret': secret } })
  assert.ok(rejected.status >= 400)
  await until(async () => (await dashboard()).files.failed === 2)
  assert.equal((await dashboard()).jobs.failed, 1)
  const failures = base + 'admin/dash/conversion-failures'
  const headers = { Authorization: 'Bearer ' + token }
  const list = async () => (await (await fetch(failures, { headers })).json()).rows
  const retry = id => fetch(failures + '/' + id + '/retry', { method: 'POST', headers })
  assert.equal((await fetch(failures)).status, 401)
  assert.equal((await fetch(failures + '/missing/retry', { method: 'POST' })).status, 401)
  assert.equal((await retry('missing')).status, 404)
  const invalid = (await list()).find(row => row.tool === 'v1-merge')
  assert.equal(invalid.files.length, 2)
  assert.equal((await retry(invalid.id)).status, 409)
  const one = new FormData()
  one.append('files', blob, 'incomplete.pdf')
  const single = await fetch(base + 'merge-pdf', { method: 'POST', body: one })
  assert.equal(single.status, 400)
  assert.equal(single.headers.get('x-smallpdf-failure'), null)
  const incomplete = (await list()).find(row => row.tool === 'merge-pdf')
  assert.equal(incomplete.files[0].name, 'incomplete.pdf')
  assert.match(incomplete.reason, /two PDF/)
  assert.equal((await retry(incomplete.id)).status, 409)
  // Simulate an interrupted merge with two retained, valid inputs.
  const folder = path.join(dir, 'failed-inputs', incomplete.id)
  const record = path.join(folder, 'meta.json')
  const meta = JSON.parse(fs.readFileSync(record))
  assert.match(meta.reason, /two PDF/)
  fs.copyFileSync(path.join(folder, 'input-1.pdf'), path.join(folder, 'input-2.pdf'))
  meta.files.push({ ...meta.files[0], stored: 'input-2.pdf', originalname: 'second.pdf' })
  meta.status = 503
  meta.reason = 'Worker interrupted'
  fs.writeFileSync(record, JSON.stringify(meta))
  const before = (await health()).started
  const results = await Promise.all([retry(incomplete.id), retry(incomplete.id)])
  assert.deepEqual(results.map(x => x.status).sort(), [200,409])
  assert.match((await results.find(x => x.ok).json()).message, /Succeeded/)
  assert.equal((await health()).started, before + 1)
  assert.equal((await retry(incomplete.id)).status, 409)
  assert.equal((await list()).length, 2)
  // Hold both real workers so queue position, cancellation, saturation and
  // deadline handling can be checked without running CPU-intensive jobs.
  a.kill('SIGSTOP')
  b.kill('SIGSTOP')
  const controller = new AbortController()
  const id = randomUUID().replaceAll('-', '')
  const cancelled = post(true, controller.signal, id).catch(e => e.name)
  await until(async () => (await health())?.waiting === 1)
  const progress = await fetch(base + 'tool-progress/' + id)
  const reader = progress.body.getReader()
  assert.match(new TextDecoder().decode((await reader.read()).value), /"phase":"queued","current":1/)
  const queued = [post(), post()]
  await until(async () => (await health())?.waiting === 3)
  const snapshot = await dashboard()
  assert.equal(snapshot.files.waiting, 6)
  assert.equal(snapshot.jobs.waiting, 3)
  assert.ok(!JSON.stringify(snapshot).includes('one.pdf'))
  assert.equal((await (await post()).json()).code, 'QUEUE_FULL')
  controller.abort()
  assert.equal(await cancelled, 'AbortError')
  await reader.cancel()
  await until(async () => (await health())?.cancelled === 1)
  for (const response of await Promise.all(queued)) {
    assert.equal((await response.json()).code, 'QUEUE_TIMEOUT')
  }
  assert.equal((await health()).expired, 2)
  a.kill('SIGCONT')
  b.kill('SIGCONT')
  await binary()
  a.kill('SIGTERM')
  await until(async () => (await health())?.workers === 1)
  await until(async () => (await dashboard()).workers[0].state === 'offline')
  assert.equal((await dashboard()).workers[1].state, 'idle')
  await binary()
  b.kill('SIGTERM')
  await until(async () => (await health())?.workers === 0)
  assert.equal((await post()).status, 503)
  cache.kill('SIGTERM')
  await until(async () => !(await health())?.redis)
  const down = await dashboard()
  assert.equal(down.redis, 'offline')
  assert.equal(down.bullmq, 'unavailable')
  assert.deepEqual(down.workers.map(w => w.state), ['unknown', 'unknown'])
  assert.equal((await post()).status, 503)
  cache = redis()
  worker()
  await until(async () => (await health())?.workers === 1)
  await binary()
})
