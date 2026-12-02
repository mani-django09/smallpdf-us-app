// Google Ad Manager (AdX) out-of-page formats: the full-screen Interstitial (shown on navigation)
// and the sticky bottom Anchor. Rendered once from pages/_app.js, INSIDE AuthProvider so paid
// plans never request them. gpt.js and enableServices() are set up in _app.js.
import { useEffect } from 'react'
import { useRouter } from 'next/router'
import { useAuth } from '../context/AuthContext'

const PAID_PLANS = ['starter', 'pro', 'agency', 'enterprise']

export default function OutOfPageAds() {
  const { user, loading } = useAuth()
  const router = useRouter()
  const isPaid = !!(user && PAID_PLANS.includes(user.plan))
  const isAdmin = router.pathname.startsWith('/admin')

  useEffect(() => {
    if (loading || isPaid || isAdmin || typeof window === 'undefined') return
    window.googletag = window.googletag || { cmd: [] }
    let slots = []

    window.googletag.cmd.push(() => {
      try {
        const g = window.googletag
        const OOP = g.enums.OutOfPageFormat
        const interstitial = g.defineOutOfPageSlot('/23028515350/Interstitial', OOP.INTERSTITIAL)
        const anchor = g.defineOutOfPageSlot('/23028515350/Anchor', OOP.BOTTOM_ANCHOR)
        slots = [interstitial, anchor].filter(Boolean)
        slots.forEach((s) => s.addService(g.pubads()))
        slots.forEach((s) => g.display(s))
      } catch (e) {
        // GPT blocked or format unsupported: fail silently, never break the page
      }
    })

    return () => {
      if (window.googletag && window.googletag.cmd) {
        window.googletag.cmd.push(() => {
          try { if (slots.length) window.googletag.destroySlots(slots) } catch (e) {}
        })
      }
    }
  }, [loading, isPaid, isAdmin])

  return null
}
