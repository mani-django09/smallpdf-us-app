const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')

// Exercise the browser transport without a network, login or real timers.
function setup() {
  let xhr, stream, subscribe
  const changes = []
  const source = fs.readFileSync(path.join(__dirname, '../lib/postWithProgress.js'), 'utf8')
    .replace(/^import .*$/gm, '').replace('export function', 'function')
  const context = {
    performance, finishRequest: () => {},
    getClientId: () => 'test', localStorage: { getItem: () => null },
    location: new URL('https://example.test/'), URL, Headers, Response, DOMException,
    crypto: require('node:crypto').webcrypto,
    XMLHttpRequest: class {
      constructor() { xhr = this; this.upload = {} }
      open(method, url) { this.url = url }
      setRequestHeader() {}
      send() {}
      abort() { this.onabort() }
      getAllResponseHeaders() { return 'Content-Type: application/json' }
    },
    EventSource: class {
      constructor(url) { stream = this; this.url = url }
      addEventListener(name, handler) { this[name] = handler }
      close() { this.closed = true }
    },
    setTimeout(fn) { subscribe = fn },
    clearTimeout() { subscribe = null },
  }
  context.window = context
  vm.runInNewContext(source, context)
  const post = signal => context.postWithProgress('/api/example', { signal }, event => changes.push(event))
  return { post, changes, xhr: () => xhr, connect() { subscribe(); return stream } }
}

test('upload bytes, real server events and response bytes have independent units', async () => {
  const h = setup()
  const pending = h.post()
  const xhr = h.xhr()
  xhr.upload.onprogress({ lengthComputable: true, loaded: 42, total: 150 })
  assert.equal(h.changes.at(-1).loaded, 42)
  xhr.upload.onload()
  const stream = h.connect()
  assert.ok(stream.url.endsWith(new URL(xhr.url).searchParams.get('progressId')))
  assert.equal(h.changes.at(-1).phase, 'processing')
  assert.equal(h.changes.at(-1).fraction, undefined)
  stream.onmessage({ data: JSON.stringify({ phase: 'scan', fraction: 0.35 }) })
  assert.equal(h.changes.at(-1).fraction, 0.35)
  stream.finished()
  stream.onerror()
  assert.equal(h.changes.at(-1).phase, 'scan')
  xhr.status = 200
  xhr.response = '{"success":true}'
  xhr.onprogress({ loaded: 16, total: 16, lengthComputable: true })
  xhr.onload()
  assert.ok(stream.closed)
  assert.equal(h.changes.at(-1).phase, 'receiving')
  assert.ok((await (await pending).json()).success)
})

test('lost progress connection preserves the daily limit response', async () => {
  const h = setup()
  const pending = h.post()
  const xhr = h.xhr()
  xhr.upload.onload()
  const stream = h.connect()
  stream.onerror()
  assert.ok(stream.closed)
  xhr.status = 429
  xhr.response = '{"error":"DAILY_LIMIT_EXCEEDED"}'
  xhr.onload()
  const response = await pending
  assert.equal(response.status, 429)
  assert.equal((await response.json()).error, 'DAILY_LIMIT_EXCEEDED')
  assert.equal(h.changes.at(-1).phase, 'processing')
})

test('queue cancellation closes both connections and stale controls cannot abort processing', async () => {
  const h = setup()
  const pending = h.post()
  h.xhr().upload.onload()
  const stream = h.connect()
  stream.onmessage({ data: '{"phase":"queued","current":2}' })
  const waiting = h.changes.at(-1)
  assert.equal(waiting.current, 2)
  stream.onmessage({ data: '{"phase":"processing"}' })
  waiting.cancel('stale')
  assert.ok(!stream.closed)
  h.xhr().status = 200
  h.xhr().onload()
  await pending

  const cancelled = h.post()
  h.xhr().upload.onload()
  const second = h.connect()
  second.onmessage({ data: '{"phase":"queued","current":1}' })
  h.changes.at(-1).cancel('Cancelled')
  await assert.rejects(cancelled, { name: 'AbortError', message: 'Cancelled' })
  assert.ok(second.closed)
})

test('aborting an upload also closes its progress connection', async () => {
  const h = setup()
  const controller = new AbortController()
  const pending = h.post(controller.signal)
  h.xhr().upload.onload()
  const stream = h.connect()
  controller.abort()
  await assert.rejects(pending, { name: 'AbortError' })
  assert.ok(stream.closed)
})
