// API subscriptions fund the wallet. A tools membership can raise the
// included monthly limit, but never determines the API subscription tier.
const includedCalls = 50
const websiteBenefits = Object.freeze({
  starter: 1000, pro: 10000, agency: 100000, enterprise: 500000,
})

function quotaForPlan(websitePlan) {
  const benefit = Object.hasOwn(websiteBenefits, websitePlan) ? websiteBenefits[websitePlan] : 0
  return Math.max(includedCalls, benefit)
}

// Keep the original public catalog field for existing clients.
const PLAN_QUOTAS = Object.freeze(Object.fromEntries(
  ['free', ...Object.keys(websiteBenefits)].map(plan => [plan, quotaForPlan(plan)])
))

module.exports = { includedCalls, websiteBenefits, quotaForPlan, PLAN_QUOTAS }
