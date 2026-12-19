const test = require('node:test')
const assert = require('node:assert/strict')
const { fileMetrics, watchResult, dashboardReader } = require('../middleware/queueMonitor')

test('counts inputs across batches and distinguishes skipped files from failed jobs', () => {
  const metrics = fileMetrics()
  const first = { req: { files: [{}, {}, {}] } }
  const second = { req: { file: {} } }
  metrics.track(first)
  metrics.track(second)
  first.active = true
  assert.deepEqual(metrics.snapshot({}).files, { running: 3, waiting: 1, failed: 0 })
  const res = { json: x => x }
  watchResult(first.req, res, n => metrics.finish(first, n))
  res.json({ success: true, skipped: ['a'], errors: [{ file: 'a' }] })
  metrics.finish(first, 3)
  metrics.finish(second)
  assert.deepEqual(metrics.snapshot({}).files, { running: 0, waiting: 0, failed: 1 })
  first.req.route = { path: '/api/pdf-to-excel' }
  metrics.track(first)
  res.json({ success: true, fileCount: 1 })
  assert.equal(metrics.snapshot({}).files.failed, 3)
})

test('identifies a busy worker without exposing tickets or file names', async () => {
  const read = dashboardReader({
    client: { mget: async () => ['private-ticket', 'idle'] },
    queue: { isPaused: async () => true }, events: { running: true },
    pending: new Map([['private-ticket', { inputs: 4, name: 'secret.pdf' }]]),
    snapshot: () => ({}),
  })
  assert.deepEqual(await read(), {
    redis: 'online', bullmq: 'paused',
    workers: [{ id: 1, state: 'busy', files: 4 }, { id: 2, state: 'idle', files: null }],
  })
})
