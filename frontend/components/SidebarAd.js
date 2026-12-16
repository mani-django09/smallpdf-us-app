// Sidebar ad: one Google Ad Manager (AdX) 300x600 "half page" served through GPT, network /23028515350.
// Sits at the top of the download-page sidebars, above the PromoBanner house banners.
// gpt.js is loaded once in pages/_app.js. Hidden for paid plans.
//
// Only on screens >= 1024px (lg), where the sidebar is a real side column; below that the sidebar
// stacks under the content and a 600px-tall ad would be a wall. The 600px box is reserved in the
// server HTML (CSS only) so nothing moves when the ad arrives; it collapses if AdX returns nothing.
// The GAM ad unit /300x600 must list 300x600.
import { useEffect, useRef, useState, useId } from 'react'
import { useAuth } from '../context/AuthContext'

const PAID_PLANS = ['starter', 'pro', 'agency', 'enterprise']

const AD_UNIT = '/23028515350/300x600'
const SIZES = [[300, 600]]
const MIN_WIDTH = 1024 // keep in sync with the lg: classes below

export default function SidebarAd({ className = '' }) {
  const { user, loading } = useAuth()
  const isPaid = user && PAID_PLANS.includes(user.plan)
  const [collapsed, setCollapsed] = useState(false)
  const slotRef = useRef(null)
  const divId = `gpt-side-${useId().replace(/:/g, '')}`

  useEffect(() => {
    if (loading || isPaid) return
    if (typeof window === 'undefined' || window.innerWidth < MIN_WIDTH) return
    let onRendered = null

    window.googletag = window.googletag || { cmd: [] }
    window.googletag.cmd.push(() => {
      try {
        const slot = window.googletag.defineSlot(AD_UNIT, SIZES, divId)
        if (!slot) return
        slot.addService(window.googletag.pubads())
        slot.setTargeting('pos', 'sidebar')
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

  if (isPaid || collapsed) return null
  return (
    <div
      role="group"
      aria-label="Advertisement"
      className={`hidden lg:flex justify-center min-h-[600px] ${className}`.trim()}
    >
      <div id={divId} style={{ width: 300 }} />
    </div>
  )
}
