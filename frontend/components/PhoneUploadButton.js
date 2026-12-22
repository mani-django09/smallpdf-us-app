import { useKoreanCopy } from '../lib/i18n'
import NextImage from 'next/image'
// "Upload from phone": shows a QR code; the user scans it, picks photos on the
// phone, and they arrive in this tab as ordinary File objects (onFiles).
// Backend: backend/phoneHandoff.js. Phone page: pages/p/[token].js.
//
//   <PhoneUploadButton accept={["image/jpeg","image/png","image/webp"]} onFiles={processFiles} />
//
// Hidden on touch phones (they can just pick files directly).
import { useEffect, useRef, useState } from "react"
import { Smartphone, X, Loader2, CheckCircle2, RefreshCw } from "lucide-react"
import { useTranslations } from "@/lib/i18n"
import { getApiUrl } from "../lib/getApiUrl"

export default function PhoneUploadButton({ accept = [], onFiles, className = "" }) {
  const { t, locale } = useTranslations()
  const [show, setShow] = useState(false)
  const [isPhone, setIsPhone] = useState(true) // hidden until we know (avoids a flash on phones)

  useEffect(() => {
    const coarse = window.matchMedia && window.matchMedia("(pointer: coarse)").matches
    setIsPhone(coarse && window.innerWidth < 900)
  }, [])

  if (isPhone) return null
  return (
    <>
      <button
        type="button"
        onClick={(e) => { e.stopPropagation(); setShow(true) }}
        className={`inline-flex items-center gap-2 bg-white text-[#14130F] border border-[#14130F]/20 px-5 py-3 rounded-xl font-semibold text-sm hover:border-[#14130F] transition-all ${className}`}
      >
        <Smartphone className="w-4 h-4" />
        {t("phoneUpload.button")}
      </button>
      {show && (
        <PhoneUploadModal
          t={t}
          locale={locale}
          accept={accept}
          onClose={() => setShow(false)}
          onFiles={(files) => { setShow(false); onFiles(files) }}
        />
      )}
    </>
  )
}

