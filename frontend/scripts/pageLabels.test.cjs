const test = require('node:test')
const assert = require('node:assert/strict')
// The Next server runs with frontend as its working directory.
process.chdir(require('node:path').resolve(__dirname, '..'))
const { getPageMessages } = require('../lib/i18nLoader')

for (const locale of ['nl', 'ko']) {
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
