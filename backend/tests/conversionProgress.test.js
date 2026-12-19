const { test } = require('node:test')
const assert = require('node:assert/strict')
const { EventEmitter } = require('node:events')
const { trackConversion, streamProgress } = require('../middleware/conversionProgress')

function start(id) {
  const req = { method: 'POST', query: { progressId: id } }
  const res = new EventEmitter()
  let passed = false
  trackConversion(req, res, () => { passed = true })
  assert.ok(passed)
  return { req, res }
}

function listen(id) {
  const stream = Object.assign(new EventEmitter(), {
    writable: true, events: [], set() {},
    sendStatus(code) { this.status = code },
    write(frame) { this.events.push(JSON.parse(frame.slice(6))) },
    end(frame) { this.lastFrame = frame; this.writable = false; this.emit('close') },
  })
  streamProgress({ params: { id } }, stream)
  return stream
}

test('late subscribers receive the latest real phase, isolated per job and removed on close', () => {
  const a = start('a'.repeat(32))
  const b = start('b'.repeat(32))
  a.req.reportProgress('file', 2, 4)
  const first = listen(a.req.query.progressId)
  const second = listen(b.req.query.progressId)
  b.req.reportProgress('scan', 1, 2, 0.42)
  assert.deepEqual(first.events, [{ phase: 'file', current: 2, total: 4 }])
  assert.deepEqual(second.events, [{ phase: 'checking' }, { phase: 'scan', current: 1, total: 2, fraction: 0.42 }])
  first.end()
  a.req.reportProgress('saving')
  assert.equal(first.events.length, 1)
  a.res.emit('close')
  b.res.emit('close')
  assert.equal(second.writable, false)
  assert.match(second.lastFrame, /^event: finished\n/)
  assert.equal(listen(a.req.query.progressId).status, 204)
})

test('legacy clients and duplicate IDs do not interrupt or overwrite a conversion', () => {
  const id = 'c'.repeat(32)
  const original = start(id)
  for (const value of [undefined, 'invalid', id]) assert.equal(start(value).req.reportProgress, undefined)
  const stream = listen(id)
  original.req.reportProgress('processing')
  assert.equal(stream.events.at(-1).phase, 'processing')
  original.res.emit('close')
})