function PhoneUploadModal({ t, locale, accept, onClose, onFiles }) {
  const ui = useKoreanCopy()
  const [state, setState] = useState("loading") // loading | waiting | receiving | expired | error
  const [qr, setQr] = useState("")
  const [link, setLink] = useState("")
  const [note, setNote] = useState("")
  const [attempt, setAttempt] = useState(0)
  const sessionRef = useRef(null)

  useEffect(() => {
    let stopped = false
    const ctrl = new AbortController()
    const api = getApiUrl()

    async function run() {
      setState("loading"); setNote("")
      let s
      try {
        const r = await fetch(`${api}/api/handoff`, { method: "POST", signal: ctrl.signal })
        if (!r.ok) throw new Error(String(r.status))
        s = await r.json()
      } catch (e) {
        if (!stopped) setState("error")
        return
      }
      sessionRef.current = s
      const url = `${window.location.origin}${locale && locale !== "en" ? `/${locale}` : ""}/p/${s.token}/`
      setLink(url)
      const QR = (await import("qrcode")).default
      setQr(await QR.toDataURL(url, { margin: 1, width: 240, errorCorrectionLevel: "M", color: { dark: "#14130F", light: "#FFFFFF" } }))
      if (stopped) return
      setState("waiting")

      let since = 0
      while (!stopped) {
        let data
        try {
          const r = await fetch(`${api}/api/handoff/${s.token}/status?since=${since}`, {
            signal: ctrl.signal, headers: { "X-Handoff-Secret": s.secret }, cache: "no-store",
          })
          if (r.status === 404) { setState("expired"); return }
          if (!r.ok) throw new Error(String(r.status))
          data = await r.json()
        } catch (e) {
          if (stopped) return
          await new Promise((res) => setTimeout(res, 3000)) // network blip: retry
          continue
        }
        if (data.expired) { setState("expired"); return }
        const fresh = data.files.slice(since)
        if (!fresh.length) continue
        since = data.files.length
        setState("receiving")
        const got = []
        let skipped = 0
        for (const f of fresh) {
          if (accept.length && !accept.includes(f.type)) { skipped++; continue }
          try {
            const r = await fetch(`${api}/api/handoff/${s.token}/file/${f.id}`, {
              signal: ctrl.signal, headers: { "X-Handoff-Secret": s.secret }, cache: "no-store",
            })
            if (!r.ok) throw new Error(String(r.status))
            const blob = await r.blob()
            got.push(new File([blob], f.name, { type: f.type, lastModified: Date.now() }))
          } catch (e) {
            if (stopped) return
            skipped++
          }
        }
        if (stopped) return
        if (got.length) { onFiles(got); return }
        setNote(t("phoneUpload.skipped").replace("{count}", skipped))
        setState("waiting")
      }
    }
    run()

    return () => {
      stopped = true
      ctrl.abort()
      const s = sessionRef.current
      sessionRef.current = null
      if (s) fetch(`${api}/api/handoff/${s.token}`, { method: "DELETE", headers: { "X-Handoff-Secret": s.secret }, keepalive: true }).catch(() => {})
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [attempt])

  useEffect(() => {
    const onKey = (e) => { if (e.key === "Escape") onClose() }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [onClose])

  return (
    <div
      className="fixed inset-0 z-[1000] bg-[#14130F]/60 flex items-center justify-center p-4"
      onClick={(e) => { e.stopPropagation(); onClose() }}
      role="dialog"
      aria-modal="true"
      aria-labelledby="phone-upload-title"
    >
      <div
        className="bg-white rounded-[28px] border border-[#14130F]/15 shadow-2xl w-full max-w-md p-6 relative text-[#14130F]"
        style={{ fontFamily: "'Sora','Instrument Sans',system-ui,sans-serif" }}
        onClick={(e) => e.stopPropagation()}
      >
        <button type="button" onClick={onClose} aria-label={t("phoneUpload.close")} className="absolute top-4 right-4 p-1.5 rounded-full hover:bg-[#F7F5F0]">
          <X className="w-5 h-5" />
        </button>
        <h2 id="phone-upload-title" className="text-xl font-bold mb-1 pr-8">{t("phoneUpload.title")}</h2>
        <p className="text-sm text-slate-600 mb-5">{t("phoneUpload.subtitle")}</p>

        <div className="flex flex-col items-center">
          <div className="w-[240px] h-[240px] rounded-2xl border border-[#14130F]/15 flex items-center justify-center bg-white overflow-hidden">
            {state === "waiting" && qr ? (
              <NextImage unoptimized src={qr} alt={ui("QR code")} width={240} height={240} />
            ) : state === "receiving" ? (
              <div className="flex flex-col items-center gap-2 text-sm font-semibold">
                <CheckCircle2 className="w-10 h-10 text-[#0F8F4F]" />
                {t("phoneUpload.receiving")}
              </div>
            ) : state === "expired" || state === "error" ? (
              <div className="flex flex-col items-center gap-3 px-4 text-center text-sm">
                <p>{state === "expired" ? t("phoneUpload.expired") : t("phoneUpload.error")}</p>
                <button type="button" onClick={() => setAttempt((a) => a + 1)} className="inline-flex items-center gap-2 bg-[#14130F] text-white px-4 py-2 rounded-xl font-semibold hover:bg-[#2B5BFF]">
                  <RefreshCw className="w-4 h-4" /> {t("phoneUpload.newCode")}
                </button>
              </div>
            ) : (
              <Loader2 className="w-8 h-8 animate-spin text-slate-400" />
            )}
          </div>

          {state === "waiting" && (
            <>
              <p className="mt-4 text-sm font-medium flex items-center gap-2">
                <span className="w-2 h-2 rounded-full bg-[#0F8F4F] animate-pulse" />
                {t("phoneUpload.waiting")}
              </p>
              {link && (
                <p className="mt-2 text-xs text-slate-500 text-center break-all">
                  {t("phoneUpload.orOpen")} <span className="font-mono text-[#14130F]">{link.replace(/^https?:\/\//, "")}</span>
                </p>
              )}
            </>
          )}
          {note && <p className="mt-2 text-xs text-[#D6293E] text-center">{ui(note)}</p>}
        </div>

        <ol className="mt-5 space-y-2 text-sm text-slate-700">
          {[t("phoneUpload.step1"), t("phoneUpload.step2"), t("phoneUpload.step3")].map((s, i) => (
            <li key={i} className="flex gap-3">
              <span className="w-6 h-6 shrink-0 rounded-full bg-[#C6F432] text-[#14130F] text-xs font-bold flex items-center justify-center">{i + 1}</span>
              <span>{s}</span>
            </li>
          ))}
        </ol>
        <p className="mt-4 text-xs text-slate-500">{t("phoneUpload.privacy")}</p>
      </div>
    </div>
  )
}
