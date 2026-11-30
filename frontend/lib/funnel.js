// Checkout funnel beacon. Sends one small event per step a would-be buyer takes, so the admin
// Revenue tab can show where people drop off. Fire-and-forget: never throws, never blocks.
//   track('plan_click', { plan: 'starter', interval: 'monthly', gw: 'razorpay', u: 1 })
import { getApiUrl } from './getApiUrl'

export function track(e, data = {}) {
  try {
    if (typeof window === 'undefined') return
    let s = ''
    try { s = sessionStorage.getItem('sp_visit') || '' } catch { /* storage blocked */ }
    const body = JSON.stringify({ e, s, p: window.location.pathname, ...data })
    fetch(`${getApiUrl()}/api/track/funnel`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body, keepalive: true,
    }).catch(() => {})
  } catch { /* analytics must never break the page */ }
}

// Signup/login pages: the plan someone was about to buy, read from the checkout-resume redirect
// (/pricing?plan=starter&…&autostart=1). Null when they came to sign in for another reason.
export function planInRedirect(redirect) {
  const r = String(redirect || '')
  if (!/[?&]autostart=1/.test(r)) return null
  const m = /[?&]plan=(starter|pro|agency)/.exec(r)
  return m ? m[1] : null
}
