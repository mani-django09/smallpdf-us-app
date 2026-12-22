const test = require('node:test')
const assert = require('node:assert/strict')
const path = require('node:path')
const fs = require('node:fs')

process.chdir(path.resolve(__dirname, '..'))
const { getPageMessages } = require('../lib/i18nLoader')
const languages = fs.readdirSync('messages').filter(lang => lang !== 'en')
const reference = require('../lib/pageCopy/hi.json')

test('each localized section has the same nonempty labels and preserves API syntax', () => {
  for (const locale of languages) {
    const dict = require('../lib/pageCopy/' + locale + '.json')
    assert.deepEqual(Object.keys(dict).sort(), Object.keys(reference).sort())
    for (const [section, entries] of Object.entries(dict)) {
      assert.deepEqual(Object.keys(entries).sort(), Object.keys(reference[section]).sort())
      for (const [key, value] of Object.entries(entries)) {
        const where = locale + '/' + section + ': ' + key
        assert.ok(value.trim() && !/ZX\s*\d+Q|�/.test(value), where)
        const tokens = key.match(/\x60[^\x60]+\x60|\b\w+_\w+(?:=true)?|\/templates\/render|\/api\/v1\/templates|test=true|simulated=true|document\.pdf|wp-config\.php|fileinfo|X-Target-Reached|X-Min-Size-KB/g)
        for (const token of tokens || []) assert.ok(value.includes(token), where + ' missing ' + token)
      }
    }
  }
})

test('localized pages receive the matching section without leaking into unrelated pages', () => {
  const routes = [
    ['developers', ['developers'], 'developers'],
    ['developers', ['developers'], 'developers/docs/[guide]'],
    ['developers/home', [], 'developers/home'],
    ['developers/templates', [], 'developers/templates'],
    ['api-pricing', [], 'api-pricing'],
    ['auth', ['auth']], ['pricing', ['pricing']], ['admin', []],
    ['status', []], ['extension-privacy', []],
  ]
  for (const locale of languages) {
    const dict = require('../lib/pageCopy/' + locale + '.json')
    for (const [section, ns, developer] of routes) {
      const page = getPageMessages(locale, ns, developer, section)
      const labels = page[locale + 'Labels'] || page.pageCopy
      for (const key of Object.keys(dict[section])) assert.ok(labels[key], locale + ': ' + key)
      assert.ok(Buffer.byteLength(JSON.stringify(page)) < 128 * 1024, locale + '/' + section)
    }
    assert.equal(getPageMessages(locale, ['mergePdf']).pageCopy, undefined)
  }
  assert.equal(getPageMessages('en', ['developers'], 'developers').pageCopy, undefined)
})
