// Header ad: one Google Ad Manager (AdX) banner served through GPT, network /23028515350.
// gpt.js is loaded once in pages/_app.js. Hidden for paid plans.
//
// Sizes: 728x90 on desktop, 320x50 on phones. The wrapper reserves exactly that height in
// the server HTML (pure CSS, no JS state), so nothing moves when the ad arrives. It
// collapses only if AdX reports the slot empty.
import { useEffect, useRef, useState, useId } from 'react'
import { useAuth } from '../context/AuthContext'

const PAID_PLANS = ['starter', 'pro', 'agency', 'enterprise']

// GAM ad unit with sizes 320x50 + 728x90.
const AD_UNIT = '/23028515350/728x90'
const SIZES_DESKTOP = [[728, 90]]
const SIZES_MOBILE = [[320, 50]]

export default function HeaderAd({ className = '' }) {
  const { user, loading } = useAuth()
  const isPaid = user && PAID_PLANS.includes(user.plan)
  const [collapsed, setCollapsed] = useState(false)
  const slotRef = useRef(null)
  // Hydration-safe unique div id (same on server and client); ":" is invalid for getElementById.
  const divId = `gpt-header-${useId().replace(/:/g, '')}`

  useEffect(() => {
    // Wait for the login state so paid users never trigger an ad request.
    if (loading || isPaid) return
    if (typeof window === 'undefined') return
    const sizes = window.innerWidth < 768 ? SIZES_MOBILE : SIZES_DESKTOP
    let onRendered = null

    window.googletag = window.googletag || { cmd: [] }
    window.googletag.cmd.push(() => {
      try {
        const slot = window.googletag.defineSlot(AD_UNIT, sizes, divId)
        if (!slot) return
        slot.addService(window.googletag.pubads())
        slot.setTargeting('pos', 'header')
        slotRef.current = slot
        onRendered = (e) => { if (e.slot === slot) setCollapsed(!!e.isEmpty) }
        window.googletag.pubads().addEventListener('slotRenderEnded', onRendered)
        window.googletag.display(divId)
      } catch (e) {
        // GPT blocked or not ready: fail silently, never break the page
      }
    })

    return () => {
      const s = slotRef.current
      slotRef.current = null
      if (window.googletag && window.googletag.cmd) {
        window.googletag.cmd.push(() => {
          try {
            if (onRendered) window.googletag.pubads().removeEventListener('slotRenderEnded', onRendered)
            if (s) window.googletag.destroySlots([s])
          } catch (e) {}
        })
      }
    }
  }, [loading, isPaid, divId])

  if (isPaid) return null
  return (
    <div
      role="group"
      aria-label="Advertisement"
      className={`${className} ${collapsed ? '' : 'min-h-[50px] md:min-h-[90px]'}`.trim()}
      style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', overflow: 'hidden', maxWidth: '100%' }}
    >
      <div id={divId} />
    </div>
  )
}
