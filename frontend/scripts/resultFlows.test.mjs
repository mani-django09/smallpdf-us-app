import test from 'node:test'
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { zipSync } from 'fflate'
import { zipFiles } from '../lib/zipFiles.js'
import { conversionsThisMonth, recordConversion } from '../lib/usage.js'
import { validResult, bindResult } from '../lib/resultSession.js'

function storage() {
  const values = new Map()
  return {
    getItem: key => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
  }
}

test('reject mismatched files, jobs and invalid session data', () => {
  globalThis.sessionStorage = storage()
  const key = 'jpgConversionResult'
  for (const value of ['bad-json', 'null', '{}', '[]']) {
    sessionStorage.setItem(key, value)
    assert.equal(validResult('pdf-to-jpg', { file: '/b.jpg' }), false)
  }
  sessionStorage.setItem(key, JSON.stringify({ downloadUrl: '/a.jpg' }))
  assert.equal(validResult('pdf-to-jpg', { file: '/b.jpg' }), false)
  assert.equal(validResult('pdf-to-jpg', { file: '/a.jpg' }), true)
  sessionStorage.setItem('splitPdfResult', JSON.stringify({ jobId: 'one' }))
  assert.equal(validResult('split-pdf', { jobId: 'two' }), false)
})

test('a previous tab-only result link cannot show the next conversion', () => {
  globalThis.sessionStorage = storage()
  function save(name) {
    sessionStorage.setItem('ocrPdfResult', JSON.stringify({ pdfUrl: name }))
    return Object.fromEntries(new URL(bindResult('/ocr-pdf/download'), 'https://example.test').searchParams)
  }
  const a = save('one.pdf')
  assert.ok(a.resultRef)
  const b = save('two.pdf')
  assert.equal(validResult('ocr-pdf', a), false)
  assert.equal(validResult('ocr-pdf', b), true)
})

test('usage counts completed jobs independently of the old download counter', () => {
  globalThis.localStorage = storage()
  localStorage.setItem('smpdf_use_count', '99')
  assert.equal(conversionsThisMonth(), 0)
  recordConversion()
  assert.equal(conversionsThisMonth(), 1)
  assert.equal(conversionsThisMonth(), 1)
  recordConversion()
  assert.equal(conversionsThisMonth(), 2)
})

test('archive extraction reads multiple chunks, filters entries and supports cancellation', async () => {
  const bytes = randomBytes(300000)
  const archive = new Blob([zipSync({ 'one.pdf': bytes, 'folder/two.pdf': bytes, 'ignore.txt': bytes })])
  const type = name => name.endsWith('.pdf') && 'application/pdf'
  const files = await zipFiles(archive, type)
  assert.deepEqual(files.map(file => file.name), ['one.pdf', 'two.pdf'])
  for (const file of files) assert.deepEqual(Buffer.from(await file.arrayBuffer()), bytes)
  await assert.rejects(zipFiles(archive, type, AbortSignal.abort()), { name: 'AbortError' })
})
