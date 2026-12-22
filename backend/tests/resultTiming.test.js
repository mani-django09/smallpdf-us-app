const test = require('node:test')
const assert = require('node:assert/strict')
const timing = require('../resultTiming')

test('simultaneous guest and account jobs keep separate deadlines', async () => {
  const handler = timing.measure(async (req, res) => {
    if (req.saved) timing.retainedUntil(Date.now() + 86400000)
    await new Promise(resolve => setImmediate(resolve))
    return res.json({ success: true, processingMs: 32, jobId: req.id })
  })
  const [saved, guest] = await Promise.all([true, false].map(saved => handler({ saved }, { json: value => value })))
  assert.equal(saved.timing.retained, true)
  assert.ok(saved.timing.remainingMs > 86000000)
  assert.equal(guest.timing.retained, false)
  assert.equal(guest.timing.remainingMs, 55 * 60000)
  assert.equal(guest.timing.processingMs, 32)
})

test('errors pass through unchanged', () => {
  const fail = timing.measure((req, res) => res.json({ success: false }))
  assert.deepEqual(fail({}, { json: value => value }), { success: false })
})
