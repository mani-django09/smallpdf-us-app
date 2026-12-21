const { randomUUID } = require('node:crypto')
const { valid } = require('./workflows')
const rates = require('./creditRates')

const allowed = {
  angle: /^(90|180|270)$/, width: /^\d{1,4}$/, height: /^\d{1,4}$/, target_kb: /^\d{1,6}$/,
  target_mode: /^(strict|best-effort)$/, quality: /^\d{1,2}$/, opacity: /^\d{1,3}$/,
  language: /^(eng|eng\+hin)$/, page_size: /^(a4|letter)$/, text: /^[ -~]{1,100}$/,
}
const ranges = { width: [1,8192], height: [1,8192], target_kb: [5,500000], quality: [10,95], opacity: [1,100] }
const settings = {
  rotate: ['angle'], 'resize-image': ['width','height'], compress: ['target_kb','target_mode'],
  'compress-image': ['quality','target_kb','target_mode'], 'watermark-pdf': ['text','opacity'],
  'ocr-pdf': ['language'], 'html-to-pdf': ['page_size'],
}

function validOptions(steps, options) {
  const fields = new Set(steps.flatMap(step => settings[step] || []))
  return Object.entries(options).every(([field, value]) => {
    if (!fields.has(field) || typeof value !== 'string' || !allowed[field].test(value)) return false
    const range = ranges[field]
    return !range || (Number(value) >= range[0] && Number(value) <= range[1])
  })
}

async function init(db) {
  await db.dbRun(`CREATE TABLE IF NOT EXISTS api_workflows (
    id TEXT PRIMARY KEY, user_id INTEGER NOT NULL, name TEXT NOT NULL, steps TEXT NOT NULL,
    options TEXT NOT NULL, revision INTEGER NOT NULL DEFAULT 1, updated_at INTEGER NOT NULL)`)
  await db.dbRun('CREATE INDEX IF NOT EXISTS workflow_owner ON api_workflows(user_id,updated_at)')
}

function decode(row) {
  const steps = JSON.parse(row.steps)
  return { ...row, steps, options: JSON.parse(row.options), cost: steps.reduce((sum, op) => sum + rates['/' + op], 0) }
}

async function get(db, user, id) {
  const row = await db.dbGet('SELECT id,name,steps,options,revision,updated_at FROM api_workflows WHERE user_id=? AND id=?', [user, id])
  return row && decode(row)
}

function register(router, db, auth, route) {
  router.get('/workflows', auth, route(async (req, res) => {
    const rows = await db.dbAll('SELECT id,name,steps,options,revision,updated_at FROM api_workflows WHERE user_id=? ORDER BY updated_at DESC', [req.user.id])
    res.json({ workflows: rows.map(decode) })
  }))
  const save = route(async (req, res) => {
    const { name, steps, options = {}, revision } = req.body || {}
    if (typeof name !== 'string' || !name.trim() || name.length > 80 || !valid(steps) ||
        !options || typeof options !== 'object' || Array.isArray(options) ||
        !validOptions(steps, options)) {
      return res.status(400).json({ error: 'Check the name, compatible steps and settings. Passwords cannot be saved.' })
    }
    const user = req.user.id
    const id = req.params.id || randomUUID()
    const values = [name.trim(), JSON.stringify(steps), JSON.stringify(options), Date.now(), id, user]
    const result = req.params.id
      ? await db.dbRun('UPDATE api_workflows SET name=?,steps=?,options=?,updated_at=?,revision=revision+1 WHERE id=? AND user_id=? AND revision=?',
        [...values, Number.isSafeInteger(revision) ? revision : -1])
      : await db.dbRun('INSERT INTO api_workflows(name,steps,options,updated_at,id,user_id) SELECT ?,?,?,?,?,? WHERE (SELECT COUNT(*) FROM api_workflows WHERE user_id=?)<50', [...values, user])
    if (!result.changes) return res.status(409).json({ error: req.params.id ? 'Workflow changed or unavailable. Reload before editing.' : 'Maximum 50 saved workflows.' })
    res.json(await get(db, user, id))
  })
  router.post('/workflows', auth, save)
  router.put('/workflows/:id', auth, save)
  router.delete('/workflows/:id', auth, route(async (req, res) => {
    const result = await db.dbRun('DELETE FROM api_workflows WHERE user_id=? AND id=? AND revision=?',
      [req.user.id, req.params.id, Number(req.query.revision)])
    res.sendStatus(result.changes ? 204 : 409)
  }))
}

module.exports = { init, get, register }
