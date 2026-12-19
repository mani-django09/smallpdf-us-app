const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs/promises')
const os = require('node:os')
const path = require('node:path')
const express = require('express')
const { createGuestDelete } = require('../guestDelete')

const job = '1790000000000-abcdef0123456789ab'

async function fixture(t) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'guest-result-'))
  const service = createGuestDelete(root)
  const app = express()
  app.use(express.json())
  app.delete('/api/guest-file', service.handle)
  const server = await new Promise(resolve => {
    const listener = app.listen(0, '127.0.0.1', () => resolve(listener))
  })
  t.after(async () => {
    server.close()
    await fs.rm(root, { recursive: true, force: true })
  })
  const file = name => path.join(root, name)
  async function put(name) {
    await fs.mkdir(path.dirname(file(name)), { recursive: true })
    await fs.writeFile(file(name), 'test')
  }
  async function issue(tool, result, user, input) {
    const route = '/api/' + tool
    app.post(route, service.wrap(route, (req, res) => res.json(result)))
    if (user) {
      const response = await service.wrap(route, (_, res) => res.json(result))({ user }, { statusCode: 200, json: v => v })
      return response.guestDeleteToken
    }
    const res = await fetch(url + route, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(input) })
    const body = await res.json()
    if (body.guestDeleteToken) assert.equal(res.headers.get('cache-control'), 'private, no-store')
    return body.guestDeleteToken
  }
  const url = 'http://127.0.0.1:' + server.address().port
  const remove = (token, extra) => fetch(url + '/api/guest-file', {
    method: 'DELETE', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ token, ...extra }),
  })
  return { put, issue, remove, file, service }
}

test('guest token deletes only its own output and is consumed after success', async t => {
  const { put, issue, remove, file } = await fixture(t)
  const name = 'uploads/merged-' + job + '.pdf'
  await put(name)
  await put('uploads/other.pdf')
  const token = await issue('merge-pdf', { success: true, downloadUrl: '/' + name })
  assert.match(token, /^[a-f0-9]{64}$/)
  assert.equal((await remove(job)).status, 400)
  assert.equal((await remove('0'.repeat(64))).status, 404)
  assert.equal(await fs.readFile(file(name), 'utf8'), 'test')
  const res = await remove(token, { path: 'uploads/other.pdf' })
  assert.deepEqual(await res.json(), { success: true })
  await assert.rejects(fs.stat(file(name)), { code: 'ENOENT' })
  assert.equal(await fs.readFile(file('uploads/other.pdf'), 'utf8'), 'test')
  assert.equal((await remove(token)).status, 404)
})

test('job folder, duplicate upload, and archive are all removed after worker restart', async t => {
  const { put, issue, file } = await fixture(t)
  const files = ['uploads/excel-' + job + '-a.pdf', 'converted/' + job + '/a.pdf',
    'downloads/converted-excel-pdfs-' + job + '.zip']
  for (const name of files) await put(name)
  const token = await issue('excel-to-pdf', { success: true, jobId: job, downloadUrl: '/' + files[0] })
  const restarted = createGuestDelete(file('.'))
  const response = await restarted.handle({ body: { token } }, { set() {}, json: v => v })
  assert.equal(response.success, true)
  for (const name of files) await assert.rejects(fs.stat(file(name)), { code: 'ENOENT' })
})

test('batch images and metadata are scoped to the exact job', async t => {
  const { put, issue, remove, file } = await fixture(t)
  const names = [job + '-page-1.png', job + '-page-2.png', job + '-names.json',
    job + '-zipname.txt', 'converted-images-' + job + '-123.zip']
  for (const name of [...names, job + 'a-page-1.png']) await put('uploads/' + name)
  const token = await issue('pdf-to-png', { success: true, jobId: job })
  assert.equal((await remove(token)).status, 200)
  assert.deepEqual(await fs.readdir(file('uploads')), [job + 'a-page-1.png'])
})

