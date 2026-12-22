const { test } = require('node:test')
const assert = require('node:assert/strict')
const { ocrLangFrom, ocrWordsFromData } = require('../services/ocr')
const { createLocalWorker } = require('../hindiOcr')

test('unknown languages cannot silently become English', () => {
  assert.equal(ocrLangFrom(), 'eng')
  assert.equal(ocrLangFrom('bad'), undefined)
  assert.equal(ocrLangFrom('hin+eng'), 'eng+hin')
})

test('all website locales load their packaged OCR models offline', async t => {
  const { ocrLanguages } = await import('../../frontend/lib/ocrLanguages.mjs')
  assert.equal(Object.keys(ocrLanguages).length, 16)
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
