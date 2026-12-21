const crypto = require('node:crypto')
const { db, dbRun, dbGet } = require('../database')

// One price per successful output. No plan call is consumed for prepaid jobs.
const rates = require('./creditRates')

async function initBilling() {
  // A single SQLite exec keeps migration of the old job trigger atomic, including
  // when the web process and worker start together against the same DB.
  const columns = await new Promise((resolve, reject) => db.all('PRAGMA table_info(api_offers)', (err, rows) => err ? reject(err) : resolve(rows)))
  if (columns.length && !columns.some(c => c.name === 'currency')) {
    try { await dbRun("ALTER TABLE api_offers ADD COLUMN currency TEXT NOT NULL DEFAULT 'INR'") }
    catch (err) { if (!/duplicate column name/i.test(err.message)) throw err }
  }
  const sql = `
    BEGIN IMMEDIATE;
    CREATE TABLE IF NOT EXISTS api_checkout_environment (id INTEGER PRIMARY KEY CHECK(id=1), mode TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS api_dodo_pack_sessions (
      intent TEXT PRIMARY KEY, session TEXT UNIQUE NOT NULL, product TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS api_credit_packs (
      id TEXT PRIMARY KEY, credits INTEGER NOT NULL, amount INTEGER NOT NULL CHECK(amount>=100)
    );
    INSERT OR IGNORE INTO api_credit_packs(id,credits,amount)
      VALUES('small',500,9900),('medium',2500,39900),('large',7500,99900);
    CREATE TABLE IF NOT EXISTS api_credit_keys (key_id INTEGER PRIMARY KEY);
    CREATE TABLE IF NOT EXISTS api_wallets (user_id INTEGER PRIMARY KEY, balance INTEGER NOT NULL DEFAULT 0);
    CREATE TABLE IF NOT EXISTS api_credit_orders (
      id TEXT PRIMARY KEY, user_id INTEGER NOT NULL, pack TEXT NOT NULL, amount INTEGER NOT NULL, currency TEXT NOT NULL,
      credits INTEGER NOT NULL, created_at INTEGER NOT NULL, payment_id TEXT UNIQUE, paid_at INTEGER,
      refunded INTEGER NOT NULL DEFAULT 0, reversed INTEGER NOT NULL DEFAULT 0
    );
    CREATE INDEX IF NOT EXISTS credit_orders_owner ON api_credit_orders(user_id,created_at);
    CREATE INDEX IF NOT EXISTS credit_orders_paid ON api_credit_orders(paid_at);
    CREATE TABLE IF NOT EXISTS api_credit_ledger (
      id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL, delta INTEGER NOT NULL, kind TEXT NOT NULL,
      ref TEXT NOT NULL UNIQUE, key_id INTEGER, endpoint TEXT, tag TEXT, created_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS credit_history ON api_credit_ledger(user_id,id);
    CREATE INDEX IF NOT EXISTS credit_tag ON api_credit_ledger(key_id,tag) WHERE tag IS NOT NULL;
    CREATE TRIGGER IF NOT EXISTS credit_balance AFTER INSERT ON api_credit_ledger BEGIN
      INSERT INTO api_wallets(user_id,balance) VALUES(NEW.user_id,NEW.delta)
      ON CONFLICT(user_id) DO UPDATE SET balance=balance+NEW.delta;
    END;
    CREATE TRIGGER IF NOT EXISTS credit_capture AFTER UPDATE OF payment_id ON api_credit_orders
    WHEN OLD.payment_id IS NULL AND NEW.payment_id IS NOT NULL BEGIN
      INSERT INTO api_credit_ledger(user_id,delta,kind,ref,created_at)
      VALUES(NEW.user_id,NEW.credits,'purchase',NEW.id,NEW.paid_at);
    END;
    CREATE TRIGGER IF NOT EXISTS credit_refund AFTER UPDATE OF reversed ON api_credit_orders
    WHEN NEW.reversed>OLD.reversed BEGIN
      INSERT INTO api_credit_ledger(user_id,delta,kind,ref,created_at)
      VALUES(NEW.user_id,OLD.reversed-NEW.reversed,'refund',NEW.id||':'||NEW.refunded,CAST(strftime('%s','now') AS INTEGER)*1000);
    END;
    CREATE TABLE IF NOT EXISTS api_holds (
      id TEXT PRIMARY KEY, user_id INTEGER NOT NULL, key_id INTEGER NOT NULL, endpoint TEXT NOT NULL,
      period TEXT NOT NULL, cost INTEGER NOT NULL, created_at INTEGER NOT NULL, tag TEXT, settled_at INTEGER
    );
    CREATE INDEX IF NOT EXISTS holds_account ON api_holds(user_id,period);
    CREATE INDEX IF NOT EXISTS holds_tag ON api_holds(key_id,tag);
    CREATE TABLE IF NOT EXISTS api_admin_events (
      id INTEGER PRIMARY KEY, request_id TEXT UNIQUE NOT NULL, actor TEXT NOT NULL,
      action TEXT NOT NULL CHECK(action IN ('credits','block','limit','price')),
      user_id INTEGER, key_id INTEGER, pack TEXT, previous INTEGER NOT NULL, updated INTEGER NOT NULL,
      reason TEXT NOT NULL, created_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS api_admin_owner ON api_admin_events(user_id,id);
    CREATE TRIGGER IF NOT EXISTS apply_api_admin_event AFTER INSERT ON api_admin_events BEGIN
      INSERT INTO api_credit_ledger(user_id,delta,kind,ref,created_at)
        SELECT NEW.user_id,NEW.updated-NEW.previous,'adjustment','admin-'||NEW.request_id,NEW.created_at
        WHERE NEW.action='credits';
      UPDATE api_keys SET blocked=NEW.updated WHERE NEW.action='block' AND id=NEW.key_id;
      UPDATE api_keys SET quota_override=NULLIF(NEW.updated,0) WHERE NEW.action='limit' AND id=NEW.key_id;
      UPDATE api_credit_packs SET amount=NEW.updated WHERE NEW.action='price' AND id=NEW.pack;
    END;
    CREATE TRIGGER IF NOT EXISTS settle_api_hold AFTER UPDATE OF settled_at ON api_holds
    WHEN NEW.settled_at IS NOT NULL AND OLD.settled_at IS NULL BEGIN
      INSERT INTO api_usage(user_id,period,count) SELECT NEW.user_id,NEW.period,1 WHERE NEW.cost=0
        ON CONFLICT(user_id,period) DO UPDATE SET count=count+1;
      INSERT INTO api_credit_ledger(user_id,key_id,endpoint,delta,kind,ref,tag,created_at)
        SELECT NEW.user_id,NEW.key_id,NEW.endpoint,-NEW.cost,'conversion',NEW.id,NEW.tag,NEW.settled_at WHERE NEW.cost>0;
      DELETE FROM api_holds WHERE id=NEW.id;
    END;
    DROP TRIGGER IF EXISTS api_job_settled;
    CREATE TRIGGER IF NOT EXISTS api_job_settled AFTER UPDATE OF status ON api_jobs
    WHEN OLD.finished_at IS NULL AND NEW.status IN ('completed','failed') BEGIN
      INSERT INTO api_usage(user_id,period,count) SELECT NEW.user_id,NEW.period,1
        WHERE NEW.status='completed' AND NEW.period!='sandbox' AND NOT EXISTS(SELECT 1 FROM api_holds WHERE id=NEW.id)
        ON CONFLICT(user_id,period) DO UPDATE SET count=count+1;
      UPDATE api_holds SET settled_at=NEW.finished_at WHERE id=NEW.id AND NEW.status='completed';
      DELETE FROM api_holds WHERE id=NEW.id AND NEW.status='failed';
      INSERT INTO api_requests(user_id,key_id,endpoint,status,duration_ms,finished_at,request_id,error_code)
        VALUES(NEW.user_id,NEW.key_id,NEW.endpoint,NEW.http_status,NEW.finished_at-NEW.created_at,NEW.finished_at,
          COALESCE((SELECT batch_id FROM api_batch_items WHERE job_id=NEW.id),NEW.id),NEW.error_code);
    END;
    ${require('./subscriptionSchema')}
    ${require('./teamSchema')}
    COMMIT;`
  await new Promise((resolve, reject) => db.exec(sql, err => err ? reject(err) : resolve()))
}

