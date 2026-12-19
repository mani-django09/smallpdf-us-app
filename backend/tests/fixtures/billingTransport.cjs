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
