const { test } = require('node:test')
const assert = require('node:assert/strict')
const { EventEmitter, once } = require('node:events')
const { setImmediate: tick } = require('node:timers/promises')
const { mkdtemp, writeFile, rm, readdir } = require('node:fs/promises')
const path = require('node:path')
const os = require('node:os')
const express = require('express')
const { createConversionQueue } = require('../middleware/conversionQueue')
const { trackConversion, streamProgress } = require('../middleware/conversionProgress')

function submit(queue, plan = 'free', handler) {
  const events = []
  const req = {
    user: { plan }, reportProgress: (...args) => events.push(args),
    refunds: 0, refundConversion() { this.refunds++ },
  }
  const res = Object.assign(new EventEmitter(), {
    statusCode: 200,
    set(k, v) { this[k] = v; return this },
    status(code) { this.statusCode = code; return this },
    json(body) { this.body = body; this.emit('finish') },
  })
  let finish
  const pending = new Promise(resolve => { finish = resolve })
  queue.wrap(handler || (() => pending))(req, res, err => { res.error = err })
  return { req, res, events, finish }
}

test('bounded paid priority, FIFO ties, live positions and no early release on disconnect', async () => {
  let time = 0
  const queue = createConversionQueue({ concurrency: 1, now: () => time })
  const first = submit(queue)
  const guest = submit(queue)
  const pro = submit(queue, 'pro')
  time = 6000
  const late = submit(queue, 'starter')
  first.res.emit('close')
  assert.equal(queue.stats().running, 1)
  assert.deepEqual(guest.events, [['queued', 1], ['queued', 2]])
  assert.deepEqual(late.events, [['queued', 3]])
  for (const [current, following] of [[first, pro], [pro, guest], [guest, late]]) {
    current.finish()
    await tick()
    assert.deepEqual(following.events.at(-1), ['processing'])
  }
  late.finish()
  await tick()
  assert.equal(queue.stats().running, 0)
})

test('overload, disconnect and timeout remove queued uploads and refund once', async t => {
  const folder = await mkdtemp(path.join(os.tmpdir(), 'conversion-queue-'))
  t.after(() => rm(folder, { recursive: true, force: true }))
  const file = path.join(folder, 'test.pdf')
  await writeFile(file, 'test')
  const queue = createConversionQueue({ concurrency: 1, capacity: 1, waitMs: 100 })
  const first = submit(queue)
  const cancelled = submit(queue)
  cancelled.req.files = [{ path: file }]
  const rejected = submit(queue)
  assert.equal(rejected.res.statusCode, 503)
  assert.equal(rejected.res.body.code, 'QUEUE_FULL')
  assert.equal(rejected.res['Retry-After'], '5')
  cancelled.res.emit('close')
  const expired = submit(queue)
  await once(expired.res, 'finish')
  assert.equal(expired.res.body.code, 'QUEUE_TIMEOUT')
  assert.deepEqual(await readdir(folder), [])
  for (const job of [cancelled, rejected, expired]) {
    job.res.emit('close')
    assert.equal(job.req.refunds, 1)
    assert.equal(job.req.queueDiscarded, true)
  }
  first.finish()
  await tick()
  assert.equal(queue.stats().started, 1)
  assert.equal(queue.stats().waiting, 0)
})

test('a thrown handler releases its slot and forwards the error once', async () => {
  const queue = createConversionQueue({ concurrency: 1 })
  const failed = submit(queue, 'free', async () => { throw Error('test failure') })
  const next = submit(queue)
  await tick()
  assert.equal(failed.res.error.message, 'test failure')
  assert.equal(queue.stats().failed, 1)
  assert.deepEqual(next.events.at(-1), ['processing'])
  next.finish()
})

test('HTTP web and API requests share slots and queued SSE reports the actual position', async t => {
  const queue = createConversionQueue({ concurrency: 2 })
  const app = express()
  const api = express.Router()
  app.use('/api/v1', api)
  app.get('/progress/:id', streamProgress)
  app.use(trackConversion)
  let active = 0, peak = 0, release
  const gate = new Promise(resolve => { release = resolve })
  const signals = new EventEmitter()
  async function convert(req, res) {
    peak = Math.max(peak, ++active)
    if (active === 2) signals.emit('full')
    await gate
    active--
    res.send('done')
  }
  queue.register(api)('/merge', convert)
  queue.register(app)('/merge', (req, res, next) => { next(); signals.emit('waiting') }, convert)
  const server = app.listen(0, '127.0.0.1')
  t.after(() => { release(); server.close(); server.closeAllConnections() })
  await once(server, 'listening')
  const base = 'http://127.0.0.1:' + server.address().port
  const post = url => fetch(base + url, { method: 'POST' }).then(r => r.text())
  const full = once(signals, 'full')
  const jobs = [post('/api/v1/merge'), post('/api/v1/merge')]
  await full
  const id = 'b'.repeat(32)
  const waiting = once(signals, 'waiting')
  jobs.push(post('/merge?progressId=' + id))
  await waiting
  const stream = await fetch(base + '/progress/' + id)
  const reader = stream.body.getReader()
  assert.match(new TextDecoder().decode((await reader.read()).value), /"phase":"queued","current":1/)
  release()
  assert.deepEqual(await Promise.all(jobs), ['done', 'done', 'done'])
  assert.equal(peak, 2)
  assert.equal(queue.stats().running, 0)
  await reader.cancel()
})
