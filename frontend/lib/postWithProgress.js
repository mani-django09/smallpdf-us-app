// fetch() replacement for tool uploads that drives a REAL progress bar.
//
// The old bars were timers: they reached 90% within ~2.5 s whatever happened
// and then sat there until the server answered, so every slow upload or
// conversion looked "stuck at 90%". Here:
//   0-45%   = bytes actually uploaded (fetch can't report this; XHR can)
//   45-95%  = server working: keeps moving, slowing down over time, at a pace
//             set by the file size (and `slow` for heavy tools), never frozen
//   100%    = the page sets it when the answer arrives
//
// Same call shape as fetch(url, init) and resolves to a real Response, so the
// page's .ok / .status / .json() / .blob() code is unchanged. XHR bypasses the
// global fetch wrapper in AuthContext, so the login token and browser id are
// attached here.
import { getClientId } from "../context/AuthContext"

const UPLOAD_SHARE = 45
const CAP = 95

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

function bodyBytes(body) {
  let n = 0
  try {
    if (body && typeof body.entries === "function") {
      for (const [, v] of body.entries()) n += v && typeof v.size === "number" ? v.size : String(v).length
    }
  } catch {}
  return n
}

function parseHeaders(raw) {
  const h = new Headers()
  for (const line of (raw || "").trim().split(/[\r\n]+/)) {
    const i = line.indexOf(":")
    if (i > 0) { try { h.append(line.slice(0, i).trim(), line.slice(i + 1).trim()) } catch {} }
  }
  return h
}

/**
 * @param {string} url
 * @param {RequestInit} init    method (default POST), headers, body, signal
 * @param {(pct:number)=>void} onProgress  usually the page's setProgress
 * @param {{ slow?: number }} [opts]  slow: multiplies the expected server time
 *        (compress-pdf, OCR and the office conversions run longer)
 */
export function postWithProgress(url, init = {}, onProgress = () => {}, opts = {}) {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest()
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

    let shown = 0
    const show = (p) => {
      p = Math.min(CAP, Math.round(p))
      if (p > shown) { shown = p; onProgress(p) }
    }

    // Server phase: p = 45 + 50 * (1 - e^(-t/tau)). At t = tau the bar is at
    // ~77%, at 2*tau ~88%, at 3*tau ~92%; it always keeps creeping.
    const mb = bodyBytes(init.body) / (1024 * 1024)
    const tau = Math.min(60000, Math.max(2500, 2500 + mb * 1500) * (opts.slow || 1))
    let creep = null
    const startServerPhase = () => {
      if (creep) return
      const t0 = Date.now()
      show(UPLOAD_SHARE)
      creep = setInterval(() => {
        show(UPLOAD_SHARE + (CAP - UPLOAD_SHARE) * (1 - Math.exp(-(Date.now() - t0) / tau)))
      }, 300)
    }
    const stop = () => { if (creep) clearInterval(creep); creep = null }

    xhr.upload.onprogress = (e) => { if (e.lengthComputable && e.total > 0) show((e.loaded / e.total) * UPLOAD_SHARE) }
    xhr.upload.onload = startServerPhase
    // Some browsers skip upload events for small bodies: start on first response bytes then.
    xhr.onreadystatechange = () => { if (xhr.readyState >= 2) startServerPhase() }

    xhr.onload = () => {
      stop()
      const status = xhr.status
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
    xhr.onabort = () => { stop(); reject(new DOMException("The user aborted a request.", "AbortError")) }
    if (init.signal) {
      if (init.signal.aborted) { xhr.abort(); return }
      init.signal.addEventListener("abort", () => xhr.abort(), { once: true })
    }
    // Small files: if no upload event fires at all, still move the bar.
    setTimeout(() => { if (!creep && xhr.readyState === 1 && shown === 0) show(5) }, 400)
    xhr.send(init.body)
  })
}
