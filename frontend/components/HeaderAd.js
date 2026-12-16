// Header ad: one Google Ad Manager (AdX) banner served through GPT, network /23028515350.
// gpt.js is loaded once in pages/_app.js. Hidden for paid plans.
//
// Sizes by window width:
//   >= 1000px : 970x250 billboard, 970x90, 728x90 (the auction picks one)
//   768-999px : 728x90
//   < 768px   : 320x50
// The wrapper reserves the tallest possible height for that width in the server HTML
// (pure CSS media queries, no JS state), so nothing moves when the ad arrives. On wide
// screens it is 970px wide and breaks out of narrower page columns, centred. It
// collapses only if AdX reports the slot empty.
// The GAM ad unit must list every size below, or AdX won't serve it.
import { useEffect, useRef, useState, useId } from 'react'
import { useAuth } from '../context/AuthContext'

const PAID_PLANS = ['starter', 'pro', 'agency', 'enterprise']

const AD_UNIT = '/23028515350/728x90'
const BILLBOARD_MIN_WIDTH = 1000 // keep in sync with the min-[1000px] classes below
const SIZES_WIDE = [[970, 250], [970, 90], [728, 90]]
const SIZES_DESKTOP = [[728, 90]]
const SIZES_MOBILE = [[320, 50]]

function sizesForWindow(w) {
  if (w >= BILLBOARD_MIN_WIDTH) return SIZES_WIDE
  if (w >= 768) return SIZES_DESKTOP
  return SIZES_MOBILE
}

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
    const sizes = sizesForWindow(window.innerWidth)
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
  const reserve = collapsed ? '' : 'min-h-[50px] md:min-h-[90px] min-[1000px]:min-h-[250px]'
  return (
    <div
      role="group"
      aria-label="Advertisement"
      className={`${className} ${reserve} max-w-full min-[1000px]:max-w-none min-[1000px]:w-[970px] min-[1000px]:mx-[calc((100%_-_970px)/2)]`.trim()}
      style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', overflow: 'hidden' }}
    >
      <div id={divId} />
    </div>
  )
}