test('no guest control for account files, errors or invalid job paths', async t => {
  const { issue } = await fixture(t)
  assert.equal(await issue('compress-image', { success: true, jobId: job }, { id: 42 }), undefined)
  assert.equal(await issue('pdf-to-word', { success: false, jobId: job }), undefined)
  assert.equal(await issue('pdf-to-excel', { success: true, jobId: '..' }), undefined)
  assert.equal(await issue('split-pdf', { success: true, downloadUrl: '/uploads/../other' }), undefined)
})

test('OCR result supports retry on I/O error and expiry prevents deletion', async t => {
  const { file, issue, put, remove } = await fixture(t)
  const name = 'uploads/ocr-' + job + '.pdf'
  await fs.mkdir(file(name), { recursive: true })
  const token = await issue('ocr-pdf', { pdfUrl: '/' + name })
  assert.equal((await remove(token)).status, 500)
  await fs.rmdir(file(name))
  await put(name)
  assert.equal((await remove(token)).status, 200)
  await put(name)
  const expired = await issue('edit-pdf', { success: true, downloadUrl: '/' + name })
  const dir = file('data/guest-delete')
  const manifest = path.join(dir, (await fs.readdir(dir))[0])
  const record = JSON.parse(await fs.readFile(manifest, 'utf8'))
  await fs.writeFile(manifest, JSON.stringify({ ...record, expires: 0 }))
  assert.equal((await remove(expired)).status, 410)
  assert.equal(await fs.readFile(file(name), 'utf8'), 'test')
})

test('split output removes only the thumbnails linked by its original analysis ticket', async t => {
  const { issue, put, remove, file } = await fixture(t)
  const name = 'uploads/' + job + '-split-a.pdf'
  const page = 'uploads/thumbnails/' + job + '/page-1.png'
  await put(name)
  await put(page)
  await put('uploads/thumbnails/other/page-1.png')
  const thumbnailToken = await issue('analyze-pdf', { success: true, jobId: job })
  const token = await issue('split-pdf', { success: true, downloadUrl: '/' + name }, null, { thumbnailToken })
  assert.equal((await remove(token)).status, 200)
  for (const path of [name, page]) await assert.rejects(fs.stat(file(path)), { code: 'ENOENT' })
  assert.equal(await fs.readFile(file('uploads/thumbnails/other/page-1.png'), 'utf8'), 'test')
})

test('all web conversion output layouts issue usable guest tokens', async t => {
  const { issue, put, remove, file } = await fixture(t)
  const layouts = {
    'word-to-pdf': 'uploads/1790000000000-123456abcdef-resume.pdf',
    'pdf-to-jpg': 'uploads/1790000000000-123456abcdef-resume-images.zip',
    'png-to-pdf': 'uploads/images-combined-' + job + '.pdf',
    'jpg-to-pdf': 'uploads/converted-images-' + job + '.pdf',
    'compress-image': 'compressed/' + job + '/photo.jpg',
    'compress-pdf-batch': 'compressed/' + job + '/compressed.pdf',
    'unlock-pdf': 'unlocked/' + job + '/a.pdf',
    'png-to-webp': 'uploads/' + job + '-compressed-1.webp',
    'webp-to-png': 'uploads/' + job + '-page-1.png',
    'heic-to-jpg': 'uploads/' + job + '-heicjpg-1.jpg',
    'heic-to-png': 'uploads/' + job + '-heicpng-1.png',
  }
  for (const tool of ['pdf-to-word', 'pdf-to-ppt', 'pdf-to-excel', 'ppt-to-pdf']) {
    layouts[tool] = 'converted/' + job + '/document'
  }
  for (const tool of ['edit-pdf', 'protect-pdf', 'rotate-pdf', 'redact-pdf', 'protect-pdf-batch', 'rotate-pdf-batch']) {
    layouts[tool] = 'uploads/' + job + '-result.pdf'
  }
  for (const [tool, name] of Object.entries(layouts)) {
    await put(name)
    const direct = name.startsWith('uploads/') && !/^(heic-|webp-|png-to-webp)/.test(tool)
    const token = await issue(tool, { success: true, jobId: job, downloadUrl: direct ? '/' + name : undefined })
    assert.equal((await remove(token)).status, 200, tool)
    await assert.rejects(fs.stat(file(name)), { code: 'ENOENT' }, tool)
  }
})
