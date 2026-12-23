const test = require('node:test')
const assert = require('node:assert/strict')
// The Next server runs with frontend as its working directory.
process.chdir(require('node:path').resolve(__dirname, '..'))
const { getPageMessages } = require('../lib/i18nLoader')

for (const locale of ['zh-cn', 'zh-tw']) {
  test(locale + ' translates upload limits, privacy steps and the refund subject', () => {
    const fs = require('node:fs')
    const dir = 'messages/' + locale
    for (const file of fs.readdirSync(dir).filter(name => name.endsWith('.json'))) {
      assert.doesNotMatch(fs.readFileSync(dir + '/' + file, 'utf8'), /\bon (Starter|Pro)\b/, file)
    }
    const about = getPageMessages(locale, ['about'])[locale + 'Labels']
    for (const step of ['UPLOAD', 'PROCESS', 'SERVE', 'AUTO_DELETE', 'EXCEPTIONS']) {
      assert.match(about[step], /[一-鿿]/)
    }
    assert.match(getPageMessages(locale, ['refund']).refund.contactSubject, /退款/)
  })

  test(locale + ' includes translated navigation through aliased imports and API links', () => {
    const key = locale + 'Labels'
    const simplified = locale === 'zh-cn'
    const word = getPageMessages(locale, ['pdfToWord'])
    assert.equal(word[key]['Main navigation'], simplified ? '主导航' : '主導航')
    const docs = getPageMessages(locale, ['developers'], 'developers')
    assert.equal(docs[key].Docs, simplified ? '开发文档' : '開發文件')
    assert.equal(docs[key].Status, simplified ? '状态' : '狀態')
  })

  test(locale + ' preserves page counts, input limits and HEIC file type', () => {
    const messages = getPageMessages(locale, ['compressPdf', 'editPdf', 'addPageNumbers', 'heicToPng'])
    assert.equal(messages.compressPdf.preview.selectedOf, '/')
    assert.match(messages.editPdf.preview.pageOf, /\{current\} [页頁]，共 \{total\} [页頁]/)
    assert.match(messages.addPageNumbers.invalidStart, /\b1\b.*\b999999\b/)
    assert.match(messages.heicToPng.uploadButton, /\bHEIC\b/)
  })
}

for (const locale of ['nl', 'ko', 'zh-tw', 'zh-cn']) {
  test(locale + ' keeps shared, error and API labels in compact production pages', () => {
    const key = locale + 'Labels'
    const labels = require('../lib/' + key + '.json')
    const api = require('../lib/' + locale + 'Developer.json')
    const merge = getPageMessages(locale, ['mergePdf'])
    for (const label of ['Main navigation', 'Request failed']) {
      assert.ok(labels[label])
      assert.equal(merge[key][label], labels[label])
    }
    const docs = getPageMessages(locale, ['developers'], 'developers')
    assert.ok(api['Workflow API'])
    assert.equal(docs[key]['Workflow API'], api['Workflow API'])
    for (const page of [merge, docs, getPageMessages(locale, [], 'account/api')]) {
      assert.ok(Buffer.byteLength(JSON.stringify(page)) < 128 * 1024)
    }
  })
}
