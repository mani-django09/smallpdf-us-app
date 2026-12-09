// Run `fn` once, on the visitor's first interaction (scroll, touch, click, key, mouse move)
// or after `fallbackMs`, whichever comes first. Used to keep third-party scripts (Google Ad
// Manager, Google Analytics) off the main thread while the page loads: together they cost
// ~2 s of main-thread work on a mid-range phone, which is what made Total Blocking Time red.
// Visitors who never interact still get both scripts after the fallback.
export function afterInteraction(fn, fallbackMs = 10000) {
  if (typeof window === 'undefined') return () => {}
  let done = false
  const events = ['scroll', 'touchstart', 'pointerdown', 'keydown', 'mousemove']
  const run = () => {
    if (done) return
    done = true
    events.forEach((e) => window.removeEventListener(e, run))
    clearTimeout(timer)
    // let the interaction itself finish painting before the heavy script starts
    if ('requestIdleCallback' in window) window.requestIdleCallback(fn, { timeout: 1000 })
    else setTimeout(fn, 50)
  }
  events.forEach((e) => window.addEventListener(e, run, { passive: true, once: true }))
  const timer = setTimeout(run, fallbackMs)
  return () => {
    done = true
    events.forEach((e) => window.removeEventListener(e, run))
    clearTimeout(timer)
  }
}
