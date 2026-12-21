const { randomUUID } = require('node:crypto')
const { dbGet, dbRun } = require('../database')

const packs = [
  { id: 'small', credits: 500, amount: 149, product: 'pdt_0NuZpRDSh6LiFxtHe1Ins' },
  { id: 'medium', credits: 2500, amount: 599, product: 'pdt_0NuZpRK2fVj5ghMUkvIz1' },
  { id: 'large', credits: 7500, amount: 1499, product: 'pdt_0NuZpRQ1b7XOFDgbEj5lP' },
]

async function catalog() {
  const env = await require('./dodoSubscriptions').mode()
  if (env === 'off' || env !== process.env.API_DODO_PACKS) return null
  return packs.map(({ id, credits, amount }) => ({ id, credits, amount, currency: 'USD' }))
}

async function request(method, path, body) {
  const result = await require('../payments/dodoRoutes').dodoRequest(method, path, body)
  if (result.status < 200 || result.status >= 300) throw Error('Dodo pack unavailable')
  return result.body
}

async function create(req, res) {
  const env = await require('./dodoSubscriptions').mode()
  const pack = packs.find(p => p.id === req.body?.pack)
  const conflict = () => res.status(409).json({ error: 'Pack unavailable or price changed. Refresh your balance.' })
  if (!pack || pack.amount !== req.body.expectedAmount || !await catalog()) return conflict()
  const product = env === 'live' ? pack.product : 'pdt_test_' + pack.id
  const remote = await request('GET', '/products/' + product)
  const price = remote.price
  if (remote.product_id !== product || remote.is_archived || remote.is_recurring ||
      price?.type !== 'one_time_price' || price.currency !== 'USD' || price.price !== pack.amount ||
      !price.tax_inclusive || price.pay_what_you_want || price.discount || price.discount_bps ||
      price.purchasing_power_parity) return conflict()
  await dbRun('INSERT OR IGNORE INTO api_checkout_environment VALUES(1,?)', [env])
  if (!await catalog()) return conflict()
  const customer = await dbGet('SELECT email,name FROM users WHERE id=?', [req.user.id])
  const intent = 'dpack_' + randomUUID()
  const url = 'https://developers.smallpdf.us/console/#billing'
  const session = await request('POST', '/checkouts', {
    product_cart: [{ product_id: product, quantity: 1 }], billing_currency: 'USD',
    customer: { email: customer.email, name: customer.name || customer.email },
    return_url: url, cancel_url: url,
    feature_flags: { allow_currency_selection: false, allow_discount_code: false },
    metadata: { purpose: 'developer_pack', intent },
  })
  const target = new URL(session.checkout_url)
  if (!session.session_id || target.protocol !== 'https:' ||
      (env === 'live' && target.hostname !== 'checkout.dodopayments.com')) throw Error('Invalid checkout')
  await dbRun(`INSERT INTO api_dodo_pack_sessions(intent,session,product) VALUES(?,?,?)`, [intent, session.session_id, product])
  await dbRun(`INSERT INTO api_credit_orders(id,user_id,pack,amount,currency,credits,created_at)
    VALUES(?,?,?,?,'USD',?,?)`, [intent, req.user.id, pack.id, pack.amount, pack.credits, Date.now()])
  return res.json({ checkoutUrl: target.href })
}

async function settle(type, id, payment) {
  if (!id) return false
  payment ||= await request('GET', '/payments/' + encodeURIComponent(id))
  if (payment.metadata?.purpose !== 'developer_pack') return false
  const order = await dbGet(`SELECT o.*,s.session,s.product FROM api_credit_orders o
    JOIN api_dodo_pack_sessions s ON s.intent=o.id WHERE o.id=? AND o.currency='USD'`, [payment.metadata.intent])
  const env = await dbGet('SELECT mode FROM api_checkout_environment WHERE id=1')
  if (!order || env?.mode !== require('../payments/dodoRoutes').apiMode() ||
      payment.payment_id !== id || payment.subscription_id || payment.status !== 'succeeded' ||
      payment.currency !== 'USD' || payment.total_amount !== order.amount ||
      (payment.product_cart && (payment.product_cart.length !== 1 ||
       payment.product_cart[0].product_id !== order.product || payment.product_cart[0].quantity !== 1))) {
    throw Error('Unexpected Dodo pack payment')
  }
  const checkout = await request('GET', '/checkouts/' + encodeURIComponent(order.session))
  if (checkout.payment_id !== id) throw Error('Unconfirmed checkout')
  const refunded = payment.refund_status === 'full' ? order.amount :
    (payment.refunds || []).filter(r => r.status === 'succeeded').reduce((n, r) => n + r.amount, 0)
  if (!Number.isSafeInteger(refunded) || refunded < 0 || refunded > order.amount ||
      (type === 'refund.succeeded' && !refunded)) throw Error('Unconfirmed refund')
  // Existing wallet triggers credit only the first capture and debit incremental refunds.
  await dbRun(`UPDATE api_credit_orders SET payment_id=?,paid_at=COALESCE(paid_at,?),refunded=?,reversed=?
    WHERE id=? AND (payment_id IS NULL OR payment_id=?) AND refunded<=?`,
  [id, Date.now(), refunded, Math.ceil(order.credits * refunded / order.amount), order.id, id, refunded])
  return true
}

module.exports = { catalog, create, settle }