async function wallet(user) {
  const { balance, held, reserve } = await dbGet(`SELECT
    COALESCE((SELECT balance FROM api_wallets WHERE user_id=?),0) AS balance,
    COALESCE((SELECT SUM(cost) FROM api_holds WHERE user_id=?),0) AS held,
    COALESCE((SELECT reserve FROM api_billing_prefs WHERE user_id=?),0) AS reserve`, [user, user, user])
  return { balance, held, reserve, available: balance - held - reserve }
}

const planUsed = `COALESCE((SELECT count FROM api_usage WHERE user_id=? AND period=?),0)
  + (SELECT count(*) FROM api_holds WHERE user_id=? AND period=? AND cost=0)
  + (SELECT count(*) FROM api_jobs j WHERE user_id=? AND period=? AND finished_at IS NULL
     AND NOT EXISTS(SELECT 1 FROM api_holds h WHERE h.id=j.id))`

async function authorize(req, res, quota, period) {
  const user = req.user.id
  const key = req.apiKeyId
  const batch = req.route.path.startsWith('/batches/')
  const endpoint = batch ? '/' + req.params.operation : req.route.path
  const paid = !!await dbGet('SELECT 1 FROM api_credit_keys WHERE key_id=?', [key])
  const cost = paid ? (req.workflow?.cost ?? rates[endpoint]) : 0
  if (res.locals.playground && req.query.expected_cost !== undefined && req.query.expected_cost !== String(cost)) {
    res.status(409).json({ error: 'Billing changed. Refresh the balance and check the rate.', code: 'BILLING_CHANGED' })
    return false
  }
  if (paid && !cost) {
    res.status(400).json({ error: 'Unsupported operation', code: 'BAD_INPUT' })
    return false
  }
  const token = req.headers['idempotency-key']
  if (paid && token && token.length > 128) {
    res.status(400).json({ error: 'Idempotency-Key must be at most 128 characters', code: 'BAD_INPUT' })
    return false
  }
  const tag = paid && token ? crypto.createHash('sha256').update(token).digest('hex') : null
  const { used } = await dbGet('SELECT ' + planUsed + ' AS used', [user, period, user, period, user, period])
  res.set('X-RateLimit-Limit', String(quota))
  res.set('X-RateLimit-Remaining', String(Math.max(0, quota - used)))
  res.set('X-RateLimit-Period', period)
  res.set('X-API-Billing', paid ? 'credits' : 'plan')
  req.apiQuota = { quota, period, endpoint, cost, tag }
  if (paid) {
    const { available } = await wallet(user)
    res.set('X-Credit-Cost', String(cost))
    res.set('X-Credits-Available', String(available))
  } else if (used >= quota) {
    res.status(429).json({ error: 'Monthly calls used or reserved', code: 'QUOTA_EXCEEDED', quota, used, period })
    return false
  }
  if (batch || req.query.async === 'true') return true
  const id = crypto.randomUUID()
  if (!await reserve(req, res, [id])) return false
  let success = false
  req.meterUsage = async () => { success = true }
  function finish() {
    res.off('finish', finish)
    res.off('close', finish)
    const action = success && res.writableFinished && res.statusCode === 200
      ? dbRun('UPDATE api_holds SET settled_at=? WHERE id=?', [Date.now(), id])
      : release([id])
    action.catch(err => console.error('[billing] settlement', err.code))
  }
  res.once('finish', finish)
  res.once('close', finish)
  if (res.destroyed) { finish(); return false }
  return true
}

