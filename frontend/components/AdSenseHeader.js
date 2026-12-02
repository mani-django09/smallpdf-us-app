// AdSense header ad (slot smallpdf_header). The adsbygoogle.js loader is in pages/_document.js.
// Hidden for paid plans.
import { useEffect, useRef } from 'react'
import { useAuth } from '../context/AuthContext'

const PAID_PLANS = ['starter', 'pro', 'agency', 'enterprise']
const HEADER_AD_HEIGHT = 280

export default function AdSenseHeader({ className = '' }) {
  const { user } = useAuth()
  const isPaid = user && PAID_PLANS.includes(user.plan)
  const pushed = useRef(false)

  useEffect(() => {
    if (isPaid || pushed.current) return
    pushed.current = true
    try { (window.adsbygoogle = window.adsbygoogle || []).push({}) } catch (e) { /* blocked */ }
  }, [isPaid])

  if (isPaid) return null
  // Fixed-size slot (AdSense "exact size" responsive code: no data-ad-format,
  // explicit CSS width/height). With data-ad-format="auto" the ad filled in
  // ~7 s after load at 375 px tall on phones / 280 px on desktop and pushed the
  // whole page down (CLS 0.91 on mobile). Reserving the box up front keeps the
  // ad at the top but stops the page from jumping. 280 px fits 336×280 / 300×250.
  return (
    <div className={className}>
      <ins
        className="adsbygoogle"
        style={{ display: 'inline-block', width: '100%', height: HEADER_AD_HEIGHT }}
        data-ad-client="ca-pub-6913093595582462"
        data-ad-slot="8004544994"
      />
    </div>
  )
}
