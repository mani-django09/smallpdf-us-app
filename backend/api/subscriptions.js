const crypto = require('node:crypto')
const { dbGet, dbRun, dbAll } = require('../database')
const { PDFDocument, StandardFonts, rgb } = require('pdf-lib')
const { gateway, checkoutMode, reconcile, route } = require('./billing')

const international = require('./dodoSubscriptions')
const { countryOf } = require('../geo')
const currencyFor = req => countryOf(req.ip) === 'IN' ? 'INR' : 'USD'

const open = "status NOT IN ('cancelled','expired','completed')"
const active = user => dbGet(`SELECT * FROM api_subscriptions WHERE user_id=? AND ${open}`, [user])
const offer = id => dbGet('SELECT * FROM api_offers WHERE id=?', [id])
const conflict = (res, error) => res.status(409).json({ error })
const terms = row => row && ({ id: row.id, tier: row.tier, period: row.period, amount: row.amount, currency: row.currency, credits: row.credits })

async function mode() {
  const env = await checkoutMode()
  return process.env.API_SUBSCRIPTIONS === env ? env : 'off'
}

async function catalog(currency) {
  const checkout = currency === 'USD' ? await international.mode() : await mode()
  const plans = await dbAll('SELECT * FROM api_current_offers WHERE currency=? ORDER BY credits', [currency])
  const { includedCalls, websiteBenefits, PLAN_QUOTAS } = require('./apiAllowance')
  return {
    checkout, currency, includedCalls, websiteBenefits, monthlyCalls: PLAN_QUOTAS,
    rates: require('./creditRates'),
    plans: plans.map(row => ({ ...terms(row), available: !!row.enabled && checkout !== 'off' })),
  }
}

async function account(user, currency) {
  const row = await active(user)
  const preferences = await dbGet('SELECT threshold,notify,reserve,step,last_release,released FROM api_billing_prefs WHERE user_id=?', [user])
  const subscription = row && {
    id: row.id, status: row.status, ending: !!row.ending, periodEnd: row.period_end,
    plan: terms(await offer(row.offer_id)), next: row.pending_offer ? terms(await offer(row.pending_offer)) : null,
  }
  return { ...await catalog(subscription?.plan.currency || currency), subscription: subscription || null, alertsConfigured: !!(process.env.SMTP_USER && process.env.SMTP_PASS),
    preferences: preferences || { threshold: 100, notify: 0, reserve: 0, step: 0 } }
}

async function checkPlan(plan) {
  if (plan.currency === 'USD') return international.checkPlan(plan)
  const remote = await gateway().plans.fetch(plan.provider)
  return remote.id === plan.provider && remote.period === plan.period && remote.interval === 1 &&
    remote.item?.currency === 'INR' && remote.item.amount === plan.amount
}

// Never overwrite historical terms. Existing customers retain their purchase terms.
async function publish(req, res) {
  const { id, amount, credits, provider, enabled, reason } = req.body || {}
  if (!req.adminName || !Number.isSafeInteger(id) || !Number.isSafeInteger(amount) || amount < 100 || amount > 100000000 ||
      !Number.isSafeInteger(credits) || credits < 1 || credits > 10000000 || typeof enabled !== 'boolean' ||
      typeof reason !== 'string' || reason.trim().length < 3 || reason.length > 250 ||
      typeof provider !== 'string') {
    return res.status(400).json({ error: 'Check plan ID, amount, credits and reason.' })
  }
  const prev = await offer(id)
  if (!prev) return res.sendStatus(404)
  const usd = prev.currency === 'USD'
  if ((enabled || provider) && !(usd ? /^pdt_[a-zA-Z0-9]{1,64}$/ : /^plan_[a-zA-Z0-9]{1,64}$/).test(provider)) {
    return res.status(400).json({ error: 'Invalid provider product or plan ID.' })
  }
  if (enabled && ((usd ? await international.mode() : await mode()) === 'off' || !await checkPlan({ ...prev, provider, amount }))) {
    return conflict(res, 'Enable subscription checkout and match the provider plan currency, amount and interval.')
  }
  const inserted = await dbRun(`INSERT INTO api_offers(tier,period,currency,amount,credits,provider,enabled,actor,reason,created_at)
    SELECT tier,period,currency,?,?,?,?,?,?,? FROM api_current_offers WHERE id=?
    AND NOT EXISTS(SELECT 1 FROM api_offers WHERE enabled=1 AND provider=? AND
      (tier<>? OR period<>? OR amount<>? OR credits<>?))`,
  [amount, credits, provider || null, Number(enabled), req.adminName, reason.trim(), Date.now(), id,
    enabled ? provider : null, prev.tier, prev.period, amount, credits])
  if (!inserted.changes) return conflict(res, 'Refresh this plan or use a new provider ID for changed terms.')
  res.json({ success: true })
}

