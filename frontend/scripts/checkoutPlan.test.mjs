import assert from 'node:assert/strict'
import { test } from 'node:test'
import { checkoutPlan, checkoutPrice } from '../lib/checkoutPlan.js'

test('resume links keep the selected subscription, including the daily limit offer', () => {
  const url = '/pricing?plan=starter&interval=monthly&autostart=1&src=limit'
  const purchase = checkoutPlan(url)
  assert.deepEqual(purchase, { plan: 'starter', interval: 'monthly' })
  assert.equal(checkoutPrice(purchase, 'Asia/Calcutta'), '₹399')
  assert.equal(checkoutPrice(purchase, 'America/New_York'), '$9')
  assert.equal(checkoutPrice(purchase, 'Asia/Jakarta'), '$1.99')
  const annual = checkoutPlan('/pricing?plan=pro&interval=yearly&autostart=1')
  assert.equal(checkoutPrice(annual, 'Asia/Kolkata'), '₹7,990')
  assert.equal(checkoutPrice(annual, 'Europe/London'), '$190')
  assert.equal(checkoutPrice(annual, 'Asia/Makassar'), '$39.99')
})

test('ordinary signup and malformed purchase links do not select a plan', () => {
  const url = '/pricing?plan=starter&interval=monthly&autostart=1'
  for (const v of [undefined, '/', [url], 'https://example.com' + url, url + '&plan=pro',
    url.replace('monthly', 'daily'), url.replace('starter', 'free'), url.replace('=1', '=0')]) {
    assert.equal(checkoutPlan(v), null)
  }
})
