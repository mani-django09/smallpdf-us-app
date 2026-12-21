const test = require('node:test')
const assert = require('node:assert/strict')
const { quotaForPlan, includedCalls, PLAN_QUOTAS } = require('../api/apiAllowance')

test('API allowance applies independently, retaining existing tools benefits', () => {
  assert.equal(includedCalls, 50)
  for (const plan of [undefined, 'free', 'unknown', 'constructor']) assert.equal(quotaForPlan(plan), 50)
  assert.deepEqual(PLAN_QUOTAS, { free: 50, starter: 1000, pro: 10000, agency: 100000, enterprise: 500000 })
  for (const [plan, limit] of Object.entries(PLAN_QUOTAS)) assert.equal(quotaForPlan(plan), limit)
})

test('console preserves offers, demos and known sections across authentication', async () => {
  const { consoleReturn, isApiPage } = await import('../../frontend/lib/apiProduct.mjs')
  const back = (query, hash = '') => consoleReturn(query, hash, [['keys']])
  assert.equal(back({ offer: '2' }), '/developers/console/?offer=2#subscriptions')
  assert.equal(back({ demo: '100kb' }), '/developers/console/?demo=100kb#playground')
  assert.equal(back({}, '#keys'), '/developers/console/#keys')
  assert.equal(back({ offer: ['2'] }, '#other'), '/developers/console/')
  for (const path of ['/developers', '/developers/console', '/developers/docs/[guide]', '/api-pricing', '/account/api', '/status']) assert.ok(isApiPage(path))
  for (const path of ['/account', '/compress-pdf', '/developers-other']) assert.ok(!isApiPage(path))
})