async function manage(req, res) {
  const { action, id, subscriptionId } = req.body || {}
  const user = req.user.id
  const current = await active(user)
  if ((current?.id || null) !== subscriptionId) return conflict(res, 'Subscription changed. Refresh before continuing.')
  const currency = current ? (await offer(current.offer_id)).currency : currencyFor(req)
  const selected = Number.isSafeInteger(id) && await dbGet('SELECT * FROM api_current_offers WHERE id=? AND enabled=1 AND currency=?', [id, currency])
  if (currency === 'USD') return international.manage(req, res, current, selected)
  const client = gateway()
  if (action === 'cancel' && current && !current.ending) {
    const atEnd = current.status === 'active'
    const result = await client.subscriptions.cancel(current.id, atEnd)
    if (result.id !== current.id) throw Error('Cancellation not confirmed')
    await dbRun(`UPDATE api_subscriptions SET ending=1,status=?,pending_offer=NULL WHERE id=? AND ${open}`, [result.status, current.id])
    return res.json({ success: true })
  }
  if (action === 'sync' && current) {
    await sync(current.id)
    return res.json({ success: true })
  }
  if (await mode() === 'off') return conflict(res, 'Subscription checkout disabled')
  if (action === 'resume' && current?.status === 'created' && !current.ending) {
    return res.json({ key: process.env.RAZORPAY_KEY_ID, subscription_id: current.id })
  }
  const plan = selected
  if (!plan || !await checkPlan(plan)) return conflict(res, 'Plan unavailable or changed. Refresh and review pricing.')
  if (action === 'change' && current?.status === 'active' && !current.ending && !current.pending_offer && current.offer_id !== id) {
    const old = await offer(current.offer_id)
    if (old.provider === plan.provider) return conflict(res, 'Already on this plan.')
    const lock = await dbRun("UPDATE api_subscriptions SET pending_offer=? WHERE id=? AND pending_offer IS NULL AND ending=0 AND status='active'", [id, current.id])
    if (!lock.changes) return conflict(res, 'A change is already pending.')
    try {
      const update = { plan_id: plan.provider, schedule_change_at: 'cycle_end' }
      if (old.period !== plan.period) update.remaining_count = plan.period === 'yearly' ? 5 : 60
      await client.subscriptions.update(current.id, update)
    } catch (err) {
      if (err.statusCode === 400) {
        await dbRun('UPDATE api_subscriptions SET pending_offer=NULL WHERE id=? AND pending_offer=?', [current.id, id])
        return conflict(res, 'Change rejected. If your payment method does not support changes, end renewal and subscribe after this cycle.')
      }
      throw err
    }
    return res.json({ success: true })
  }
  if (action !== 'create' || current) return conflict(res, 'Review the current subscription first.')
  await dbRun('INSERT OR IGNORE INTO api_checkout_environment VALUES(1,?)', [await mode()])
  if (await mode() === 'off') return conflict(res, 'Checkout environment mismatch')
  // A checkout cannot be authorized until we persist and return the provider ID.
  const sub = await client.subscriptions.create({
    plan_id: plan.provider, total_count: plan.period === 'yearly' ? 5 : 60, quantity: 1, customer_notify: 0,
    expire_by: Math.floor(Date.now() / 1000) + 86400, notes: { purpose: 'developer_api', offer: String(id) },
  })
  const result = await dbRun(`INSERT OR IGNORE INTO api_subscriptions(id,user_id,offer_id,status,created_at)
    SELECT ?,?,?,?,? WHERE EXISTS(SELECT 1 FROM api_current_offers WHERE id=? AND enabled=1)`,
  [sub.id, user, id, sub.status, Date.now(), id])
  if (!result.changes) {
    await client.subscriptions.cancel(sub.id, false)
    return conflict(res, 'Another checkout or price change occurred. Refresh the page.')
  }
  res.json({ key: process.env.RAZORPAY_KEY_ID, subscription_id: sub.id })
}

async function match(id, provider) {
  return dbGet(`SELECT o.* FROM api_offers o JOIN api_sub_terms t ON t.offer_id=o.id
    WHERE t.subscription_id=? AND o.provider=? ORDER BY o.id DESC LIMIT 1`, [id, provider])
}