// SQLite serializes writers. Check funds and insert every hold in one statement.
// Repeated paid requests cannot reserve again while processing or after success.
async function reserve(req, res, ids) {
  const { period, quota, cost, endpoint, tag } = req.apiQuota
  const user = req.user.id
  const key = req.apiKeyId
  const available = cost
    ? 'COALESCE((SELECT balance-COALESCE(reserve,0) FROM api_wallets LEFT JOIN api_billing_prefs USING(user_id) WHERE user_id=?),0) - COALESCE((SELECT sum(cost) FROM api_holds WHERE user_id=?),0) >= ?'
    : planUsed + ' + ? <= ?'
  const funds = cost ? [user, user, cost * ids.length] : [user, period, user, period, user, period, ids.length, quota]
  const result = await dbRun(`INSERT INTO api_holds(id,user_id,key_id,endpoint,period,cost,created_at,tag)
    SELECT value,?,?,?,?,?,?,? FROM json_each(?) WHERE ${available}
    AND EXISTS(SELECT 1 FROM api_keys WHERE id=? AND user_id=? AND blocked=0 AND revoked=0)
    AND NOT EXISTS(SELECT 1 FROM api_holds WHERE key_id=? AND tag=?)
    AND NOT EXISTS(SELECT 1 FROM api_credit_ledger WHERE key_id=? AND tag=?)`,
  [user, key, endpoint, period, cost, Date.now(), tag, JSON.stringify(ids), ...funds, key, user, key, tag, key, tag]).catch(err => {
    if (err.message.includes('PROJECT_LIMIT')) return 'project'
    if (err.message.includes('ORG_LIMIT')) return null
    throw err
  })
  if (result === 'project') {
    res.status(429).json({ code: 'PROJECT_LIMIT', error: 'Project monthly credit budget exhausted' })
    return false
  }
  if (!result) {
    res.status(429).json({ code: 'TEAM_LIMIT', error: 'Member budget exhausted or team access changed' })
    return false
  }
  if (result.changes === ids.length) return true
  if (!await dbGet('SELECT 1 FROM api_keys WHERE id=? AND user_id=? AND blocked=0 AND revoked=0', [key, user])) {
    res.status(403).json({ error: 'Key blocked or revoked', code: 'KEY_UNAVAILABLE' })
    return false
  }
  if (tag && await dbGet('SELECT 1 FROM api_holds WHERE key_id=? AND tag=? UNION ALL SELECT 1 FROM api_credit_ledger WHERE key_id=? AND tag=? LIMIT 1', [key, tag, key, tag])) {
    res.status(409).json({ error: 'Request already pending or charged', code: 'DUPLICATE_REQUEST' })
  } else if (cost) {
    res.status(402).json({ error: 'Insufficient prepaid API credits', code: 'INSUFFICIENT_CREDITS', required: cost * ids.length })
  } else {
    res.status(429).json({ error: 'Insufficient calls for this request', code: 'QUOTA_EXCEEDED' })
  }
  return false
}

function release(ids) {
  return dbRun('DELETE FROM api_holds WHERE id IN (SELECT value FROM json_each(?))', [JSON.stringify(ids)])
}

async function sweep() {
  await dbRun('DELETE FROM api_holds WHERE created_at<? AND NOT EXISTS (SELECT 1 FROM api_jobs WHERE api_jobs.id=api_holds.id)', [Date.now() - 3600000])
}

module.exports = { initBilling, wallet, rates, authorize, reserve, release, sweep }
