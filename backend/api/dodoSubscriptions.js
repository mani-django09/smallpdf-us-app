const { randomUUID } = require('node:crypto')
const { dbGet, dbRun } = require('../database')
const dodo = require('../payments/dodoRoutes')

async function mode() {
  const configured = dodo.apiMode()
  if (configured === 'off' || process.env.API_DODO_SUBSCRIPTIONS !== configured) return 'off'
  const env = await dbGet('SELECT mode FROM api_checkout_environment WHERE id=1')
  return env && env.mode !== configured ? 'off' : configured
}

async function request(method, path, body) {
  const result = await dodo.dodoRequest(method, path, body)
  if (result.status < 200 || result.status >= 300) throw Error('Dodo request failed: ' + result.status)
  return result.body
}

async function checkPlan(plan) {
  if (dodo.getPlanFromProduct(plan.provider)) return false
  const product = await request('GET', '/products/' + encodeURIComponent(plan.provider))
  const price = product.price
  return product.product_id === plan.provider && !product.is_archived && price?.type === 'recurring_price' &&
    price.currency === 'USD' && price.price === plan.amount && price.payment_frequency_count === 1 &&
    price.payment_frequency_interval === (plan.period === 'monthly' ? 'Month' : 'Year') &&
    !price.discount && !price.discount_bps && !price.purchasing_power_parity && !price.trial_period_days
}

async function manage(req, res, current, plan) {
  const action = req.body.action
  const conflict = error => res.status(409).json({ error })
  const session = current && await dbGet('SELECT * FROM api_dodo_sessions WHERE intent=?', [current.id])
  if (session && (action === 'sync' || action === 'resume' || action === 'cancel')) {
    if (!session.remote_id) {
      const state = await request('GET', '/checkouts/' + encodeURIComponent(session.session_id))
      if (state.payment_id) {
        const payment = await request('GET', '/payments/' + encodeURIComponent(state.payment_id))
        if (payment.subscription_id && payment.status === 'succeeded') {
          await handleEvent({ type: 'payment.succeeded', data: payment })
          return res.json({ success: true })
        }
      }
      if (['failed','cancelled'].includes(state.payment_status) || (!state.payment_id && Date.now() - current.created_at > 86400000)) {
        await dbRun("UPDATE api_subscriptions SET status='expired' WHERE id=? AND status='created'", [current.id])
        return res.json({ success: true })
      }
      if (action === 'resume' && !state.payment_id && await mode() !== 'off') return res.json({ checkoutUrl: session.checkout_url })
      if (action === 'sync') return res.json({ success: true })
      return conflict('Checkout is pending. Unused links expire in 24 hours.')
    }
    const path = '/subscriptions/' + encodeURIComponent(session.remote_id)
    if (action === 'cancel') await request('PATCH', path, { cancel_at_next_billing_date: true })
    await sync(current.id, await request('GET', path))
    return res.json({ success: true })
  }
  if (action !== 'create' || current || !plan) return conflict('Refresh and select an available regional plan.')
  const env = await mode()
  if (env === 'off' || !await checkPlan(plan)) return conflict('USD checkout unavailable or product terms changed.')
  await dbRun('INSERT OR IGNORE INTO api_checkout_environment VALUES(1,?)', [env])
  if (await mode() !== env) return conflict('Checkout environment mismatch.')
  const customer = await dbGet('SELECT email,name FROM users WHERE id=?', [req.user.id])
  const intent = randomUUID()
  const url = req.hostname === 'developers.smallpdf.us'
    ? 'https://developers.smallpdf.us/console/'
    : (process.env.FRONTEND_URL || 'https://smallpdf.us') + '/account/api/'
  const hosted = await request('POST', '/checkouts', {
    product_cart: [{ product_id: plan.provider, quantity: 1 }],
    billing_currency: 'USD', customer: { email: customer.email, name: customer.name || customer.email },
    return_url: url + '?checkout=dodo#subscriptions', cancel_url: url + '#subscriptions',
    feature_flags: { allow_currency_selection: false, allow_discount_code: false },
    metadata: { purpose: 'developer_api', intent },
  })
  if (!hosted.session_id || !hosted.checkout_url?.startsWith('https://')) throw Error('Missing hosted checkout')
  await dbRun('INSERT INTO api_dodo_sessions(intent,session_id,checkout_url) VALUES(?,?,?)', [intent, hosted.session_id, hosted.checkout_url])
  const saved = await dbRun(`INSERT OR IGNORE INTO api_subscriptions(id,user_id,offer_id,status,created_at)
    SELECT ?,?,id,'created',? FROM api_current_offers WHERE id=? AND enabled=1`, [intent, req.user.id, Date.now(), plan.id])
  if (!saved.changes) {
    await dbRun('DELETE FROM api_dodo_sessions WHERE intent=?', [intent])
    return conflict('Another checkout or price change occurred. Refresh the page.')
  }
  return res.json({ checkoutUrl: hosted.checkout_url })
}

