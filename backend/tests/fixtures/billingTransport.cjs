// Preloaded only in the isolated server test. Never contacts Razorpay.
const orders = new Map()
const fs = require('node:fs')
const subs = new Map()
class FakeGateway {
  plans = {
    async fetch(id) {
      const annual = id === 'plan_year'
      return { id, period: annual ? 'yearly' : 'monthly', interval: 1, item: { amount: annual ? 299000 : 29900, currency: 'INR' } }
    },
  }
  subscriptions = {
    async create(params) {
      const id = 'sub_' + (subs.size + 1)
      const row = { ...params, id, status: 'created' }
      subs.set(id, row)
      return row
    },
    async fetch(id) {
      const plan = fs.existsSync('year.txt') ? 'plan_year' : subs.get(id).plan_id
      return { ...subs.get(id), status: 'active', plan_id: plan, current_end: 1900000000 }
    },
    async update(id, params) {
      if (params.schedule_change_at !== 'cycle_end') throw Error('unexpected immediate charge')
      return { id }
    },
    async cancel(id, end) { return { id, status: end ? 'active' : 'cancelled' } },
  }
  orders = {
    async create(params) {
      const id = 'order_' + (orders.size + 1)
      orders.set(id, params)
      return { id }
    },
  }
  payments = {
    async fetch(id) {
      const order_id = 'order_' + id.slice(4)
      const { amount, currency } = orders.get(order_id) || { amount: id === 'pay_annual' ? 299000 : 29900, currency: 'INR' }
      const amount_refunded = fs.existsSync('refund.txt') ? Number(fs.readFileSync('refund.txt', 'utf8')) : 0
      return { id, order_id, currency, amount, amount_refunded, captured: true, status: amount_refunded === amount ? 'refunded' : 'captured' }
    },
  }
}
require.cache[require.resolve('razorpay')] = { loaded: true, exports: FakeGateway }

// The test server loads its own source copy; replace only its outgoing Dodo transport.
const dodo = require(require('node:path').join(process.cwd(), 'payments/dodoRoutes.js'))
let checkout, pack, ending = false
dodo.dodoRequest = async (method, path, body) => {
  const ok = body => ({ status: 200, body })
  if (path === '/products/pdt_test_small') return ok({ product_id: 'pdt_test_small',
    price: { type: 'one_time_price', currency: 'USD', price: 149, tax_inclusive: true } })
  if (path === '/checkouts' && body?.metadata?.purpose === 'developer_pack') {
    if (body.product_cart[0].product_id !== 'pdt_test_small' || body.billing_currency !== 'USD' ||
        body.return_url !== 'https://developers.smallpdf.us/console/#billing') throw Error('Pack mismatch')
    pack = body
    return ok({ session_id: 'cks_pack', checkout_url: 'https://checkout.example.invalid/pack' })
  }
  if (path === '/checkouts/cks_pack') return ok({ payment_id: 'pay_pack' })
  if (path.startsWith('/payments/pay_pack')) return ok({ payment_id: path.split('/').pop(),
    metadata: pack.metadata, status: 'succeeded', total_amount: 149, currency: 'USD', product_cart: pack.product_cart,
    refunds: fs.existsSync('pack-refund.txt') ? [{ status: 'succeeded', amount: 149 }] : [] })
  if (path === '/products/pdt_apiStarter') return ok({ product_id: 'pdt_apiStarter', price: {
    type: 'recurring_price', currency: 'USD', price: 400, payment_frequency_interval: 'Month', payment_frequency_count: 1,
  } })
  if (path === '/checkouts' && method === 'POST') {
    if (body.billing_currency !== 'USD' || body.product_cart[0].product_id !== 'pdt_apiStarter' ||
        !body.customer.email || body.metadata.purpose !== 'developer_api' || body.feature_flags.allow_currency_selection) throw Error('Invalid checkout')
    if (body.return_url !== 'https://developers.smallpdf.us/console/?checkout=dodo#subscriptions' ||
        body.cancel_url !== 'https://developers.smallpdf.us/console/#subscriptions') throw Error('Invalid developer return URL')
    checkout = body
    return ok({ session_id: 'cks_api', checkout_url: 'https://checkout.example.invalid/api' })
  }
  if (path === '/subscriptions/sub_api') {
    if (method === 'PATCH') ending = body.cancel_at_next_billing_date
    return ok({ subscription_id: 'sub_api', product_id: 'pdt_apiStarter', currency: 'USD', quantity: 1,
      status: 'active', cancel_at_next_billing_date: ending, metadata: checkout.metadata, next_billing_date: '2030-01-01' })
  }
  if (path.startsWith('/payments/pay_usd')) return ok({ payment_id: path.split('/').pop(), subscription_id: 'sub_api',
    status: 'succeeded', currency: 'USD', total_amount: 440, tax: 40,
    refunds: fs.existsSync('dodo-refund.txt') ? [{ amount: 220, status: 'succeeded' }] : [] })
  throw Error('Unexpected Dodo test request')
}
