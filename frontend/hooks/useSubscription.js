// hooks/useSubscription.js
//
// Razorpay for India. The server selects the international gateway for new purchases.
// Existing subscriptions stay with their original provider.

import { useState, useEffect, useCallback } from 'react'
import { rememberCheckoutLocale } from '../lib/checkoutLocale'
import { useRouter } from 'next/router'
import { useAuth } from '../context/AuthContext'
import { track } from '../lib/funnel'

const API_BASE = typeof window !== 'undefined'
  ? (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1'
      ? (process.env.NEXT_PUBLIC_API_URL || 'http://localhost:5011')
      : `${window.location.protocol}//${window.location.hostname}`)
  : (process.env.NEXT_PUBLIC_API_URL || 'http://localhost:5011')

function detectIndonesiaRegion() {
  try {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone
    return ['Asia/Jakarta', 'Asia/Pontianak', 'Asia/Makassar', 'Asia/Jayapura'].includes(tz) ? 'id' : undefined
  } catch {
    return undefined
  }
}

// Guests can't check out, so a paid-plan click sends them to signup first.
// The redirect carries the plan back to /pricing with autostart=1, which
// reopens checkout automatically — otherwise the user returns to a plain
// pricing page and has to hunt down the plan and click it all over again.
function authThenResumeUrl(page, plan, interval) {
  const resume = `/pricing?plan=${plan}&interval=${interval}&autostart=1`
  return `/auth/${page}?plan=${plan}&interval=${interval}&redirect=${encodeURIComponent(resume)}`
}

// Dynamically loads Razorpay checkout.js from CDN (India only)
function loadRazorpayScript() {
  return new Promise((resolve) => {
    if (typeof window === 'undefined') return resolve(false)
    if (document.getElementById('razorpay-checkout-js')) return resolve(true)
    const script    = document.createElement('script')
    script.id       = 'razorpay-checkout-js'
    script.src      = 'https://checkout.razorpay.com/v1/checkout.js'
    script.onload   = () => resolve(true)
    script.onerror  = () => resolve(false)
    document.body.appendChild(script)
  })
}

