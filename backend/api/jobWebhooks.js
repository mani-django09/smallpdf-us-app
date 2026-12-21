const crypto = require('node:crypto')
const dns = require('node:dns').promises
const https = require('node:https')
const net = require('node:net')
const ipaddr = require('ipaddr.js')

function destination(value) {
  if (typeof value !== 'string' || value.length > 1024) throw Error('Invalid callback')
  const url = new URL(value)
  if (url.protocol !== 'https:' || url.username || url.password || url.port || url.search || url.hash ||
      !url.hostname.includes('.') || net.isIP(url.hostname) || url.hostname.endsWith('.')) throw Error('Invalid callback')
  return url
}

// Pin the connection to one checked IPv4 address. Keep TLS hostname validation.
async function publicAddress(url, resolve = dns.resolve4) {
  const addresses = await resolve(url.hostname)
  if (!addresses.length || addresses.some(ip => net.isIPv4(ip) === false ||
    ipaddr.parse(ip).range() !== 'unicast' || ip.startsWith('192.0.0.'))) throw Error('Non-public callback')
  return addresses[0]
}

function selectHook(dbGet, user, id) {
  if (id === undefined) return dbGet('SELECT id,url FROM api_hooks WHERE user_id=?', [user])
  if (typeof id !== 'string' || !/^wh_[a-f0-9-]{36}$/.test(id)) return null
  return dbGet('SELECT id,url FROM api_named_hooks WHERE user_id=? AND id=?', [user, id])
}

function secret(id) {
  return crypto.createHmac('sha256', process.env.WEBHOOK_SIGNING_KEY || process.env.JWT_SECRET)
    .update('smallpdf:webhook:v1:' + id).digest('hex')
}

async function deliver(job, send = post) {
  const event = job.total ? {
    id: job.id, event: 'batch.' + job.status, batch_id: job.id, status: job.status,
    total: job.total, completed: job.completed, failed: job.failed,
    endpoint: job.endpoint, finished_at: job.finished_at, expires_at: job.expires_at,
  } : {
    id: job.id, event: 'conversion.' + job.status, job_id: job.id, status: job.status,
    endpoint: job.endpoint, finished_at: job.finished_at, expires_at: job.expires_at,
    size: job.size, code: job.error_code,
  }
  if (job.period === 'sandbox') {
    event.test = true
    event.event = 'sandbox.' + event.event
  }
  return signedPost(job, event, send)
}

async function testDelivery(hook, send = post, scenario = 'ping') {
  const id = crypto.randomUUID()
  const start = Date.now()
  const event = { id, event: 'webhook.test', test: true, sent_at: start }
  if (scenario !== 'ping') {
    Object.assign(event, { event: 'sandbox.conversion.' + scenario, job_id: id, endpoint: '/compress',
      status: scenario, finished_at: start, expires_at: start, simulated: true,
      size: scenario === 'completed' ? 102400 : null, code: scenario === 'failed' ? 'BAD_INPUT' : null })
  }
  try {
    const status = await signedPost({ id, hook_id: hook.id, url: hook.url }, event, send)
    return { event, delivered: true, status, duration_ms: Date.now() - start }
  } catch (err) {
    return { event, delivered: false, status: err.httpStatus || null, duration_ms: Date.now() - start }
  }
}

async function signedPost(job, event, send) {
  const payload = JSON.stringify(event)
  const timestamp = String(Math.floor(Date.now() / 1000))
  const signature = crypto.createHmac('sha256', secret(job.hook_id)).update(timestamp + '.' + payload).digest('hex')
  return send(destination(job.url), payload, {
    'Content-Type': 'application/json',
    'Content-Length': Buffer.byteLength(payload),
    'X-SmallPDF-Timestamp': timestamp,
    'X-SmallPDF-Signature': 'v1=' + signature,
    'X-SmallPDF-Event-ID': job.id,
  })
}

async function post(url, payload, headers) {
  const ip = await publicAddress(url)
  return new Promise((resolve, reject) => {
    const request = https.request(url, {
      method: 'POST', headers, agent: false, family: 4, signal: AbortSignal.timeout(8000),
      lookup: (_host, _options, done) => done(null, ip, 4),
    }, response => {
      response.destroy()
      if (response.statusCode >= 200 && response.statusCode < 300) resolve(response.statusCode)
      else reject(Object.assign(Error('Webhook rejected'), { httpStatus: response.statusCode }))
    })
    request.once('error', reject)
    request.end(payload)
  })
}

// A lease makes interrupted deliveries retryable across restarts and API processes.
async function dispatch(db, send = deliver, table = 'api_jobs') {
  if (!['api_jobs', 'api_batches'].includes(table)) throw Error('Invalid delivery queue')
  const jobs = await db.dbAll('SELECT id FROM ' + table + ' WHERE next_attempt <= ? ORDER BY next_attempt LIMIT 8', [Date.now()])
  await Promise.all(jobs.map(async ({ id }) => {
    const now = Date.now()
    const lease = now + 120000
    const claim = await db.dbRun('UPDATE ' + table + ' SET next_attempt=? WHERE id=? AND next_attempt<=?', [lease, id, now])
    if (!claim.changes) return
    const job = await db.dbGet('SELECT j.*,h.url FROM ' + table + ' j LEFT JOIN api_hooks h ON h.user_id=j.user_id AND h.id=j.hook_id WHERE j.id=?', [id])
    if (!job) return
    if (job.hook_id?.startsWith('wh_')) {
      job.url = (await selectHook(db.dbGet, job.user_id, job.hook_id))?.url
    }
    let state = 'cancelled', next = null
    if (job.url && job.expires_at > Date.now()) {
      try {
        await send(job)
        state = 'delivered'
      } catch {
        const delay = [15000, 60000, 300000, 900000][job.attempts]
        state = delay ? 'retrying' : 'failed'
        if (delay) next = Date.now() + delay
      }
    }
    await db.dbRun('UPDATE ' + table + ' SET delivery=?, next_attempt=?, attempts=attempts+1 WHERE id=? AND next_attempt=?',
      [state, next, id, lease])
  }))
}

module.exports = { destination, publicAddress, secret, deliver, dispatch, testDelivery, selectHook }
