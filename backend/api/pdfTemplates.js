const { randomUUID } = require('node:crypto')
const { PDFDocument, StandardFonts, rgb } = require('pdf-lib')
const db = require('../database')
const presets = [
  { id: 'invoice', title: 'Invoice', body: 'Invoice number: {{number}}\nDate: {{date}}\n\nBill to: {{customer}}\n\nAmount due: {{amount}}' },
  { id: 'receipt', title: 'Payment receipt', body: 'Received from {{customer}}\nAmount paid: {{amount}}\nDate: {{date}}\n\nThank you for your payment.' },
  { id: 'certificate', title: 'Certificate of completion', body: 'Presented to {{recipient}}\n\nFor completing {{course}}\n\nAwarded on {{date}}' },
]
const marker = /{{([a-zA-Z][a-zA-Z0-9_]{0,39})}}/g
const fields = body => [...new Set(Array.from(body.matchAll(marker), m => m[1]))]
const invalid = (res, error) => res.status(400).json({ code: 'BAD_TEMPLATE', error })

async function init() {
  await db.dbRun('CREATE TABLE IF NOT EXISTS api_pdf_templates (id TEXT PRIMARY KEY, user_id INTEGER NOT NULL, title TEXT NOT NULL, body TEXT NOT NULL)')
  await db.dbRun('CREATE INDEX IF NOT EXISTS pdf_template_owner ON api_pdf_templates(user_id)')
}

function register(router, auth, route) {
  router.get('/templates', auth, route(async (req, res) => {
    const rows = await db.dbAll('SELECT id,title,body FROM api_pdf_templates WHERE user_id=? ORDER BY rowid DESC', [req.user.id])
    res.json({ templates: [...presets, ...rows].map(t => ({ ...t, fields: fields(t.body) })) })
  }))
  router.post('/templates', auth, route(async (req, res) => {
    const { title, body } = req.body || {}
    if (typeof title !== 'string' || !/^[ -~]{1,40}$/.test(title) || !title.trim() ||
        typeof body !== 'string' || !/^[ -~\n]{1,1500}$/.test(body) || !fields(body).length ||
        fields(body).length > 24 || /[{}]/.test(body.replace(marker, ''))) {
      return invalid(res, 'Use a title and plain ASCII text with 1–24 fields such as {{customer}}.')
    }
    const id = randomUUID()
    const result = await db.dbRun('INSERT INTO api_pdf_templates SELECT ?,?,?,? WHERE (SELECT COUNT(*) FROM api_pdf_templates WHERE user_id=?)<50',
      [id, req.user.id, title.trim(), body, req.user.id])
    if (!result.changes) return res.status(409).json({ error: 'Maximum 50 custom templates.' })
    res.status(201).json({ id, title: title.trim(), body, fields: fields(body) })
  }))
  router.delete('/templates/:id', auth, route(async (req, res) => {
    const result = await db.dbRun('DELETE FROM api_pdf_templates WHERE user_id=? AND id=?', [req.user.id, req.params.id])
    res.sendStatus(result.changes ? 204 : 404)
  }))
}

// Render plain text in memory. Field values are never evaluated or interpolated twice.
async function render(req, res, sendPdf) {
  const { template_id: id, data } = req.body || {}
  if (typeof id !== 'string' || id.length > 64 || !data || typeof data !== 'object' || Array.isArray(data))
    return invalid(res, 'Provide template_id and a data object.')
  let template = presets.find(t => t.id === id)
  if (!template && req.user.id) template = await db.dbGet(
    'SELECT title,body FROM api_pdf_templates WHERE id=? AND user_id=? AND NOT EXISTS (SELECT 1 FROM org_keys WHERE key_id=?)',
    [id, req.user.id, req.apiKeyId])
  if (!template) return res.status(404).json({ code: 'TEMPLATE_NOT_FOUND', error: 'Template unavailable.' })
  const names = fields(template.body)
  for (const name of names) {
    if (!Object.hasOwn(data, name) || !(Number.isFinite(data[name]) ||
        (typeof data[name] === 'string' && /^[ -~]{1,240}$/.test(data[name]) && data[name].trim())))
      return invalid(res, 'Missing or invalid field: ' + name)
  }
  if (Object.keys(data).length !== names.length) return invalid(res, 'Unexpected fields in data.')
  const text = template.body.replace(marker, (_, key) => String(data[key]))
  if (text.length > 4000) return invalid(res, 'Rendered text too long.')
  const doc = await PDFDocument.create()
  const regular = await doc.embedFont(StandardFonts.Helvetica)
  const bold = await doc.embedFont(StandardFonts.HelveticaBold)
  const page = doc.addPage([595, 842])
  const ink = rgb(0.07, 0.14, 0.23)
  const accent = rgb(0.02, 0.49, 0.39)
  const title = template.title
  page.drawRectangle({ x: 48, y: 775, width: 48, height: 5, color: accent })
  page.drawText(title, { x: 48, y: 724, font: bold, color: ink, size: Math.min(26, 495 / bold.widthOfTextAtSize(title, 1)) })
  page.drawRectangle({ x: 48, y: 696, width: 499, height: 1, color: accent })
  let y = 660
  for (let line of text.split('\n')) {
    do {
      if (y < 50) return invalid(res, 'Text exceeds one page. Shorten the template or its values.')
      let n = Math.min(160, line.length)
      while (regular.widthOfTextAtSize(line.slice(0, n), 13) > 495) n--
      if (n < line.length && line.lastIndexOf(' ', n) > 0) n = line.lastIndexOf(' ', n)
      page.drawText(line.slice(0, n), { x: 48, y, size: 13, font: regular, color: ink })
      line = line.slice(n).trimStart()
      y -= 22
    } while (line)
  }
  const bytes = Buffer.from(await doc.save())
  await req.meterUsage()
  res.set('Cache-Control', 'private, no-store')
  sendPdf(res, bytes, 'document.pdf')
}

module.exports = { init, register, render, presets }