export function useSubscription({ checkout = false } = {}) {
  const [intlGateway, setIntlGateway] = useState(null)
  useEffect(() => {
    if (!checkout) return
    let disposed = false
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), 5000)
    // The legacy endpoint also dispatches to Dodo on a stale or missing config.
    fetch(`${API_BASE}/api/dodo/config`, { cache: 'no-store', signal: controller.signal })
      .then(r => r.ok ? r.json() : {})
      .then(config => {
        if (disposed) return
        const ready = detectIndonesiaRegion() ? config.indonesiaReady : config.liveReady
        setIntlGateway(config.mode === 'live' && ready ? 'dodo' : 'lemonsqueezy')
      })
      .catch(() => { if (!disposed) setIntlGateway('lemonsqueezy') })
      .finally(() => clearTimeout(timer))
    return () => { disposed = true; clearTimeout(timer); controller.abort() }
  }, [checkout])
  const { user, authFetch, refreshUser } = useAuth()
  const router  = useRouter()
  const [loading, setLoading] = useState(false)
  const [error,   setError]   = useState(null)
  const [status,  setStatus]  = useState(null)

  // ── Fetch subscription status ─────────────────────────────────────────────
  // Razorpay is asked first; for a paid user with no Razorpay subscription the
  // plan may come from a hosted gateway. The result carries
  // `gateway` so the account page labels it and cancels through the right API.
  const fetchStatus = useCallback(async () => {
    if (!user) { setStatus(null); return }
    try {
      const res = await authFetch(`${API_BASE}/api/payments/subscription-status`)
      let data = res.ok ? await res.json() : null
      if (data?.subscription) data = { ...data, gateway: 'razorpay' }

      if ((!data?.subscription || ['cancelled', 'expired', 'completed'].includes(data.subscription.status)) && ['starter', 'pro', 'agency'].includes(user.plan)) {
        // During the Lemon Squeezy → Dodo move a user can have an old
        // (cancelled/expired) row on one gateway and a live one on the other,
        // so prefer a subscription that is still running.
        const found = []
        for (const gateway of ['lemonsqueezy', 'dodo', 'paypal']) {
          try {
            const r = await authFetch(`${API_BASE}/api/${gateway}/subscription-status`)
            const d = r.ok ? await r.json() : null
            if (d?.subscription) found.push({ ...d, gateway })
          } catch { /* try the next gateway */ }
        }
        const ended = (x) => ['expired', 'failed', 'cancelled'].includes(String(x.subscription.status).toLowerCase())
        data = found.find(x => x.subscription.status?.toLowerCase() === 'active') || found.find(x => !ended(x)) || found[0] || data
      }

      // PayPal reports ACTIVE/CANCELLED; the page's badges use lowercase.
      if (data?.subscription?.status) {
        data.subscription = { ...data.subscription, status: String(data.subscription.status).toLowerCase() }
      }
      if (data) setStatus(data)
    } catch { /* network error — ignore */ }
  }, [user, authFetch])

  useEffect(() => { fetchStatus() }, [fetchStatus])

  // ── India: Razorpay Checkout (INR) ────────────────────────────────────────
  const startCheckout = useCallback(async (plan, interval = 'monthly') => {
    setError(null)
    if (!plan) { setError('No plan specified'); return }

    if (!user) {
      router.push(authThenResumeUrl('signup', plan, interval))
      return
    }

    setLoading(true)
    track('checkout_start', { plan, interval, gw: 'razorpay', u: 1 })
    try {
      const loaded = await loadRazorpayScript()
      if (!loaded || typeof window.Razorpay === 'undefined') {
        throw new Error('Could not load payment gateway. Please check your internet connection and try again.')
      }

      const res  = await authFetch(`${API_BASE}/api/payments/create-subscription`, {
        method:  'POST',
        headers: { 'Content-Type': 'application/json' },
        body:    JSON.stringify({ plan, interval }),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || 'Failed to create subscription')

      await new Promise((resolve, reject) => {
        const billingLabel = interval === 'yearly' ? 'Annual' : 'Monthly'
        const options = {
          key:             data.key,
          subscription_id: data.subscriptionId,
          name:            'SmallPDF.us',
          description: router.locale === 'ko'
            ? String(data.label || plan).replace(/\s*\((Annual|Monthly)\)$/, '') + (interval === 'yearly' ? ' — 연간 결제' : ' — 월간 결제')
            : `${data.label} — ${billingLabel} Billing`,
          image:           `${window.location.origin}/logo.png`,
          prefill:         data.prefill || {},
          theme:           { color: '#ef4444' },

          handler: async function (response) {
            try {
              const verifyRes = await authFetch(`${API_BASE}/api/payments/verify-payment`, {
                method:  'POST',
                headers: { 'Content-Type': 'application/json' },
                body:    JSON.stringify({
                  razorpay_payment_id:      response.razorpay_payment_id,
                  razorpay_subscription_id: response.razorpay_subscription_id,
                  razorpay_signature:       response.razorpay_signature,
                  plan,
                }),
              })
              const verifyData = await verifyRes.json()
              if (!verifyRes.ok) throw new Error(verifyData.error || 'Payment verification failed')
              if (typeof refreshUser === 'function') await refreshUser()
              resolve()
              router.push(`/payment/success?plan=${plan}`)
            } catch (err) { reject(err) }
          },

          modal: {
            ondismiss: () => { track('checkout_dismiss', { plan, interval, gw: 'razorpay', u: 1 }); resolve(); setLoading(false) },
          },
        }

        const rzp = new window.Razorpay(options)
        rzp.on('payment.failed', (response) => {
          reject(new Error(response.error?.description || 'Payment failed. Please try again.'))
        })
        track('checkout_open', { plan, interval, gw: 'razorpay', u: 1 })
        rzp.open()
      })
    } catch (err) {
      track('checkout_error', { plan, interval, gw: 'razorpay', u: 1, d: err.message })
      setError(err.message)
    } finally {
      setLoading(false)
    }
  }, [user, authFetch, refreshUser, router])

  const startHostedCheckout = useCallback(async (gw, plan, interval = 'monthly') => {
    setError(null)
    if (!plan) { setError('No plan specified'); return }

    if (!user) {
      router.push(authThenResumeUrl('signup', plan, interval))
      return
    }

    setLoading(true)
    try {
      track('checkout_start', { plan, interval, gw, u: 1 })
      const res  = await authFetch(`${API_BASE}/api/${gw}/create-checkout`, {
        method:  'POST',
        headers: { 'Content-Type': 'application/json' },
        body:    JSON.stringify({ plan, interval, region: detectIndonesiaRegion() }),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || 'Failed to create checkout')
      if (!data.checkoutUrl) throw new Error('No checkout URL received. Please try again.')
      track('checkout_open', { plan, interval, gw, u: 1 })
      rememberCheckoutLocale(router.locale)
      window.location.href = data.checkoutUrl
      // setLoading stays true — page navigates away
    } catch (err) {
      track('checkout_error', { plan, interval, gw, u: 1, d: err.message })
      setError(err.message)
      setLoading(false)
    }
  }, [user, authFetch, router])

  const startLemonSqueezyCheckout = useCallback((plan, interval) => startHostedCheckout('lemonsqueezy', plan, interval), [startHostedCheckout])
  const startDodoCheckout         = useCallback((plan, interval) => startHostedCheckout('dodo', plan, interval), [startHostedCheckout])
  // What the pricing page / limit popup use for non-India buyers.
  const startIntlCheckout = intlGateway === 'dodo' ? startDodoCheckout : startLemonSqueezyCheckout

  // ── Cancel Lemon Squeezy subscription ─────────────────────────────────────
  const cancelLemonSqueezySubscription = useCallback(async () => {
    setError(null)
    if (!user) return
    setLoading(true)
    try {
      const res  = await authFetch(`${API_BASE}/api/lemonsqueezy/cancel-subscription`, { method: 'POST' })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || 'Could not cancel subscription')
      await fetchStatus()
      return { success: true, message: data.message }
    } catch (err) {
      setError(err.message)
    } finally {
      setLoading(false)
    }
  }, [user, authFetch, fetchStatus])

  // ── Cancel Dodo subscription (at period end) ──────────────────────────────
  const cancelDodoSubscription = useCallback(async () => {
    setError(null)
    if (!user) return
    setLoading(true)
    try {
      const res  = await authFetch(`${API_BASE}/api/dodo/cancel-subscription`, { method: 'POST' })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || 'Could not cancel subscription')
      await fetchStatus()
      return { success: true, message: data.message }
    } catch (err) {
      setError(err.message)
    } finally {
      setLoading(false)
    }
  }, [user, authFetch, fetchStatus])

  // ── International BACKUP: PayPal Business Checkout (USD) ─────────────────
  // Creates a PayPal subscription on backend → redirects user to PayPal approval page.
  // After approval, PayPal redirects to /payment/success?plan=...&gateway=paypal&subscription_id=I-xxx
  // The success page calls /api/paypal/verify-subscription to activate the plan.
  const startPayPalCheckout = useCallback(async (plan, interval = 'monthly') => {
    setError(null)
    if (!plan) { setError('No plan specified'); return }

    if (!user) {
      router.push(authThenResumeUrl('signup', plan, interval))
      return
    }

    setLoading(true)
    try {
      // 1. Create PayPal subscription on backend
      const res  = await authFetch(`${API_BASE}/api/paypal/create-subscription`, {
        method:  'POST',
        headers: { 'Content-Type': 'application/json' },
        body:    JSON.stringify({ plan, interval }),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || 'Failed to create PayPal subscription')

      // 2. Redirect user to PayPal approval page
      if (!data.approveLink) {
        throw new Error('No PayPal approval link received. Please try again.')
      }
      rememberCheckoutLocale(router.locale)
      window.location.href = data.approveLink
      // Note: setLoading stays true — page will navigate away
    } catch (err) {
      setError(err.message)
      setLoading(false)
    }
  }, [user, authFetch, router])

  // ── Cancel Razorpay subscription ──────────────────────────────────────────
  const cancelRazorpaySubscription = useCallback(async () => {
    setError(null)
    if (!user) return
    setLoading(true)
    try {
      const res  = await authFetch(`${API_BASE}/api/payments/cancel-subscription`, { method: 'POST' })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || 'Could not cancel subscription')
      await fetchStatus()
      return { success: true, message: data.message }
    } catch (err) {
      setError(err.message)
    } finally {
      setLoading(false)
    }
  }, [user, authFetch, fetchStatus])

  // ── Cancel PayPal subscription ────────────────────────────────────────────
  const cancelPayPalSubscription = useCallback(async () => {
    setError(null)
    if (!user) return
    setLoading(true)
    try {
      const res  = await authFetch(`${API_BASE}/api/paypal/cancel-subscription`, { method: 'POST' })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || 'Could not cancel PayPal subscription')
      await fetchStatus()
      return { success: true, message: data.message }
    } catch (err) {
      setError(err.message)
    } finally {
      setLoading(false)
    }
  }, [user, authFetch, fetchStatus])

  // Cancel through whichever gateway the current subscription belongs to.
  const cancelSubscription = useCallback(() => {
    if (status?.gateway === 'lemonsqueezy') return cancelLemonSqueezySubscription()
    if (status?.gateway === 'dodo')         return cancelDodoSubscription()
    if (status?.gateway === 'paypal')       return cancelPayPalSubscription()
    return cancelRazorpaySubscription()
  }, [status, cancelLemonSqueezySubscription, cancelDodoSubscription, cancelPayPalSubscription, cancelRazorpaySubscription])

  const refreshStatus = useCallback(() => fetchStatus(), [fetchStatus])

  const PAID_PLANS = ['starter', 'pro', 'agency']
  const isPaid     = PAID_PLANS.includes(user?.plan)
  const isStarter  = user?.plan === 'starter'
  const isPro      = user?.plan === 'pro'
  const isAgency   = user?.plan === 'agency'
  const renewsAt   = status?.subscription?.currentPeriodEnd
  const cancelling = status?.subscription?.cancelAtPeriodEnd === true

  return {
    startCheckout,                  // India (INR) via Razorpay
    startLemonSqueezyCheckout,      // International via Lemon Squeezy
    startDodoCheckout,              // International via Dodo Payments
    startIntlCheckout,              // International: selected by server
    intlGateway,      // 'lemonsqueezy' | 'dodo'
    intlGatewayName: intlGateway === 'dodo' ? 'Dodo Payments' : 'Lemon Squeezy',
    startPayPalCheckout,            // International BACKUP via PayPal
    cancelSubscription,             // Cancel via the subscription's own gateway
    cancelRazorpaySubscription,     // Cancel Razorpay subscription
    cancelLemonSqueezySubscription, // Cancel Lemon Squeezy subscription
    cancelDodoSubscription,         // Cancel Dodo subscription
    cancelPayPalSubscription,       // Cancel PayPal subscription
    fetchStatus: refreshStatus,
    loading,
    error,
    status,
    isPaid,
    isStarter,
    isPro,
    isAgency,
    renewsAt,
    cancelling,
  }
}

export default useSubscription
