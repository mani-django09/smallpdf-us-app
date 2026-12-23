// One transaction per verified billing event. Use a separate connection so an
// unrelated Express request can never join or roll back this transaction.
const sqlite3 = require('sqlite3')
const { promisify } = require('node:util')
const { db } = require('../database')
const { ensureTable } = require('../admin/paymentLog')

async function transaction(work) {
  await ensureTable()
  const conn = await new Promise((resolve, reject) => {
    const c = new sqlite3.Database(db.filename, sqlite3.OPEN_READWRITE, e => e ? reject(e) : resolve(c))
  })
  conn.configure('busyTimeout', 5000)
  const run = promisify(conn.run.bind(conn))
  const get = promisify(conn.get.bind(conn))
  try {
    await run('BEGIN IMMEDIATE')
    await run(`CREATE TABLE IF NOT EXISTS dodo_periods (
      payment_id TEXT PRIMARY KEY, subscription_id TEXT NOT NULL, user_id INTEGER NOT NULL,
      plan TEXT NOT NULL, period_end TEXT NOT NULL, refunded INTEGER NOT NULL DEFAULT 0,
      UNIQUE(subscription_id, period_end))`)
    await run('CREATE TABLE IF NOT EXISTS dodo_reversals (payment_id TEXT PRIMARY KEY)')
    const result = await work(run, get)
    await run('COMMIT')
    return result
  } catch (err) {
    await run('ROLLBACK').catch(() => {})
    throw err
  } finally {
    await promisify(conn.close.bind(conn))()
  }
}

const lookup = "SELECT * FROM subscriptions WHERE gateway='dodo' AND gateway_subscription_id=?"
async function savePeriod({ subId, userId, plan, interval, end, payment, cancelling }) {
  return transaction(async (run, get) => {
    if (await get('SELECT 1 FROM dodo_reversals WHERE payment_id=?', [payment.payment_id])) return
    const prior = await get(lookup, [subId])
    if (prior && prior.user_id !== userId) throw Error('Dodo owner mismatch')
    if (Date.parse(end) <= Date.now() || Date.parse(prior?.current_period_end) > Date.parse(end)) return
    const paid = await get('SELECT * FROM dodo_periods WHERE payment_id=? OR (subscription_id=? AND period_end=?)',
      [payment.payment_id, subId, end])
    if (paid) {
      if (paid.refunded < payment.total_amount && prior?.status === 'active' && prior.current_period_end === end)
        await run('UPDATE subscriptions SET cancel_at_period_end=? WHERE id=?', [Number(cancelling), prior.id])
      return { scheduled: paid.refunded < payment.total_amount && cancelling && prior && !prior.cancel_at_period_end }
    }
    const account = await get('SELECT plan, plan_expires_at FROM users WHERE id=?', [userId])
    if (!account) throw Error('Unknown Dodo account')
    const other = await get(`SELECT 1 FROM subscriptions WHERE user_id=? AND
      (gateway!='dodo' OR gateway_subscription_id!=?) AND status IN ('active','cancelled','on_hold','past_due')
      AND julianday(current_period_end)>julianday('now')`, [userId, subId])
    if (other) return
    if (account.plan !== 'free' && !(Date.parse(account.plan_expires_at) <= Date.now()) &&
        (!prior || account.plan !== prior.plan || account.plan_expires_at !== prior.current_period_end)) return
    const renewal = !!prior?.current_period_end && Date.parse(prior.current_period_end) < Date.parse(end)
    if (prior) {
      await run(`UPDATE subscriptions SET status='active',plan=?,current_period_end=?,cancel_at_period_end=?,
        updated_at=CURRENT_TIMESTAMP WHERE id=?`, [plan, end, Number(cancelling), prior.id])
    } else {
      await run(`INSERT INTO subscriptions(user_id,gateway,gateway_subscription_id,plan,status,current_period_end,cancel_at_period_end)
        VALUES(?,'dodo',?,?,'active',?,?)`, [userId, subId, plan, end, Number(cancelling)])
    }
    await run('INSERT INTO dodo_periods(payment_id,subscription_id,user_id,plan,period_end) VALUES(?,?,?,?,?)',
      [payment.payment_id, subId, userId, plan, end])
    await run('UPDATE users SET plan=?,plan_expires_at=? WHERE id=?', [plan, end, userId])
    const event = renewal ? 'renewed' : 'activated'
    await run(`INSERT INTO payment_events(user_id,gateway,event,plan,interval,amount,currency,ref)
      SELECT ?, 'dodo', ?, ?, ?, ?, ?, ? WHERE NOT EXISTS
      (SELECT 1 FROM payment_events WHERE gateway='dodo' AND ref=? AND event IN ('activated','renewed'))`,
      [userId, event, plan, interval, payment.total_amount, payment.currency, payment.payment_id, payment.payment_id])
    return { event, scheduled: cancelling && !prior?.cancel_at_period_end }
  })
}

// A refund only affects the period bought by that payment. Keep access on
// partial refunds and remember full reversals even if activation arrives late.
async function refundPeriod(subId, payment, refunded) {
  return transaction(async (run, get) => {
    if (refunded === payment.total_amount) {
      await run('INSERT OR IGNORE INTO dodo_reversals(payment_id) VALUES(?)', [payment.payment_id])
    }
    const receipt = await get('SELECT * FROM dodo_periods WHERE payment_id=? AND subscription_id=?',
      [payment.payment_id, subId])
    if (!receipt || refunded <= receipt.refunded) return
    await run('UPDATE dodo_periods SET refunded=? WHERE payment_id=?', [refunded, payment.payment_id])
    await run(`INSERT INTO payment_events(user_id,gateway,event,plan,amount,currency,ref)
      VALUES(?,'dodo','refunded',?,?,?,?)`,
      [receipt.user_id, receipt.plan, receipt.refunded - refunded, payment.currency, payment.payment_id])
    if (refunded < payment.total_amount) return
    const prior = await get(lookup, [subId])
    if (prior?.current_period_end !== receipt.period_end || prior.user_id !== receipt.user_id) return
    await run(`UPDATE subscriptions SET status='refunded',current_period_end=NULL,updated_at=CURRENT_TIMESTAMP
      WHERE id=?`, [prior.id])
    await run(`UPDATE users SET plan='free',plan_expires_at=NULL WHERE id=? AND plan=? AND plan_expires_at=?
      AND NOT EXISTS (SELECT 1 FROM subscriptions WHERE user_id=? AND id!=? AND status IN ('active','cancelled')
      AND julianday(current_period_end)>julianday('now'))`,
      [receipt.user_id, receipt.plan, receipt.period_end, receipt.user_id, prior.id])
  })
}

async function recordFailure(userId, plan, ref) {
  await transaction(run => run(`INSERT INTO payment_events(user_id,gateway,event,plan,ref)
    SELECT ?, 'dodo', 'failed', ?, ? WHERE NOT EXISTS
    (SELECT 1 FROM payment_events WHERE gateway='dodo' AND event='failed' AND ref=?)`,
    [userId, plan, ref, ref]))
}

module.exports = { savePeriod, refundPeriod, recordFailure }
