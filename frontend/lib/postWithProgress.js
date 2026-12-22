import { finishRequest } from './conversionReceipt'
import { getClientId } from "../context/AuthContext"

function ownApi(url) {
  try {
    const u = new URL(url, window.location.href)
    if (!u.pathname.startsWith("/api/")) return false
    if (u.origin === window.location.origin) return true
    return window.location.hostname === "localhost" || window.location.hostname === "127.0.0.1"
  } catch {
    return false
  }
}

function parseHeaders(raw) {
  const h = new Headers()
  for (const line of (raw || "").trim().split(/[\r\n]+/)) {
    const i = line.indexOf(":")
    if (i > 0) { try { h.append(line.slice(0, i).trim(), line.slice(i + 1).trim()) } catch {} }
  }
  return h
}

// Upload and response bytes come from XHR. Conversion progress comes only
// from the server. If streaming is unavailable the POST still works normally.
export function postWithProgress(url, init = {}, onProgress = () => {}) {
  return new Promise((resolve, reject) => {
    const started = performance.now()
    const xhr = new XMLHttpRequest()
    let eventsUrl
    if (ownApi(url) && window.EventSource && window.crypto?.getRandomValues) {
      const id = Array.from(crypto.getRandomValues(new Uint8Array(16)), b => b.toString(16).padStart(2, '0')).join('')
      const endpoint = new URL(url, window.location.href)
      endpoint.searchParams.set('progressId', id)
      url = endpoint.href
      eventsUrl = new URL('/api/tool-progress/' + id, endpoint).href
    }
    xhr.open(init.method || "POST", url)
    xhr.responseType = "blob"

    const headers = new Headers(init.headers || undefined)
    if (ownApi(url)) {
      try {
        const cid = getClientId()
        if (cid && !headers.has("X-Client-Id")) headers.set("X-Client-Id", cid)
        const token = localStorage.getItem("auth_token")
        if (token && !headers.has("Authorization")) headers.set("Authorization", `Bearer ${token}`)
      } catch {}
    }
    headers.forEach((v, k) => xhr.setRequestHeader(k, v))

    let stream, subscribe, receiving = false, queued = false, cancelMessage
    const cancel = message => {
      if (!queued) return
      cancelMessage = message
      xhr.abort()
    }
    const abort = () => xhr.abort()
    const closeStream = () => {
      queued = false
      clearTimeout(subscribe)
      stream?.close()
      stream = null
    }
    const stop = () => {
      closeStream()
      init.signal?.removeEventListener('abort', abort)
    }
    function bytes(phase, e) {
      onProgress({ phase, loaded: e.loaded, total: e.lengthComputable ? e.total : null })
    }
    xhr.upload.onprogress = e => bytes('upload', e)
    xhr.upload.onload = () => {
      onProgress({ phase: 'processing' })
      // Skip a second connection for short jobs. This delay never drives UI.
      if (!eventsUrl) return
      subscribe = setTimeout(() => {
        try {
          stream = new EventSource(eventsUrl)
          stream.addEventListener('finished', closeStream)
          stream.onmessage = e => {
            if (!stream || receiving) return
            try {
              const event = JSON.parse(e.data)
              queued = event.phase === 'queued'
              onProgress(queued ? { ...event, cancel } : event)
            } catch {}
          }
          stream.onerror = () => {
            if (!stream || receiving) return
            closeStream()
            onProgress({ phase: 'processing' })
          }
        } catch { closeStream() }
      }, 350)
    }
    xhr.onprogress = e => {
      receiving = true
      closeStream()
      if (xhr.status >= 200 && xhr.status < 300) bytes('receiving', e)
    }

    xhr.onload = async () => {
      stop()
      const status = xhr.status
      if (status >= 200 && status < 300 && !init.repeat) {
        let timing
        try {
          if (xhr.response?.size < 512000) timing = JSON.parse(await xhr.response.text()).timing
        } catch { /* binary result */ }
        finishRequest(url, init.body, started, timing)
      }
      const noBody = status === 204 || status === 205 || status === 304
      try {
        resolve(new Response(noBody ? null : xhr.response, {
          status, statusText: xhr.statusText, headers: parseHeaders(xhr.getAllResponseHeaders()),
        }))
      } catch (e) {
        reject(new TypeError("Failed to fetch"))
      }
    }
    // .network: pages show their "check your connection" message for this
    xhr.onerror = () => { stop(); const e = new TypeError("Failed to fetch"); e.network = true; reject(e) }
    xhr.ontimeout = xhr.onerror
    xhr.onabort = () => { stop(); reject(new DOMException(cancelMessage || "The user aborted a request.", "AbortError")) }
    if (init.signal?.aborted) {
      reject(new DOMException("The user aborted a request.", "AbortError"))
      return
    }
    init.signal?.addEventListener('abort', abort, { once: true })
    onProgress({ phase: 'upload', loaded: 0 })
    try { xhr.send(init.body) } catch (error) { stop(); reject(error) }
  })
}
