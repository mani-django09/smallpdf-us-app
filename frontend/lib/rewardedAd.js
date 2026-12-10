// Google Ad Manager rewarded ad for the daily-limit popup ("watch an ad, get 1 more conversion").
// gpt.js and enableServices() are set up in pages/_app.js; this only defines a REWARDED
// out-of-page slot when the visitor clicks the button, and reports how it ended.
//
//   const result = await showRewardedAd({ onShown })
//   result: 'granted' (watched to the end) | 'closed' (closed early) | 'nofill' | 'unsupported'
//
// The ad unit must exist in GAM: Inventory → Ad units → "Rewarded" under network 23028515350.

export const REWARDED_AD_UNIT = '/23028515350/Rewarded'
const NO_FILL_TIMEOUT_MS = 12000

function ensureGpt() {
  window.googletag = window.googletag || { cmd: [] }
  if (!document.getElementById('gpt-js')) {
    const s = document.createElement('script')
    s.id = 'gpt-js'
    s.async = true
    s.src = 'https://securepubads.g.doubleclick.net/tag/js/gpt.js'
    document.head.appendChild(s)
  }
}

export function showRewardedAd({ onShown } = {}) {
  return new Promise((resolve) => {
    if (typeof window === 'undefined') return resolve('unsupported')
    ensureGpt()
    let slot = null
    let done = false
    let shown = false
    let granted = false

    const finish = (result) => {
      if (done) return
      done = true
      clearTimeout(timer)
      try { if (slot) window.googletag.destroySlots([slot]) } catch { /* ignore */ }
      resolve(result)
    }
    // No ad within the timeout (no bid, gpt.js blocked by an ad blocker, ...)
    const timer = setTimeout(() => { if (!shown) finish('nofill') }, NO_FILL_TIMEOUT_MS)

    window.googletag.cmd.push(() => {
      try {
        const g = window.googletag
        slot = g.defineOutOfPageSlot(REWARDED_AD_UNIT, g.enums.OutOfPageFormat.REWARDED)
        if (!slot) return finish('unsupported')   // page/browser not eligible for rewarded
        slot.addService(g.pubads())
        const pubads = g.pubads()
        pubads.addEventListener('rewardedSlotReady', (e) => {
          if (done || e.slot !== slot) return
          shown = true
          clearTimeout(timer)
          if (onShown) onShown()
          e.makeRewardedVisible()
        })
        pubads.addEventListener('rewardedSlotGranted', (e) => {
          if (e.slot === slot) granted = true
        })
        pubads.addEventListener('rewardedSlotClosed', (e) => {
          if (e.slot === slot) finish(granted ? 'granted' : 'closed')
        })
        pubads.addEventListener('slotRenderEnded', (e) => {
          if (e.slot === slot && e.isEmpty) finish('nofill')
        })
        g.display(slot)
      } catch {
        finish('unsupported')
      }
    })
  })
}
