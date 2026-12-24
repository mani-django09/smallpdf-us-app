const fs = require('node:fs')
const path = require('node:path')
const { randomUUID } = require('node:crypto')
const { FAILED_INPUTS_DIR } = require('./failedInputs')

const fields = new Map()
for (const [field, tools] of Object.entries({
  file: 'word-to-pdf excel-to-pdf rotate-pdf pdf-to-text add-page-numbers organize-pdf pdf-to-jpg analyze-pdf split-pdf ppt-to-pdf ocr-pdf',
  pdf: 'pdf-to-png',
  files: 'merge-pdf png-to-pdf png-to-webp compress-image rotate-pdf-batch pdf-to-text-batch add-page-numbers-batch organize-pdf-batch compress-pdf-batch heic-to-jpg heic-to-png webp-to-png pdf-to-word jpg-to-pdf pdf-to-excel pdf-to-ppt',
})) for (const tool of tools.split(' ')) fields.set(tool, field)

// Never store arbitrary form data, password headers, edit text or credentials.
function optionsFor(req) {
  if (req.headers['x-pdf-password'] || req.query?.format || req.query?.quality) return null
  const options = {}
  for (const [key, value] of Object.entries(req.body || {})) {
    if (!/^(quality|orientation|pageSize|fitToPage|targetSizeKB|angle|pages|level|removePages|language|transforms)$/.test(key)
      || typeof value !== 'string' || value.length > 4096 || !/^[\w\s.,:{}"\[\]-]*$/.test(value)) return null
    options[key] = value
  }
  return options
}

// Map arbitrary converter output to safe explanations. Never expose command lines or paths.
function reason(text, status) {
  for (const [pattern, label] of [
    [/at least 2 pdf/i, 'Merge requires at least two PDF files.'],
    [/password|encrypt|locked pdf/i, 'Password missing, incorrect or file encrypted.'],
    [/time.?out|timed out/i, 'Conversion timed out.'],
    [/no text|no content/i, 'No readable text found.'],
    [/unsupported|not supported|file type/i, 'Unsupported file type or format.'],
    [/corrupt|unreadable|damaged|invalid pdf|not a pdf|invalid image|parse pdf/i, 'Invalid or unreadable file.'],
    [/too large|size limit/i, 'File exceeds the size limit.'],
    [/worker|interrupted/i, 'Worker interrupted or unavailable.'],
    [/page range|invalid page|pages selected/i, 'Invalid page selection.'],
    [/engines exhausted/i, 'All conversion engines failed.'],
    [/virus|malware/i, 'File blocked by security scan.'],
  ]) if (pattern.test(text)) return label
  return ({400:'Invalid input or missing options.', 422:'Conversion could not read the input.',
    429:'Conversion limit reached.', 503:'Service unavailable.', 504:'Conversion timed out.'})[status]
    || (status >= 500 ? 'Converter failed. No further safe details available.' : 'No detailed reason recorded.')
}

const pending = new Map()
const running = new Set()
function identifyRetry(req) {
  const key = req.headers['x-smallpdf-retry']
  const attempt = pending.get(key)
  if (attempt) pending.delete(key)
  return attempt
}

function history(dir = FAILED_INPUTS_DIR) {
  const valid = /^\d{4}-\d\d-\d\dT\d\d-\d\d-\d\d-\d{3}Z-[\w-]+-(?:\d{3}|aborted)-[a-f0-9]{6}$/
  async function get(id) {
    if (!valid.test(id)) return
    const folder = path.join(dir, id)
    try {
      const meta = JSON.parse(await fs.promises.readFile(path.join(folder, 'meta.json'), 'utf8'))
      const time = Date.parse(meta.time)
      if (!Number.isFinite(time) || Date.now() - time >= 86400000 || !meta.files.length) return
      const files = meta.files.map(f => ({ name: path.basename(String(f.originalname)).replace(/[\x00-\x1f\u202a-\u202e]/g, ''), size: f.size }))
      const { tool, status, partial, retry } = meta
      const singleMerge = tool === 'merge-pdf' && files.length < 2
      const why = singleMerge ? 'Merge requires at least two PDF files.' : meta.aborted ? 'Connection closed during conversion.'
        : meta.reason || reason([meta.error, meta.message].join(' '), status)
      let blocked = ''
      if (running.has(id)) blocked = 'Retry in progress'
      else if (retry === 'Succeeded') blocked = 'Already retried successfully'
      else if (singleMerge) blocked = 'Upload at least two files.'
      else if (!fields.has(tool) || meta.options === null || (meta.options === undefined && tool !== 'merge-pdf')
        || !meta.complete && meta.options !== undefined || /password|security scan/i.test(why)) blocked = 'New upload or original settings required.'
      else if (meta.files.some(f => !/^input-\d+[.a-z0-9]*$/i.test(f.stored) || !fs.existsSync(path.join(folder, f.stored)))) blocked = 'Input no longer available.'
      return { folder, meta, row: { id, time, tool, files, status, partial, reason: why, retry, blocked } }
    } catch { return null }
  }
  async function list() {
    const names = await fs.promises.readdir(dir).catch(e => { if (e.code === 'ENOENT') return []; throw e })
    const entries = await Promise.all(names.filter(x => valid.test(x)).sort().reverse().slice(0,100).map(get))
    return entries.filter(Boolean).map(x => x.row)
  }
  async function retry(id) {
    const entry = await get(id)
    if (!entry) return { status: 404, message: 'Failure expired or unavailable.' }
    const { row, meta, folder } = entry
    if (row.blocked || running.size) return { status: 409, message: row.blocked || 'Another retry is running.' }
    running.add(id)
    const key = randomUUID()
    const attempt = {}
    pending.set(key, attempt)
    try {
      const body = new FormData()
      for (const [k,v] of Object.entries(meta.options || {})) body.append(k,v)
      for (const f of meta.files) {
        const blob = await fs.openAsBlob(path.join(folder, f.stored), { type: f.mime || 'application/pdf' })
        body.append(fields.get(row.tool), blob, f.originalname)
      }
      // Re-enter the regular validation, limits and BullMQ route without a user session.
      const response = await fetch('http://127.0.0.1:' + (process.env.PORT || 5011) + '/api/' + row.tool, {
        method: 'POST', body, redirect: 'error', signal: AbortSignal.timeout(300000),
        headers: { 'x-smallpdf-retry': key, 'user-agent': 'Mozilla/5.0 SmallPDF Admin Retry' },
      })
      for await (const chunk of response.body) { /* discard output, including download links */ }
      meta.retry = response.ok && !attempt.partial ? 'Succeeded' : 'Failed · ' + (attempt.reason || reason('', response.status))
    } catch { meta.retry = 'Interrupted · check input and service availability.' }
    finally { pending.delete(key); running.delete(id) }
    // Rewriting only the metadata leaves the original directory retention clock intact.
    fs.writeFileSync(path.join(folder, 'meta.json'), JSON.stringify(meta), { mode: 0o600 })
    return { status: 200, message: 'Retry · ' + meta.retry }
  }
  return { list, retry }
}
module.exports = { history, optionsFor, identifyRetry, reason }
