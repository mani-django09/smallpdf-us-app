import { useKoreanCopy } from '../lib/i18n'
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
import { useDisplayAd } from '../hooks/useDisplayAd'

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
  const ui = useKoreanCopy()
  const { divId, paid, collapsed } = useDisplayAd('header', AD_UNIT, sizesForWindow)
  if (paid) return null
  const reserve = collapsed ? '' : 'min-h-[50px] md:min-h-[90px] min-[1000px]:min-h-[250px]'
  return (
    <div
      role="group"
      hidden={collapsed}
      aria-label={ui("Advertisement")}
      className={`${className} ${reserve} max-w-full min-[1000px]:max-w-none min-[1000px]:w-[970px] min-[1000px]:mx-[calc((100%_-_970px)/2)]`.trim()}
      style={{ display: collapsed ? 'none' : 'flex', justifyContent: 'center', alignItems: 'center', overflow: 'hidden' }}
    >
      <div id={divId} />
    </div>
  )
}
