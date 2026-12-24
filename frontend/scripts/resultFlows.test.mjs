import test from 'node:test'
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { zipSync } from 'fflate'
import { zipFiles } from '../lib/zipFiles.mjs'
import { conversionsThisMonth, recordConversion } from '../lib/usage.mjs'
import { validResult, bindResult, resultQuery } from '../lib/resultSession.mjs'

test('delayed router data uses the actual URL and refuses ambiguous result keys', () => {
  globalThis.sessionStorage = storage()
  sessionStorage.setItem('mergeResult', JSON.stringify({ downloadUrl: '/a b.pdf' }))
  assert.equal(validResult('merge-pdf', resultQuery('?file=%2Fa%20b.pdf')), true)
  assert.equal(validResult('merge-pdf', resultQuery('?file=%2Fb.pdf')), false)
  for (const key of ['file', 'jobId', 'resultRef']) {
    assert.equal(validResult('merge-pdf', resultQuery('?' + key + '=a&' + key + '=b')), false)
  }
})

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

test('page removal keeps earlier edits when compressing the original again', async () => {
  const { removalPages } = await import('../lib/removalPages.mjs')
  assert.deepEqual(removalPages([1, 3], [2, 1]), [1, 2, 3, 4])
  assert.deepEqual(removalPages([2], []), [2])
  assert.deepEqual(removalPages(undefined, [2]), [2])
})

test('Hindi digits in sizes and search', async () => {
  const { normalizeDigits, searchText } = await import('../lib/numbers.mjs')
  assert.equal(normalizeDigits('१.५'), '1.5')
  assert.equal(searchText('५० केबी'), '50KB')
  assert.equal(searchText('50 KB'), '50KB')
})

test('slow file input can retry the selection and navigation cancels delivery', async t => {
  const { openToolWithFiles, pendingNotice } = await import('../lib/pendingUpload.mjs')
  let timeout, input, check, navigating
  const delivered = []
  const router = {
    href: path => '/hi' + path,
    push: async () => true,
    events: {
      on: (_, handler) => { navigating = handler },
      off: () => { navigating = null },
    },
  }
  const mocks = {
    window: { location: { pathname: '/hi/compress-pdf/' } },
    document: { querySelector: () => input },
    MutationObserver: class {
      constructor(fn) { check = fn }
      observe() {}
      disconnect() { check = null }
    },
    DataTransfer: class {
      files = []
      items = { add: file => this.files.push(file) }
    },
  }
  for (const [key, value] of Object.entries(mocks)) {
    const original = Object.getOwnPropertyDescriptor(globalThis, key)
    t.after(() => original ? Object.defineProperty(globalThis, key, original) : delete globalThis[key])
    globalThis[key] = value
  }
  t.mock.method(globalThis, 'setTimeout', fn => { timeout = fn })
  const files = [new File(['pdf'], 'demo.pdf')]
  await openToolWithFiles(router, '/compress-pdf', files)
  assert.ok(check)
  timeout()
  assert.ok(pendingNotice())
  input = { accept: '.pdf', dispatchEvent() { delivered.push(...this.files) } }
  pendingNotice().retry()
  assert.deepEqual(delivered, files)
  assert.equal(pendingNotice(), null)
  input = null
  await openToolWithFiles(router, '/compress-pdf', files)
  navigating()
  assert.equal(check, null)
  assert.equal(pendingNotice(), null)
})

test('localized PDF compression FAQ and features use the upload retention notice', async () => {
  const cwd = process.cwd()
  const { fileURLToPath } = await import('node:url')
  try {
    process.chdir(fileURLToPath(new URL('../', import.meta.url)))
    const { default: loader } = await import('../lib/i18nLoader.js')
    for (const locale of ['en', 'hi', 'ar', 'de', 'es', 'fr', 'id', 'it', 'ja', 'pl', 'pt', 'ru', 'tr', 'vi', 'ko']) {
      const { limits, compressPdf, account } = loader.getPageMessages(locale, ['compressPdf'])
      assert.equal(compressPdf.faq5Answer, limits.privacy.details)
      assert.equal(compressPdf.feature3Desc, limits.privacy.details)
      for (const text of [limits.privacy.banner, account.files.hours24, account.files.hours48]) {
        assert.ok(limits.privacy.details.includes(text), locale)
      }
    }
  } finally {
    process.chdir(cwd)
  }
})
