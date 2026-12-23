// Rewarded ad on the daily-limit popup: "watch a short ad, get 1 more conversion".
//
//   POST /api/rewarded/start   → { token }   (popup asks for one before showing the ad)
//   POST /api/rewarded/grant   { token } → { ok, left }   (after GPT fires rewardedSlotGranted)
//
// Google's web rewarded ads have no server-side verification, so the grant trusts the browser.
// Abuse is bounded instead: the token is signed by us, can be used once, must be at least
// MIN_WATCH_MS old (an ad takes longer than that), and each visitor gets at most MAX_BONUS
// extra conversions per UTC day. Worst case a scripted visitor gets 5 + MAX_BONUS a day.
const crypto = require('crypto')
const { dbRun, dbGet } = require('./database')
const { dailyIdents, nextUtcMidnight, DAILY_CONV_BUCKET } = require('./middleware/sqliteRateStore')

const SECRET = process.env.JWT_SECRET || 'change-this-secret-in-production'
const MAX_BONUS = 3
const MIN_WATCH_MS = 8 * 1000
const MAX_TOKEN_AGE_MS = 15 * 60 * 1000
const BONUS_BUCKET = 'conv-bonus'
const USED_TOKEN_BUCKET = 'conv-bonus-tok'

const sign = (data) => crypto.createHmac('sha256', SECRET).update(data).digest('base64url')

// The bonus cap is counted on the account and the browser id, not on a guest's IP
// (carrier NAT puts many people behind one address). Only an IP-only guest is capped by IP.
function capIdents(idents) {
  const nonIp = idents.filter((i) => !i.startsWith('ip:'))
  return nonIp.length ? nonIp : idents
}

async function bonusUsed(idents) {
  let used = 0
  for (const id of idents) {
    const row = await dbGet(
      'SELECT count FROM rate_limits WHERE bucket = ? AND ident = ? AND expires_at > ?',
      [BONUS_BUCKET, id, Date.now()]
    )
    if (row && row.count > used) used = row.count
  }
  return used
}

function registerRewardedRoutes(app) {
  app.post('/api/rewarded/start', async (req, res) => {
    try {
      const { dlimit, idents } = await dailyIdents(req)
      if (dlimit === 0) return res.status(400).json({ error: 'NOT_LIMITED' })
      const left = MAX_BONUS - (await bonusUsed(capIdents(idents)))
      if (left <= 0) return res.json({ token: null, left: 0 })
      const payload = `${Date.now()}.${crypto.randomBytes(9).toString('base64url')}`
      res.json({ token: `${payload}.${sign(`${payload}|${idents.join(',')}`)}`, left })
    } catch (err) {
      console.error('[rewarded/start]', err.message)
      res.status(500).json({ error: 'FAILED' })
    }
  })

  app.post('/api/rewarded/grant', async (req, res) => {
    try {
      const { dlimit, idents } = await dailyIdents(req)
      if (dlimit === 0) return res.status(400).json({ error: 'NOT_LIMITED' })

      const token = String(req.body?.token || '')
      const parts = token.split('.')
      if (parts.length !== 3) return res.status(400).json({ error: 'BAD_TOKEN' })
      const payload = `${parts[0]}.${parts[1]}`
      const expected = sign(`${payload}|${idents.join(',')}`)
      const a = Buffer.from(parts[2]), b = Buffer.from(expected)
      if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return res.status(400).json({ error: 'BAD_TOKEN' })
      const age = Date.now() - Number(parts[0])
      if (!(age >= MIN_WATCH_MS && age <= MAX_TOKEN_AGE_MS)) return res.status(400).json({ error: 'BAD_TOKEN' })

      const expires = nextUtcMidnight()
      // One grant per token: the INSERT fails on the (bucket, ident) primary key if it was used.
      const tokenId = crypto.createHash('sha256').update(token).digest('hex').slice(0, 32)
      try {
        await dbRun('INSERT INTO rate_limits (bucket, ident, count, expires_at) VALUES (?, ?, 1, ?)',
          [USED_TOKEN_BUCKET, tokenId, Date.now() + MAX_TOKEN_AGE_MS])
      } catch {
        return res.status(400).json({ error: 'TOKEN_USED' })
      }

      const caps = capIdents(idents)
      if ((await bonusUsed(caps)) >= MAX_BONUS) return res.json({ ok: false, left: 0 })
      const now = Date.now()
      for (const id of caps) {
        await dbRun(
          `INSERT INTO rate_limits (bucket, ident, count, expires_at) VALUES (?, ?, 1, ?)
           ON CONFLICT(bucket, ident) DO UPDATE SET
             count      = CASE WHEN rate_limits.expires_at <= ? THEN 1 ELSE rate_limits.count + 1 END,
             expires_at = CASE WHEN rate_limits.expires_at <= ? THEN ? ELSE rate_limits.expires_at END`,
          [BONUS_BUCKET, id, expires, now, now, expires]
        )
      }
      // Free one slot on every daily counter. Requests made after the limit also count up
      // (count can be 7 with a limit of 5), so drop it to limit-1 rather than subtracting 1.
      for (const id of idents) {
        await dbRun(
          `UPDATE rate_limits SET count = MAX(MIN(count, ?) - 1, 0)
           WHERE bucket = ? AND ident = ? AND expires_at > ?`,
          [dlimit, DAILY_CONV_BUCKET, id, now]
        )
      }
      res.json({ ok: true, left: MAX_BONUS - (await bonusUsed(caps)) })
    } catch (err) {
      console.error('[rewarded/grant]', err.message)
      res.status(500).json({ error: 'FAILED' })
    }
  })
}

module.exports = { registerRewardedRoutes, MAX_BONUS }
