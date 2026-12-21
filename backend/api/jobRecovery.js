// Only the local queue can prove that its previous process is no longer running.
// Keep references to existing scanned uploads, never a second copy or credentials.
const fs = require('node:fs/promises')
const path = require('node:path')
const host = require('node:os').hostname()
const db = require('../database')
const routes = new Map()
const dirs = [path.resolve(__dirname, '../uploads/api'), path.resolve(__dirname, '../temp')]
const fields = new Set(['angle', 'pages', 'width', 'height', 'page', 'size', 'quality', 'start', 'position',
  'target_mode', 'target_kb', 'output_format', 'language', 'page_size', 'opacity'])

async function init() {
  await db.dbRun(`CREATE TABLE IF NOT EXISTS api_job_recovery (
    id TEXT PRIMARY KEY, host TEXT NOT NULL, pid INTEGER NOT NULL, payload TEXT, retries INTEGER DEFAULT 0)`)
  await db.dbRun(`CREATE TRIGGER IF NOT EXISTS clear_job_recovery AFTER UPDATE OF finished_at ON api_jobs
    WHEN NEW.finished_at IS NOT NULL BEGIN DELETE FROM api_job_recovery WHERE id=NEW.id; END`)
}

function snapshot(req) {
  if (req.headers['x-pdf-password'] || req.body.password || req.body.text != null ||
      req.route.path === '/protect' || req.body.workflowSteps?.includes?.('protect')) return null
  const body = {}
  for (const field of fields) {
    const value = req.body[field] ?? (['target_kb', 'quality'].includes(field) ? req.query[field] : undefined)
    if (value == null) continue
    if (typeof value !== 'string' || value.length > 4096 || !/^[\w+, .-]*$/.test(value)) return null
    body[field] = value
  }
  if (req.route.path === '/workflows') body.workflowSteps = req.workflow.steps
  const files = (req.file ? [req.file] : req.files || []).map(file => ({
    dir: dirs.indexOf(path.dirname(file.path)), name: path.basename(file.path), size: file.size, type: file.mimetype,
  }))
  if (!files.length || !files.every(validFile)) return null
  return { files, multi: !req.file, body }
}

function validFile(file) {
  return [0, 1].includes(file.dir) && /^(?:\d{13}-[a-f0-9]{12}|[a-f0-9-]{36})(?:\.[a-z0-9]{1,8})?$/i.test(file.name)
}

async function remember(items) {
  if (process.env.CONVERSION_ENGINE === 'bullmq') return
  const rows = items.map(({ id, request }) => ({ id, payload: snapshot(request) }))
  await db.dbRun(`INSERT INTO api_job_recovery(id,host,pid,payload)
    SELECT json_extract(value,'$.id'),?,?,json_extract(value,'$.payload') FROM json_each(?)`,
  [host, process.pid, JSON.stringify(rows)])
}

function dead(pid) {
  if (!Number.isSafeInteger(pid) || pid <= 0) return false
  try { process.kill(pid, 0); return false } catch (error) { return error.code === 'ESRCH' }
}

async function restore(row) {
  if (!row.payload || row.retries || !routes.has(row.endpoint) || Date.now() - row.created_at >= 1200000) return
  const data = JSON.parse(row.payload)
  const key = await db.dbGet(`SELECT k.allowed_operations,u.plan FROM api_keys k JOIN users u ON u.id=k.user_id
    WHERE k.id=? AND k.user_id=? AND k.blocked=0 AND k.revoked=0 AND u.is_banned=0 AND
    NOT EXISTS(SELECT 1 FROM org_key_context t WHERE t.key_id=k.id AND NOT EXISTS(
      SELECT 1 FROM org_members m JOIN users member ON member.id=m.user
      WHERE m.org=t.org AND m.user=t.member AND member.is_banned=0 AND m.role IN ('owner','admin','developer'))) AND
    (?='sandbox' OR EXISTS(SELECT 1 FROM api_holds WHERE id=? AND key_id=k.id AND user_id=k.user_id))`,
  [row.key_id, row.user_id, row.period, row.id])
  if (!key) return
  const steps = row.endpoint === '/workflows' ? data.body.workflowSteps : [row.endpoint.slice(1)]
  if (row.endpoint === '/workflows' && !require('./workflows').valid(steps)) return
  const allowed = JSON.parse(key.allowed_operations)
  if (allowed && !steps.every(step => allowed.includes(step))) return
  const files = []
  for (const file of data.files) {
    if (!validFile(file)) return
    const input = path.join(dirs[file.dir], file.name)
    const stat = await fs.lstat(input)
    if (!stat.isFile() || stat.size !== file.size) return
    files.push({ path: input, filename: file.name, originalname: file.name, size: file.size, mimetype: file.type })
  }
  return { body: data.body, route: { path: row.endpoint }, headers: {}, query: {}, apiKeyId: row.key_id,
    user: { id: row.user_id, plan: row.period === 'sandbox' ? 'free' : key.plan },
    ...(data.multi ? { files } : { file: files[0] }) }
}

async function recover(jobs) {
  if (process.env.CONVERSION_ENGINE === 'bullmq') return
  const rows = await db.dbAll(`SELECT j.*,r.pid,r.payload,r.retries FROM api_job_recovery r
    JOIN api_jobs j ON j.id=r.id WHERE r.host=? AND r.pid!=? AND j.finished_at IS NULL ORDER BY j.created_at`,
  [host, process.pid])
  for (const row of rows) {
    if (!dead(row.pid)) continue
    const claim = await db.dbRun('UPDATE api_job_recovery SET pid=?,retries=retries+1 WHERE id=? AND pid=? AND host=?',
      [process.pid, row.id, row.pid, host])
    if (!claim.changes) continue
    try {
      const request = await restore(row)
      if (!request) throw Error('Unavailable input')
      await fs.rm(jobs.output(row.id), { force: true })
      await jobs.run(row.id, request, routes.get(row.endpoint))
    } catch {
      await jobs.settle(row.id, 503, 'INTERRUPTED')
    }
  }
}

module.exports = { init, routes, remember, recover }
