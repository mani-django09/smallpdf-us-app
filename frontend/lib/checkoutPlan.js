import { USD_PRICES_ID } from './indonesiaPricing.js'

export const INR_PRICES = {
  starter: { monthly: 399, yearly: 3990 },
  pro: { monthly: 799, yearly: 7990 },
}
export const USD_PRICES = {
  starter: { monthly: 9, yearly: 90 },
  pro: { monthly: 19, yearly: 190 },
}

export function checkoutPlan(redirect) {
  if (typeof redirect !== 'string' || !redirect.startsWith('/pricing?')) return null
  const params = new URLSearchParams(redirect.slice(9))
  const plan = params.get('plan')
  const interval = params.get('interval')
  if (params.get('autostart') !== '1' || !['starter', 'pro'].includes(plan) ||
      !['monthly', 'yearly'].includes(interval) ||
      ['plan', 'interval', 'autostart'].some(k => params.getAll(k).length !== 1)) return null
  return { plan, interval }
}

export function checkoutPrice({ plan, interval }, zone) {
  if (['Asia/Kolkata', 'Asia/Calcutta'].includes(zone))
    return '₹' + INR_PRICES[plan][interval].toLocaleString('en-IN')
  const prices = ['Asia/Jakarta', 'Asia/Pontianak', 'Asia/Makassar', 'Asia/Jayapura'].includes(zone)
    ? USD_PRICES_ID : USD_PRICES
  return '$' + prices[plan][interval]
}
