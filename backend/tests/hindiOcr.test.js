const test = require('node:test')
const assert = require('node:assert/strict')
const path = require('node:path')
const { PDFDocument } = require('pdf-lib')
const { PDFParse } = require('pdf-parse')
const { createHindiWorker, cleanHindiText, hindiTextLayer } = require('../hindiOcr')

test('Hindi and English scan preserves conjuncts, names and leading digits', async () => {
  const worker = await createHindiWorker()
  try {
    await worker.setParameters({ tessedit_pageseg_mode: '3' })
    const { data } = await worker.recognize(path.join(__dirname, 'fixtures/ocr-hi-en.png'))
    const text = cleanHindiText(data.text)
    assert.match(text, /हिंदी भाषा और शिक्षा/)
    assert.match(text, /आवेदन संख्या 12345 और नाम Ravi Kumar/)
    assert.match(text, /Roll Number 12345/)
    assert.match(text, /नई दिल्ली भारत/)
  } finally {
    await worker.terminate()
  }
})

test('PDF search layer preserves logical Hindi word order, spaces and digits', async () => {
  const doc = await PDFDocument.create()
  const page = doc.addPage()
  const layer = hindiTextLayer(doc)
  let x = 20
  const expected = 'हिंदी शिक्षा दिल्ली English 12345'
  for (const word of expected.split(' ')) {
    layer.draw(page, word, 14, 0, x, 500)
    x += layer.widthOfTextAtSize(word, 14) + 2
  }
  const parser = new PDFParse({ data: await doc.save() })
  try {
    const { pages } = await parser.getText()
    assert.equal(pages[0].text.trim(), expected)
  } finally {
    await parser.destroy()
  }
})
