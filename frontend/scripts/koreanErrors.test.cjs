const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const labels = { ...require('../lib/koLabels.json'), ...require('../lib/koDeveloper.json') }
const patterns = require('../lib/koErrorPatterns.json')

// Exercise the same hook as the pages with a minimal translations context.
function translator(koLabels) {
  const src = fs.readFileSync(path.join(__dirname, '../lib/i18n.js'), 'utf8')
  const hook = src.slice(src.indexOf('const errorPatterns'), src.indexOf('// Compatibility helper'))
  return vm.runInNewContext(hook.replace('export function', 'function') + '\nuseKoreanCopy()', {
    require: () => patterns, useCallback: fn => fn, useContext: () => ({ koLabels }), TranslationsContext: {}
  })
}
const ui = translator(labels)
const fallback = 'Request failed'
test('Korean errors preserve counts and filenames', () => {
  assert.match(ui('Free plan supports up to 2 pages. Your PDF has 17 pages. Upgrade to Pro for unlimited pages.', fallback), /17페이지/)
  assert.match(ui('Not a PDF: 한글 $&.png', fallback), /한글 \$&\.png/)
  for (const [parts, template] of patterns) {
    assert.equal(ui(parts.join('42'), fallback), template.replace(/\{\d+\}/g, '42'))
  }
})
test('unknown provider messages only fall back on Korean error surfaces', () => {
  assert.equal(ui('Service unavailable xyz', fallback), labels[fallback])
  assert.equal(ui('사용자 메시지', fallback), '사용자 메시지')
  assert.equal(ui('custom input'), 'custom input')
  assert.equal(translator(undefined)('File not found', fallback), 'File not found')
  assert.match(ui('Payment unconfirmed. Check payment history before retrying.', fallback), /결제 내역/)
})
