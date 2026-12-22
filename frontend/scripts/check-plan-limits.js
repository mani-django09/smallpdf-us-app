// Fails (exit 1) if frontend/lib/planLimits.js and the backend limit tables disagree.
// Usage: node frontend/scripts/check-plan-limits.js
const fs = require('fs')
const path = require('path')

const src = fs.readFileSync(path.join(__dirname, '../lib/planLimits.js'), 'utf8')
  .replace(/^export (const|function)/gm, '$1')
const names = [...src.matchAll(/^(?:const|function) (\w+)/gm)].map((m) => m[1])
const fe = new Function(`${src}\nreturn {${names.join(',')}}`)()

const be = require('../../backend/middleware/fileSizeLimiter.js')
const batchSrc = fs.readFileSync(path.join(__dirname, '../../backend/middleware/batchLimiter.js'), 'utf8')
const beBatch = new Function(batchSrc.match(/const BATCH_LIMITS = \{[\s\S]*?\n\}/)[0] + '\nreturn BATCH_LIMITS')()
const myFiles = fs.readFileSync(path.join(__dirname, '../../backend/myFiles.js'), 'utf8')
const hour = (k) => Number(myFiles.match(new RegExp(`${k}:\\s*(\\d+) \\* HOUR`))[1])

const bad = []
const cmp = (label, a, b) => { if (JSON.stringify(a) !== JSON.stringify(b)) bad.push(`${label}: frontend=${JSON.stringify(a)} backend=${JSON.stringify(b)}`) }

cmp('FREE_LIMITS', fe.FREE_LIMITS, be.FREE_LIMITS)
cmp('STARTER_LIMITS', fe.STARTER_LIMITS, be.STARTER_LIMITS)
cmp('FREE_DEFAULT', fe.FREE_DEFAULT, be.FREE_DEFAULT)
cmp('STARTER_DEFAULT', fe.STARTER_DEFAULT, be.STARTER_DEFAULT)
cmp('BATCH_LIMITS', fe.BATCH_LIMITS, beBatch)
cmp('retention starter', fe.RETENTION_HOURS.starter, hour('starter'))
cmp('retention pro', fe.RETENTION_HOURS.pro, hour('pro'))
cmp('retention agency', fe.RETENTION_HOURS.agency, hour('agency'))

const server = fs.readFileSync(path.join(__dirname, '../../backend/server.js'), 'utf8')
const m = server.match(/limits:\s*\{\s*fileSize:\s*(\d+) \* 1024 \* 1024/)
cmp('multer per-file MB', fe.MAX_FILE_MB, m && Number(m[1]))

const quota = fs.readFileSync(path.join(__dirname, '../../backend/middleware/sqliteRateStore.js'), 'utf8')
const daily = quota.match(/ocrCheckDaily\(ip, max = (\d+)\)/)
cmp('free OCR per day', fe.describeLimits('ocr-pdf', 'free').dailyConversions, daily && Number(daily[1]))
cmp('paid OCR per day', fe.describeLimits('ocr-pdf', 'starter').dailyConversions, null)
cmp('other free conversions', fe.describeLimits('merge-pdf', 'free').dailyConversions, 5)
if (bad.length) { console.error('MISMATCH:\n' + bad.join('\n')); process.exit(1) }
console.log('plan limits: frontend and backend agree')
