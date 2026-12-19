const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs/promises')
const os = require('node:os')
const path = require('node:path')
const retention = require('../fileRetention')

function fixture(rows, unlink) {
  return retention({
    unlink,
    dbAll: async (sql, [now]) => {
      assert.match(sql, /expires_at <= \?/)
      return rows.filter(row => row.expires_at <= now)
    },
    dbRun: async (sql, [id]) => {
      assert.equal(sql, 'DELETE FROM user_files WHERE id = ?')
      const index = rows.findIndex(row => row.id === id)
      if (index >= 0) rows.splice(index, 1)
    },
  })
}

test('expiry removes only expired files, including already missing outputs', async t => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'retention-'))
  const expired = path.join(dir, 'expired.pdf')
  const current = path.join(dir, 'current.pdf')
  t.after(async () => {
    await fs.rm(current, { force: true })
    await fs.rm(expired, { force: true })
    await fs.rmdir(dir)
  })
  await fs.writeFile(expired, 'expired')
  await fs.writeFile(current, 'current')
  const rows = [
    { id: 1, stored_path: expired, expires_at: 0 },
    { id: 2, stored_path: path.join(dir, 'missing'), expires_at: 0 },
    { id: 3, stored_path: current, expires_at: Date.now() + 60000 },
  ]
  await fixture(rows).sweepExpiredFiles()
  assert.deepEqual(rows.map(r => r.id), [3])
  await assert.rejects(fs.access(expired), { code: 'ENOENT' })
  assert.equal(await fs.readFile(current, 'utf8'), 'current')
})

test('manual deletion reports I/O failure and expiry retries without blocking other rows', async () => {
  const rows = [{ id: 1, stored_path: 'busy', expires_at: 0 }, { id: 2, stored_path: 'other', expires_at: 0 }]
  let busy = true
  const service = fixture(rows, async name => {
    if (busy && name === 'busy') throw Object.assign(new Error('busy'), { code: 'EBUSY' })
  })
  await assert.rejects(service.removeRecordedFile(rows[0]), { code: 'EBUSY' })
  await service.sweepExpiredFiles()
  assert.deepEqual(rows.map(r => r.id), [1])
  busy = false
  await service.sweepExpiredFiles()
  assert.equal(rows.length, 0)
})

test('overlapping sweeps do not delete twice', async () => {
  const rows = [{ id: 1, stored_path: 'test', expires_at: 0 }]
  let calls = 0
  const service = fixture(rows, async () => { calls++ })
  await Promise.all([service.sweepExpiredFiles(), service.sweepExpiredFiles()])
  assert.equal(calls, 1)
})
