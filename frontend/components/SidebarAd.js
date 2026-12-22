import { useKoreanCopy } from '../lib/i18n'
// Sidebar ad: one Google Ad Manager (AdX) 300x600 "half page" served through GPT, network /23028515350.
// Sits at the top of the download-page sidebars, above the PromoBanner house banners.
// gpt.js is loaded once in pages/_app.js. Hidden for paid plans.
//
// Only on screens >= 1024px (lg), where the sidebar is a real side column; below that the sidebar
// stacks under the content and a 600px-tall ad would be a wall. The 600px box is reserved in the
// server HTML (CSS only) so nothing moves when the ad arrives; it collapses if AdX returns nothing.
// The GAM ad unit /300x600 must list 300x600.
import { useDisplayAd } from '../hooks/useDisplayAd'

const AD_UNIT = '/23028515350/300x600'
const SIZES = [[300, 600]]
const MIN_WIDTH = 1024 // keep in sync with the lg: classes below

const sizesForWindow = width => width >= MIN_WIDTH ? SIZES : null

export default function SidebarAd({ className = '' }) {
  const ui = useKoreanCopy()
  const { divId, paid, collapsed } = useDisplayAd('sidebar', AD_UNIT, sizesForWindow)
  if (paid) return null
  return (
    <div
      role="group"
      hidden={collapsed}
      aria-label={ui("Advertisement")}
      style={collapsed ? { display: 'none' } : undefined}
      className={`hidden lg:flex justify-center min-h-[600px] ${className}`.trim()}
    >
      <div id={divId} style={{ width: 300 }} />
    </div>
  )
}
