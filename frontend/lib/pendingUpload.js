// Hand files picked on one page (the homepage hero) to a tool page's own
// <input type="file">, so the tool runs its normal validation + upload flow.
//
// Every tool index page uses a plain <input type="file" onChange={...}>, so
// instead of teaching 27 pages a new API we navigate there, wait for the
// input to mount, put the files on it via DataTransfer and fire a bubbling
// "change" event, which React's onChange picks up exactly like a real pick.

function acceptsFile(accept, file) {
  if (!accept) return true
  const name = (file.name || '').toLowerCase()
  const type = (file.type || '').toLowerCase()
  return accept.split(',').map((s) => s.trim().toLowerCase()).filter(Boolean).some((a) => {
    if (a.startsWith('.')) return name.endsWith(a)
    if (a.endsWith('/*')) return type.startsWith(a.slice(0, -1))
    return type === a
  })
}

function injectInto(input, files) {
  let usable = files.filter((f) => acceptsFile(input.accept, f))
  if (!usable.length) usable = files // let the tool show its own "wrong type" message
  if (!input.multiple) usable = usable.slice(0, 1)
  const dt = new DataTransfer()
  usable.forEach((f) => dt.items.add(f))
  input.files = dt.files
  input.dispatchEvent(new Event('change', { bubbles: true }))
}

// Keep the selection in memory only. Cancel it on navigation so it cannot
// be delivered to a different tool's input.
let cancelPending
let waiting = null
const listeners = new Set()

export function subscribePending(listener) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function pendingNotice() {
  return waiting
}

function showNotice(value) {
  waiting = value
  listeners.forEach(listener => listener())
}

export async function openToolWithFiles(router, enPath, fileList) {
  cancelPending?.()
  const files = Array.from(fileList || [])
  if (!files.length || typeof window === 'undefined') return router.push(enPath)
  const target = router.href(enPath).replace(/\/$/, '')
  const onTarget = () => window.location.pathname.replace(/\/$/, '') === target
  const { events } = router
  let observer, timer
  function stopWatching() {
    observer?.disconnect()
    clearTimeout(timer)
  }
  function cancel() {
    stopWatching()
    events.off('routeChangeStart', cancel)
    if (cancelPending === cancel) {
      cancelPending = null
      showNotice(null)
    }
  }
  function retry() {
    if (!onTarget() || cancelPending !== cancel) return cancel()
    showNotice(null)
    function check() {
      if (!onTarget()) return cancel()
      const input = document.querySelector('#main-content input[type="file"]:not(:disabled)')
      if (!input) return
      stopWatching()
      try {
        injectInto(input, files)
        cancel()
      } catch {
        showNotice({ retry, cancel })
      }
    }
    observer = new MutationObserver(check)
    observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['disabled', 'type'] })
    timer = setTimeout(() => {
      stopWatching()
      showNotice({ retry, cancel })
    }, 15000)
    check()
  }
  cancelPending = cancel
  try {
    if (!await router.push(enPath) || cancelPending !== cancel || !onTarget()) return cancel()
    events.on('routeChangeStart', cancel)
    retry()
  } catch {
    cancel()
  }
}
