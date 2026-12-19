const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { EventEmitter } = require('node:events')

function fixture(t) {
  // The middleware derives its storage directory from __dirname.
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'failure-inputs-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const dir = path.join(root, 'middleware')
  fs.mkdirSync(dir)
  for (const name of ['failedInputs.js', 'failureHistory.js']) {
    fs.copyFileSync(path.join(__dirname, '../middleware', name), path.join(dir, name))
  }
  const { track, sweepFailedInputs, FAILED_INPUTS_DIR: store } = require(path.join(dir, 'failedInputs.js'))
  const pending = path.join(store, '.pending')
  function upload(statusCode, { metadataOnly = false, failureInfo, queueDiscarded } = {}) {
    const files = ['one.pdf', 'two.pdf'].map(originalname => {
      const file = path.join(root, originalname)
      fs.writeFileSync(file, originalname)
      return { originalname, path: file, size: fs.statSync(file).size }
    })
    const res = Object.assign(new EventEmitter(), { statusCode, json() {} })
    track({ files, headers: {}, path: '/api/merge-pdf', body: { password: 'private-value' },
      failureInfo, queueDiscarded }, res, metadataOnly)
    for (const f of files) fs.unlinkSync(f.path)
    res.json({ error: 'invalid private-value' })
    res.emit('finish')
    res.emit('close')
    assert.deepEqual(fs.readdirSync(pending), [])
    return fs.readdirSync(store).filter(name => name !== '.pending').map(name => path.join(store, name))
  }
  return { upload, pending, sweepFailedInputs }
}

test('successful, denied and discarded uploads leave no diagnostic copies', t => {
  const { upload } = fixture(t)
  for (const status of [200, 401, 403, 413, 429]) assert.deepEqual(upload(status), [], String(status))
  assert.deepEqual(upload(503, { queueDiscarded: true }), [])
})

test('partial conversion retains only the failed input and excludes private values', t => {
  const { upload } = fixture(t)
  const dirs = upload(200, { failureInfo: { partial: true, indices: [1] } })
  assert.equal(dirs.length, 1)
  const meta = fs.readFileSync(path.join(dirs[0], 'meta.json'), 'utf8')
  assert.doesNotMatch(meta, /private-value|one\.pdf/)
  const record = JSON.parse(meta)
  assert.equal(record.partial, true)
  assert.equal(record.files.length, 1)
  assert.equal(fs.readdirSync(dirs[0]).length, 2)
  assert.equal(fs.readFileSync(path.join(dirs[0], record.files[0].stored), 'utf8'), 'two.pdf')
})

test('metadata-only API failures keep neither uploaded bytes nor form data', t => {
  const { upload } = fixture(t)
  const [dir] = upload(422, { metadataOnly: true })
  assert.deepEqual(fs.readdirSync(dir), ['meta.json'])
  const meta = fs.readFileSync(path.join(dir, 'meta.json'), 'utf8')
  assert.doesNotMatch(meta, /private-value/)
  assert.deepEqual(JSON.parse(meta).files.map(f => f.originalname), ['one.pdf', 'two.pdf'])
})

test('sweep separates pending links from the longer failed conversion retention window', t => {
  const { upload, pending, sweepFailedInputs } = fixture(t)
  const [old] = upload(422)
  const fresh = upload(500).find(dir => dir !== old)
  const age = (file, minutes) => {
    const stamp = new Date(Date.now() - minutes * 60000)
    fs.utimesSync(file, stamp, stamp)
  }
  for (const mins of [50, 56]) {
    const file = path.join(pending, String(mins))
    fs.writeFileSync(file, 'pending')
    age(file, mins)
  }
  age(old, 1436)
  age(fresh, 1430)
  sweepFailedInputs()
  assert.deepEqual(fs.readdirSync(pending), ['50'])
  assert.equal(fs.existsSync(old), false)
  assert.ok(fs.existsSync(path.join(fresh, 'meta.json')))
})
