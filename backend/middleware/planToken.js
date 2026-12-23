const jwt = require('jsonwebtoken')

// A full refund can end access before the JWT expires. Check paid claims
// against the account without invalidating the user's login session.
async function verifyPlanToken(token, secret) {
  const user = jwt.verify(token, secret)
  if (!user.plan || user.plan === 'free') return user
  // A same-plan renewal can also extend the paid period beyond this token's
  // original planExpiresAt. The current database expiry wins in both directions.
  const { dbGet } = require('../database')
  const account = await dbGet('SELECT plan,plan_expires_at FROM users WHERE id=?', [user.id])
  const active = account && (!account.plan_expires_at || Date.parse(account.plan_expires_at) > Date.now())
  return { ...user, plan: active ? account.plan : 'free', planExpiresAt: account?.plan_expires_at || null }
}

module.exports = { verifyPlanToken }
