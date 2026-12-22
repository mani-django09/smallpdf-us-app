import { useKoreanCopy } from '../../lib/i18n'
// Phone side of "Upload from phone" (components/PhoneUploadButton.js).
// Opened by scanning the QR on the computer: pick photos here, they appear there.
// Deliberately light: no Layout, no ads, works on slow mobile data.
import { useEffect, useRef, useState } from "react"
import Head from "next/head"
import { useRouter } from "next/router"
import { Camera, ImagePlus, CheckCircle2, Loader2, AlertCircle, Monitor } from "lucide-react"
import { useTranslations } from "@/lib/i18n"
import { getPageMessages } from "../../lib/i18nLoader"
import { getApiUrl } from "../../lib/getApiUrl"

const TOKEN_RE = /^[0-9a-zA-Z]{12}$/

export default function PhoneSend() {
  const ui = useKoreanCopy()
  const { t } = useTranslations()
  const router = useRouter()
  const token = String(router.query.token || "")
  const [state, setState] = useState("checking") // checking | ready | uploading | sent | expired
  const [progress, setProgress] = useState(0)
  const [error, setError] = useState("")
  const [sentCount, setSentCount] = useState(0)
  const [limits, setLimits] = useState({ maxFiles: 10, maxBytes: 25 * 1024 * 1024 })
  const pickRef = useRef(null)
  const camRef = useRef(null)

  useEffect(() => {
    if (!router.isReady) return
    if (!TOKEN_RE.test(token)) { setState("expired"); return }
    fetch(`${getApiUrl()}/api/handoff/${token}`, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : Promise.reject(r.status)))
      .then((d) => { setLimits({ maxFiles: d.maxFiles, maxBytes: d.maxBytes }); setState("ready") })
      .catch(() => setState("expired"))
  }, [router.isReady, token])

  const send = (list) => {
    const files = Array.from(list || [])
    if (!files.length) return
    setError("")
    if (files.length > limits.maxFiles) { setError(t("phoneUpload.errTooMany").replace("{max}", limits.maxFiles)); return }
    if (files.some((f) => f.size > limits.maxBytes)) { setError(t("phoneUpload.errTooBig").replace("{mb}", Math.round(limits.maxBytes / 1048576))); return }

    const fd = new FormData()
    files.forEach((f) => fd.append("files", f, f.name))
    const xhr = new XMLHttpRequest()
    xhr.open("POST", `${getApiUrl()}/api/handoff/${token}/upload`)
    xhr.upload.onprogress = (e) => { if (e.lengthComputable) setProgress(Math.round((e.loaded / e.total) * 100)) }
    xhr.onload = () => {
      let body = {}
      try { body = JSON.parse(xhr.responseText) } catch {}
      if (xhr.status === 200) { setSentCount((c) => c + body.received); setState("sent"); return }
      if (xhr.status === 404) { setState("expired"); return }
      const map = { tooBig: "errTooBig", tooMany: "errTooMany", badType: "errBadType" }
      setError(t(`phoneUpload.${map[body.error] || "errFailed"}`)
        .replace("{max}", limits.maxFiles).replace("{mb}", Math.round(limits.maxBytes / 1048576)))
      setState("ready")
    }
    xhr.onerror = () => { setError(t("phoneUpload.errFailed")); setState("ready") }
    setProgress(0)
    setState("uploading")
    xhr.send(fd)
  }

  const onPick = (e) => { send(e.target.files); e.target.value = "" }

  return (
    <>
      <Head>
        <title>{`${t("phoneUpload.phoneTitle")} | SmallPDF.us`}</title>
        <meta name="robots" content="noindex, nofollow" />
        <meta name="referrer" content="no-referrer" />
      </Head>
      <div className="min-h-screen bg-[#F7F5F0] text-[#14130F] px-5 py-8" style={{ fontFamily: "'Sora','Instrument Sans',system-ui,sans-serif" }}>
        <div className="max-w-sm mx-auto">
          <p className="text-lg font-extrabold mb-8">Small<span className="text-[#2B5BFF]">PDF</span>.us</p>

          {state === "checking" && (
            <div className="flex justify-center py-16"><Loader2 className="w-8 h-8 animate-spin text-slate-400" /></div>
          )}

          {state === "expired" && (
            <div className="bg-white rounded-[28px] border border-[#14130F]/15 p-6 text-center">
              <AlertCircle className="w-10 h-10 mx-auto mb-3 text-[#D6293E]" />
              <h1 className="text-xl font-bold mb-2">{t("phoneUpload.expiredTitle")}</h1>
              <p className="text-sm text-slate-600">{t("phoneUpload.expiredPhone")}</p>
            </div>
          )}

          {(state === "ready" || state === "uploading") && (
            <div className="bg-white rounded-[28px] border border-[#14130F]/15 p-6">
              <h1 className="text-2xl font-bold mb-2">{t("phoneUpload.phoneTitle")}</h1>
              <p className="text-sm text-slate-600 mb-6">{t("phoneUpload.phoneSubtitle")}</p>

              {state === "uploading" ? (
                <div className="py-4">
                  <p className="text-sm font-semibold mb-2">{t("phoneUpload.uploading")} {progress}%</p>
                  <div className="h-3 rounded-full bg-[#F7F5F0] overflow-hidden">
                    <div className="h-full bg-[#14130F] transition-all" style={{ width: `${progress}%` }} />
                  </div>
                </div>
              ) : (
                <div className="space-y-3">
                  <button type="button" onClick={() => pickRef.current?.click()} className="w-full flex items-center justify-center gap-2 bg-[#14130F] text-white py-4 rounded-2xl font-bold text-base active:bg-[#2B5BFF]">
                    <ImagePlus className="w-5 h-5" /> {t("phoneUpload.choose")}
                  </button>
                  <button type="button" onClick={() => camRef.current?.click()} className="w-full flex items-center justify-center gap-2 bg-white text-[#14130F] border border-[#14130F]/20 py-4 rounded-2xl font-bold text-base">
                    <Camera className="w-5 h-5" /> {t("phoneUpload.takePhoto")}
                  </button>
                  <input ref={pickRef} type="file" accept="image/*" multiple onChange={onPick} className="hidden" />
                  <input ref={camRef} type="file" accept="image/*" capture="environment" onChange={onPick} className="hidden" />
                </div>
              )}

              {error && (
                <div className="mt-4 bg-[#FFDCDC] rounded-xl p-3 flex gap-2 text-sm text-[#D6293E] font-medium">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" /> {ui(error, 'Request failed')}
                </div>
              )}
            </div>
          )}

          {state === "sent" && (
            <div className="bg-white rounded-[28px] border border-[#14130F]/15 p-6 text-center">
              <CheckCircle2 className="w-12 h-12 mx-auto mb-3 text-[#0F8F4F]" />
              <h1 className="text-xl font-bold mb-2">{t("phoneUpload.sentTitle").replace("{count}", sentCount)}</h1>
              <p className="text-sm text-slate-600 mb-6 flex items-center justify-center gap-2">
                <Monitor className="w-4 h-4" /> {t("phoneUpload.sentHint")}
              </p>
            </div>
          )}

          <p className="mt-6 text-xs text-slate-500 text-center">{t("phoneUpload.privacy")}</p>
        </div>
      </div>
    </>
  )
}

export async function getServerSideProps({ locale, res }) {
  res.setHeader("Cache-Control", "private, no-store")
  return { props: { messages: getPageMessages(locale, []) } }
}