async function sync(id) {
  const started = Date.now()
  const remote = await gateway().subscriptions.fetch(id)
  const plan = await match(id, remote.plan_id)
  if (remote.id !== id || !plan) throw Error('Unknown subscription terms')
  await dbRun(`UPDATE api_subscriptions SET status=?,period_end=?,offer_id=?,synced_at=?,
    pending_offer=CASE WHEN pending_offer=? OR ?=0 THEN NULL ELSE pending_offer END
    WHERE id=? AND synced_at<=? AND ${open}`,
  [remote.status, remote.current_end ? remote.current_end * 1000 : null, plan.id, started, plan.id,
    remote.has_scheduled_changes === false ? 0 : 1, id, started])
}

async function verify(req, res) {
  const { razorpay_payment_id: payment, razorpay_subscription_id: id, razorpay_signature: signature } = req.body || {}
  if (typeof id !== 'string' || typeof payment !== 'string' || !/^pay_[a-zA-Z0-9]+$/.test(payment) ||
      typeof signature !== 'string' || !/^[a-f0-9]{64}$/.test(signature)) return res.sendStatus(400)
  const row = await dbGet('SELECT id FROM api_subscriptions WHERE user_id=? AND id=?', [req.user.id, id])
  if (!row) return res.sendStatus(404)
  const expected = crypto.createHmac('sha256', process.env.RAZORPAY_KEY_SECRET).update(payment + '|' + row.id).digest()
  if (!crypto.timingSafeEqual(expected, Buffer.from(signature, 'hex'))) return res.sendStatus(400)
  await sync(row.id)
  res.json({ success: true })
}

// Only a signed subscription.charged event binds a payment to a cycle.
// Checkout authorization, activation and manual status refresh never grant credits.
async function handleEvent(event) {
  const sub = event.payload?.subscription?.entity
  if (!sub?.id) return false
  const row = await dbGet('SELECT * FROM api_subscriptions WHERE id=?', [sub.id])
  if (!row) return sub.notes?.purpose === 'developer_api'
  if (event.event === 'subscription.charged') {
    const payment = event.payload.payment?.entity
    const plan = await match(sub.id, sub.plan_id)
    if (!plan || !Number.isSafeInteger(sub.paid_count) || sub.paid_count < 1 ||
        !payment?.id || !payment.order_id || payment.amount !== plan.amount || payment.currency !== 'INR') throw Error('Unexpected cycle')
    await dbRun('INSERT OR IGNORE INTO api_sub_charges VALUES(?,?,?,?,?)',
      [payment.id, sub.id, plan.id, payment.order_id, sub.paid_count])
    const charge = await dbGet('SELECT * FROM api_sub_charges WHERE subscription_id=? AND cycle=?', [sub.id, sub.paid_count])
    if (charge?.payment_id !== payment.id || charge.order_id !== payment.order_id || charge.offer_id !== plan.id) throw Error('Cycle conflict')
    await dbRun(`INSERT OR IGNORE INTO api_credit_orders(id,user_id,pack,amount,currency,credits,created_at)
      VALUES(?,?,?,?,'INR',?,?)`, [payment.order_id, row.user_id, plan.tier + '-' + plan.period, plan.amount, plan.credits, Date.now()])
    const order = await dbGet('SELECT * FROM api_credit_orders WHERE id=? AND user_id=? AND amount=? AND credits=?',
      [payment.order_id, row.user_id, plan.amount, plan.credits])
    if (!order || !await reconcile(order, payment.id)) throw Error('Unconfirmed subscription payment')
  }
  await sync(sub.id)
  return true
}

async function preferences(req, res) {
  const { threshold, reserve, step, notify, expectedReserve } = req.body || {}
  if (typeof notify !== 'boolean' || ![threshold,reserve,step,expectedReserve].every(v => Number.isSafeInteger(v) && v >= 0 && v <= 10000000) ||
      (reserve && !step)) return res.status(400).json({ error: 'Check threshold, reserve and release amount.' })
  const user = req.user.id
  if (notify && !await dbGet('SELECT id FROM users WHERE id=? AND email_verified=1', [user])) {
    return conflict(res, 'Verify your email to enable alerts.')
  }
  const result = await dbRun(`INSERT INTO api_billing_prefs(user_id,threshold,notify,reserve,step)
    SELECT ?,?,?,?,? WHERE COALESCE((SELECT reserve FROM api_billing_prefs WHERE user_id=?),0)=?
    AND (?=0 OR COALESCE((SELECT balance FROM api_wallets WHERE user_id=?),0)
      - (SELECT COALESCE(SUM(cost),0) FROM api_holds WHERE user_id=?) - ? > ?)
    ON CONFLICT(user_id) DO UPDATE SET threshold=excluded.threshold,notify=excluded.notify,
      reserve=excluded.reserve,step=excluded.step,alerted=CASE WHEN excluded.threshold<>threshold THEN 0 ELSE alerted END`,
  [user, threshold, Number(notify), reserve, step, user, expectedReserve, reserve, user, user, reserve, threshold])
  if (!result.changes) return conflict(res, 'Refresh your balance. A new reserve must leave more spendable credits than your threshold.')
  res.json({ success: true })
}