async function sync(intent, remote, started = Date.now()) {
  const status = { pending: 'created', active: 'active', on_hold: 'on_hold', cancelled: 'cancelled', expired: 'expired', failed: 'expired' }[remote.status]
  if (!status) throw Error('Unknown subscription state')
  await dbRun(`UPDATE api_subscriptions SET status=?,period_end=?,ending=?,synced_at=?
    WHERE id=? AND synced_at<=? AND status NOT IN ('expired','cancelled')`, [
    status, Date.parse(remote.next_billing_date) || null, Number(!!remote.cancel_at_next_billing_date), started, intent, started,
  ])
}

async function handleEvent({ type, data }) {
  let payment
  let remoteId = data.subscription_id
  if (type === 'refund.succeeded') {
    payment = await request('GET', '/payments/' + encodeURIComponent(data.payment_id))
    remoteId = payment.subscription_id
  }
  if (!remoteId) {
    if (type === 'payment.succeeded' || type === 'refund.succeeded') {
      if (await require('./dodoPacks').settle(type, data.payment_id, payment)) return true
    }
    return data.metadata?.purpose === 'developer_api'
  }
  const known = await dbGet('SELECT intent FROM api_dodo_sessions WHERE remote_id=?', [remoteId])
  // Subscription metadata may be absent on the first charge, before activation arrives.
  if (!known && data.product_id && !data.metadata?.intent && type.startsWith('subscription.')) return false
  const started = Date.now()
  const remote = await request('GET', '/subscriptions/' + encodeURIComponent(remoteId))
  if (remote.metadata?.purpose !== 'developer_api' && !known) return false
  const environment = await dbGet('SELECT mode FROM api_checkout_environment WHERE id=1')
  if (environment?.mode !== dodo.apiMode()) throw Error('Checkout environment mismatch')
  const intent = known?.intent || remote.metadata.intent
  const plan = await dbGet(`SELECT o.*,s.user_id FROM api_subscriptions s JOIN api_offers o ON o.id=s.offer_id
    WHERE s.id=? AND o.currency='USD'`, [intent])
  if (!plan || remote.subscription_id !== remoteId || remote.product_id !== plan.provider ||
      remote.metadata?.intent !== intent || remote.quantity !== 1 || remote.currency !== 'USD') throw Error('Subscription terms mismatch')
  const bound = await dbRun('UPDATE api_dodo_sessions SET remote_id=? WHERE intent=? AND (remote_id IS NULL OR remote_id=?)', [remoteId, intent, remoteId])
  if (!bound.changes) throw Error('Subscription already bound')
  if (type === 'payment.succeeded' || type === 'refund.succeeded') {
    payment ||= await request('GET', '/payments/' + encodeURIComponent(data.payment_id))
    const total = payment.total_amount
    if (payment.payment_id !== data.payment_id || payment.subscription_id !== remoteId || payment.status !== 'succeeded' ||
        payment.currency !== 'USD' || !Number.isSafeInteger(total) || total <= 0 ||
        !(total === plan.amount || total - payment.tax === plan.amount)) throw Error('Unconfirmed USD charge')
    const order = 'dodo_' + payment.payment_id
    await dbRun(`INSERT OR IGNORE INTO api_credit_orders(id,user_id,pack,amount,currency,credits,created_at)
      VALUES(?,?,?,?,'USD',?,?)`, [order, plan.user_id, plan.tier + '-' + plan.period, total, plan.credits, Date.now()])
    const refunded = payment.refund_status === 'full' ? total : (payment.refunds || []).filter(r => r.status === 'succeeded').reduce((sum, r) => sum + r.amount, 0)
    if (!Number.isSafeInteger(refunded) || refunded < 0 || refunded > total || (type === 'refund.succeeded' && !refunded)) throw Error('Unconfirmed refund')
    await dbRun(`UPDATE api_credit_orders SET payment_id=?,paid_at=COALESCE(paid_at,?),refunded=?,reversed=?
      WHERE id=? AND user_id=? AND currency='USD' AND amount=? AND refunded<=?`,
    [payment.payment_id, Date.parse(payment.created_at) || Date.now(), refunded, Math.ceil(plan.credits * refunded / total), order, plan.user_id, total, refunded])
  }
  await sync(intent, remote, started)
  return true
}

module.exports = { manage, mode, checkPlan, handleEvent }
