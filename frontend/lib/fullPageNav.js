import { discardPreview } from './previewSelection'
import { saveReceipt } from './conversionReceipt'
import { recordConversion } from './usage.mjs'
import { bindResult } from './resultSession.mjs'
// Navigate to a tool's download page with a FULL page load instead of router.push.
//
// Why: AdSense counts one page view per document load and its vignette (full-screen)
// ads only trigger on real navigations — with client-side routing the whole
// tool → preview → download flow counted as a single page view and vignettes never
// showed. Everything the download pages need is in the URL or sessionStorage, both of
// which survive a reload.
import { localePath } from './route-translations'

export async function goToDownload(router, enPath, { freshPage = false, onReady } = {}) {
  if (typeof window === 'undefined') return router.push(enPath)
  discardPreview()
  const bound = bindResult(enPath)
  let url = localePath(bound, router.locale || 'en')
  // trailingSlash: true — add it ourselves so the browser doesn't take an extra 308 hop
  const q = url.indexOf('?')
  const path = q === -1 ? url : url.slice(0, q)
  if (!path.endsWith('/')) url = path + '/' + (q === -1 ? '' : url.slice(q))
  const memoryOnly = await saveReceipt(enPath, url)
  recordConversion()
  onReady?.(url)
  // A hard navigation would discard the in-memory replay inputs for
  // password and editing tools. Keep these in this tab only.
  if (memoryOnly && !freshPage) {
    const start = window.location.href
    let timer
    try {
      const moved = await Promise.race([
        router.push(bound),
        new Promise(resolve => { timer = setTimeout(() => resolve(false), 6000) }),
      ])
      if (moved || window.location.href !== start) return
    } catch {
      if (window.location.href !== start) return
    } finally {
      clearTimeout(timer)
    }
    // The client transition stalled. Open the already saved result, never
    // submit a second conversion or persist private replay inputs.
  }
  window.location.assign(url)
}