async function alerts() {
  if (!process.env.SMTP_USER || !process.env.SMTP_PASS) return
  return require('./creditAlerts')({ dbAll, dbRun }, require('../payments/emailService').createTransporter, process.env.SMTP_USER)
}

async function invoice(req, res) {
  const order = await dbGet(`SELECT o.*,s.subscription_id,s.cycle FROM api_credit_orders o
    LEFT JOIN api_sub_charges s ON s.payment_id=o.payment_id WHERE o.id=? AND o.user_id=? AND o.paid_at IS NOT NULL`,
  [req.params.id, req.user.id])
  if (!order) return res.sendStatus(404)
  const doc = await PDFDocument.create()
  const page = doc.addPage([595, 842])
  const bold = await doc.embedFont(StandardFonts.HelveticaBold)
  const normal = await doc.embedFont(StandardFonts.Helvetica)
  const draw = (text, x, y, size, strong = false) => page.drawText(String(text).replace(/[^ -~]/g, '?'), {
    x,y,size,font: strong ? bold : normal, color: strong ? rgb(0.01,0.35,0.26) : rgb(0.12,0.19,0.25),
  })
  const money = amount => order.currency + ' ' + (amount / 100).toFixed(2)
  const env = await dbGet('SELECT mode FROM api_checkout_environment WHERE id=1')
  draw('SmallPDF.us    /    Developer API', 44, 778, 15, true)
  draw((env?.mode === 'test' ? 'TEST  ' : '') + 'Payment invoice', 44, 706, 28, true)
  const items = [
    ['Invoice', order.id], ['Payment', order.payment_id], ['Account', '#' + order.user_id],
    ['Paid on', new Date(order.paid_at).toISOString()], ['Product', order.pack + ' / ' + order.credits + ' credits'],
    ...(order.subscription_id ? [['Subscription', order.subscription_id + ' / cycle ' + order.cycle]] : []),
    ['Paid', money(order.amount)], ['Refunded', money(order.refunded)], ['Net paid', money(order.amount - order.refunded)],
  ]
  items.forEach(([name, value], index) => {
    const y = 645 - index * 45
    draw(name, 44, y, 12)
    draw(value, 196, y, 12, true)
    page.drawLine({ start: { x: 44, y: y - 14 }, end: { x: 545, y: y - 14 }, thickness: 0.6, color: rgb(0.86,0.9,0.9) })
  })
  draw('Payment record only. This document is not a GST tax invoice.', 44, 100, 11)
  draw('support@smallpdf.us', 44, 76, 11, true)
  res.attachment('api-' + order.id + '.pdf').type('application/pdf').send(Buffer.from(await doc.save()))
}

function register(router) {
  router.post('/subscription', route(manage))
  router.post('/subscription/verify', route(verify))
  router.put('/preferences', route(preferences))
  router.get('/invoice/:id', route(invoice))
}

function registerAdmin(router) {
  router.get('/plans', route(async (req, res) => {
    const rows = await dbAll(`SELECT o.*,(SELECT COUNT(*) FROM api_subscriptions s JOIN api_offers v ON s.offer_id=v.id
      WHERE v.currency=o.currency AND v.tier=o.tier AND v.period=o.period AND s.status='active') AS subscribers
      FROM api_current_offers o ORDER BY o.period,o.credits`)
    const history = await dbAll('SELECT * FROM api_offers WHERE created_at>0 ORDER BY id DESC LIMIT 30')
    res.set('Cache-Control','private, no-store').json({ rows, history, mode: await mode(), dodoMode: await international.mode() })
  }))
  router.post('/plans', route(publish))
}

module.exports = { register, registerAdmin, handleEvent, account, catalog, currencyFor, alerts }
