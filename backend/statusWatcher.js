// Run independently of the API host so a complete loss of the host can trigger an alert.
async function readStatus(url, request = fetch) {
  try {
    const res = await request(url, { signal: AbortSignal.timeout(10000), redirect: 'error', cache: 'no-store' })
    if (!res.ok) return 'outage'
    const { status, checkedAt } = await res.json()
    const age = Date.now() - checkedAt
    if (!Number.isFinite(checkedAt) || age > 120000 || age < -60000) return 'outage'
    return ['operational', 'degraded'].includes(status) ? status : 'outage'
  } catch { return 'outage' }
}

function transitions(send) {
  let notified = 'operational', pending, count = 0
  return async status => {
    count = status === pending ? count + 1 : 1
    pending = status
    if (status === notified || count < 2) return
    await send(status, notified)
    notified = status
  }
}

function main() {
  require('dotenv').config()
  const env = process.env
  const url = new URL('/api/status/ready', env.API_STATUS_ORIGIN)
  if (!['http:', 'https:'].includes(url.protocol) || !env.API_STATUS_ALERT_EMAIL || !env.SMTP_USER || !env.SMTP_PASS) {
    throw new Error('Configure API_STATUS_ORIGIN, API_STATUS_ALERT_EMAIL and SMTP credentials')
  }
  const port = Number(env.SMTP_PORT || 587)
  const smtp = require('nodemailer').createTransport({
    host: env.SMTP_HOST || 'smtp.gmail.com', port, secure: port === 465,
    auth: { user: env.SMTP_USER, pass: env.SMTP_PASS },
    connectionTimeout: 10000, greetingTimeout: 10000, socketTimeout: 20000,
  })
  const notify = transitions((status, previous) => smtp.sendMail({
    from: env.SMTP_USER, to: env.API_STATUS_ALERT_EMAIL,
    subject: '[Developer API] ' + url.hostname + ' ' + (status === 'operational' ? 'recovered' : status),
    text: [previous + ' → ' + status, new Date().toISOString(), url.origin + '/status/',
      'An outage can also mean the monitor could not reach the API or its data was stale.'].join('\n'),
  }))
  async function tick() {
    const status = await readStatus(url)
    console.log(new Date().toISOString(), status)
    try { await notify(status) } catch (err) { console.error('Alert delivery failed', err.code) }
    setTimeout(tick, 60000)
  }
  tick()
}

if (require.main === module) main()
module.exports = { readStatus, transitions }
