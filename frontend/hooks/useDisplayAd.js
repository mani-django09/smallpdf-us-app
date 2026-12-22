import { useEffect, useId, useState } from 'react'
import { useAuth } from '../context/AuthContext'

export function useDisplayAd(position, unit, sizesForWindow) {
  const { user, loading } = useAuth()
  const paid = ['starter', 'pro', 'agency', 'enterprise'].includes(user?.plan)
  const divId = 'gpt-' + position + '-' + useId().replace(/:/g, '')
  const [sizes, setSizes] = useState(null)
  const [collapsed, setCollapsed] = useState(false)

  useEffect(() => {
    const resize = () => setSizes(sizesForWindow(window.innerWidth))
    resize()
    window.addEventListener('resize', resize)
    return () => window.removeEventListener('resize', resize)
  }, [sizesForWindow])

  useEffect(() => {
    if (loading || paid || !sizes) return
    setCollapsed(false)
    let active = true
    let slot
    const gpt = window.googletag = window.googletag || { cmd: [] }
    // Script blockers and failed requests may never emit slotRenderEnded.
    const timeout = setTimeout(() => setCollapsed(true), 8000)
    const rendered = event => {
      if (!active || event.slot !== slot) return
      clearTimeout(timeout)
      setCollapsed(Boolean(event.isEmpty))
    }
    gpt.cmd.push(() => {
      if (!active) return
      try {
        slot = gpt.defineSlot(unit, sizes, divId)
        if (!slot) return setCollapsed(true)
        slot.addService(gpt.pubads())
        slot.setTargeting('pos', position)
        gpt.pubads().addEventListener('slotRenderEnded', rendered)
        gpt.display(divId)
      } catch { setCollapsed(true) }
    })
    return () => {
      active = false
      clearTimeout(timeout)
      if (slot) {
        try {
          gpt.pubads().removeEventListener('slotRenderEnded', rendered)
          gpt.destroySlots([slot])
        } catch { /* GPT may have been removed. */ }
      }
    }
  }, [position, unit, sizes, divId, loading, paid])
  return { divId, paid, collapsed }
}
