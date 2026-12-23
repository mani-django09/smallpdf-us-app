const { test } = require('node:test')
const assert = require('node:assert/strict')
const { ocrLangFrom, ocrWordsFromData, recognizePage } = require('../services/ocr')
const { createLocalWorker } = require('../hindiOcr')

test('unknown languages cannot silently become English', () => {
  assert.equal(ocrLangFrom(), 'eng')
  assert.equal(ocrLangFrom('bad'), undefined)
  assert.equal(ocrLangFrom('hin+eng'), 'eng+hin')
})

test('all website locales load their packaged OCR models offline', async t => {
  const { ocrLanguages } = await import('../../frontend/lib/ocrLanguages.mjs')
  assert.equal(Object.keys(ocrLanguages).length, 18)
  for (const [locale, [code]] of Object.entries(ocrLanguages)) {
    await t.test(locale, async () => {
      const model = ocrLangFrom(locale)
      assert.equal(model, ocrLangFrom(code))
      assert.ok(model.split('+').includes(code))
      const worker = await createLocalWorker(model)
      try {
        const image = require('node:path').join(__dirname, 'fixtures/ocr-hi-en.png')
        const { data } = await worker.recognize(image)
        assert.match(data.text, /12345/)
      } finally {
        await worker.terminate()
      }
    })
  }
})

test('Traditional Chinese retries oversized uncertain glyphs and restores page coordinates', async () => {
  const png = await require('sharp')({ create: { width: 500, height: 400, channels: 3, background: 'white' } }).png().toBuffer()
  const sample = (text, confidence, height) => {
    const words = [{ text, confidence, bbox: { y0: 0, y1: height } }]
    return { confidence, blocks: [{ paragraphs: [{ lines: [{ words }] }] }] }
  }
  const original = sample('體中文', 60, 100)
  const better = sample('繁體中文', 92, 45)
  const model = ocrLangFrom('zh-tw')
  const run = async (...results) => {
    const worker = { recognize: async () => ({ data: results.shift() }) }
    const result = await recognizePage(worker, png, model, 300)
    assert.equal(results.length, 0)
    return result
  }
  const improved = await run(original, better)
  assert.equal(improved.data, better)
  assert.equal(improved.pxToPt * 45, 24)
  assert.deepEqual(await run(original, sample('中', 40, 45)), { data: original, pxToPt: 0.24 })
  assert.equal((await run(sample('繁體', 98, 100))).pxToPt, 0.24)
  assert.equal((await run(sample('中文', 65, 30))).pxToPt, 0.24)
})

test('Korean OCR preserves spaces between words without inserting them between syllables', () => {
  const line = {
    text: '문서 테스트',
    bbox: { y0: 0 },
    words: ['문서', '테', '스', '트'].map((text, i) => ({
      text, confidence: 95, bbox: { x0: i * 40, x1: i * 40 + 15, y0: 0, y1: 20 },
    })),
  }
  const data = { blocks: [{ paragraphs: [{ lines: [line] }] }] }
  assert.deepEqual(ocrWordsFromData(data, 1, 'kor+eng').map(w => w.text), ['문서', '테스트'])
})
