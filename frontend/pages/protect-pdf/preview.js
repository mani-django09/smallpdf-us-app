// pages/protect-pdf/preview.js — set password, encrypt, then send to /download.
import { useState, useEffect, useRef } from "react"
import { protectPdfStore } from "./index"
import { useLocalizedRouter } from "../../lib/useLocalizedRouter"
import Layout from "../../components/Layout"
import SEOHead from "../../components/SEOHead"
import HeaderAd from "../../components/HeaderAd"
import PromoBanner from "../../components/PromoBanner"
import PrivacyNotice from "../../components/PrivacyNotice"
import { useTranslations } from "../../lib/i18n"
import { getPageMessages } from '../../lib/i18nLoader'
import { useAuth } from "../../context/AuthContext"
import { getApiUrl } from "../../lib/getApiUrl"
import { usePdfThumbnail } from "../../hooks/usePdfThumbnail"
import { Lock, ArrowLeft, FileText, Eye, EyeOff } from "lucide-react"
import useDailyLimit from '../../hooks/useDailyLimit'
import { goToDownload } from "../../lib/fullPageNav"
import { postWithProgress } from "../../lib/postWithProgress"

function strength(pw) {
  let s = 0
  if (pw.length >= 6) s++
  if (pw.length >= 10) s++
  if (/[A-Z]/.test(pw) && /[a-z]/.test(pw)) s++
  if (/\d/.test(pw)) s++
  if (/[^A-Za-z0-9]/.test(pw)) s++
  return Math.min(s, 3) // 0..3
}

export default function ProtectPreview() {
  const router = useLocalizedRouter()
  const { handleDailyLimitError, DailyLimitGate } = useDailyLimit()
  const { t } = useTranslations()
  const { authFetch } = useAuth()
  const { ready: pdfReady, generateThumbnail } = usePdfThumbnail()

  const [meta, setMeta] = useState(null)
  const [thumb, setThumb] = useState(null)
  const [pageCount, setPageCount] = useState(0)
  const [password, setPassword] = useState("")
  const [confirm, setConfirm] = useState("")
  const [show, setShow] = useState(false)
  const [processing, setProcessing] = useState(false)
  const [progress, setProgress] = useState(0)
  const [stage, setStage] = useState("")
  const [error, setError] = useState("")

  const routerRef = useRef(router)
  useEffect(() => { routerRef.current = router })

  useEffect(() => {
    if (protectPdfStore.file) setMeta({ name: protectPdfStore.name, size: protectPdfStore.size })
    else routerRef.current.push("/protect-pdf")
  }, [])

  useEffect(() => {
    let cancelled = false
    if (protectPdfStore.file && pdfReady) {
      ;(async () => {
        const { thumbnail, pageCount } = await generateThumbnail(protectPdfStore.file, 0.9)
        if (!cancelled) { setThumb(thumbnail); setPageCount(pageCount) }
      })()
    }
    return () => { cancelled = true }
  }, [pdfReady, generateThumbnail])

  const handleProtect = async () => {
    if (!protectPdfStore.file) return
    if (!password) { setError(t("protectPdf.errorNoPassword")); return }
    if (password !== confirm) { setError(t("protectPdf.errorMismatch")); return }
    setProcessing(true); setError(""); setProgress(0)

    const stages = [
      { p: 25, s: t("protectPdf.preview.stageUploading"), d: 350 },
      { p: 60, s: t("protectPdf.preview.stageProcessing"), d: 500 },
      { p: 88, s: t("protectPdf.preview.stageFinalizing"), d: 350 },
    ]
    setStage(t("protectPdf.preview.stagePreparing"))
    let i = 0
    const tick = () => { if (i < stages.length) { setStage(stages[i].s); const d = stages[i].d; i++; setTimeout(tick, d) } }
    tick()

    try {
      const fd = new FormData()
      const files = protectPdfStore.files?.length ? protectPdfStore.files : [protectPdfStore.file]
      const multi = files.length > 1
      files.forEach((f) => fd.append(multi ? "files" : "file", f, f.name))
      fd.append("password", password)
      const resp = await postWithProgress(`${getApiUrl()}/api/protect-pdf${multi ? "-batch" : ""}`, { method: "POST", body: fd }, setProgress)
      const data = await resp.json()
      if (handleDailyLimitError(resp.status, data)) { setProcessing(false); setProgress(0); return }  // daily-limit upgrade modal
      if (!resp.ok || !data.success) {
        if (data.error === "PASSWORD_PROTECTED") throw new Error(t("toolErrors.alreadyLocked", { name: data.fileName || protectPdfStore.name }))
        if (data.error === "CORRUPT_PDF") throw new Error(t("toolErrors.corrupt", { name: data.fileName || protectPdfStore.name }))
        throw new Error(t("protectPdf.errorGeneric"))
      }

      setProgress(100); setStage(t("protectPdf.preview.stageComplete"))
      const absoluteUrl = data.downloadUrl.startsWith("http") ? data.downloadUrl : `${getApiUrl()}${data.downloadUrl}`
      sessionStorage.setItem("protectResult", JSON.stringify({ downloadUrl: absoluteUrl, convertedName: data.convertedName, fileCount: data.fileCount || 1, pageCount: pageCount }))
      setTimeout(() => goToDownload(router, "/protect-pdf/download"), 400)
    } catch (e) {
      setError(e.message || t("protectPdf.errorGeneric"))
      setProcessing(false); setProgress(0); setStage("")
    }
  }

  if (!meta) {
    return (
      <Layout>
      <div data-homelook-wrap className="min-h-full bg-[#F7F5F0] text-[#14130F]" style={{ fontFamily: "'Sora','Instrument Sans',system-ui,sans-serif" }}>
        <SEOHead title={t("protectPdf.preview.pageTitle")} description="Password-protect your PDF." noIndex={true} />
        <div className="min-h-screen flex items-center justify-center bg-[#F7F5F0]"><div className="w-10 h-10 border-3 border-slate-200 border-t-emerald-600 rounded-full animate-spin" /></div>
            </div>
    </Layout>
    )
  }

  const sLevel = strength(password)
  const sLabels = [t("protectPdf.strengthWeak"), t("protectPdf.strengthWeak"), t("protectPdf.strengthMedium"), t("protectPdf.strengthStrong")]
  const sColors = ["bg-[#D6293E]", "bg-[#D6293E]", "bg-amber-400", "bg-[#0F8F4F]"]

  return (
    <Layout title={t("protectPdf.preview.pageTitle")} description={t("protectPdf.heroSubtitle")}>
      <div data-homelook-wrap className="min-h-full bg-[#F7F5F0] text-[#14130F]" style={{ fontFamily: "'Sora','Instrument Sans',system-ui,sans-serif" }}>
      <SEOHead title={t("protectPdf.preview.pageTitle")} description="Password-protect your PDF and download." noIndex={true} />

      <div className="bg-[#F7F5F0] border-b border-slate-200">
        <div className="max-w-5xl mx-auto px-4 py-5">
          <button onClick={() => router.push("/protect-pdf")} className="mb-3 flex items-center gap-1.5 text-slate-600 hover:text-[#14130F] text-xs font-medium">
            <ArrowLeft className="w-3.5 h-3.5" /><span>{t("protectPdf.preview.changeFile")}</span>
          </button>
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 bg-white border border-slate-200 rounded-lg flex items-center justify-center"><Lock className="w-5 h-5 text-[#14130F]" /></div>
            <div>
              <h1 className="text-lg sm:text-xl font-extrabold tracking-tight text-[#14130F]">{t("protectPdf.preview.heading")}</h1>
              <p className="text-xs text-slate-600">{t("protectPdf.preview.subheading")}</p>
            </div>
          </div>
        </div>
      </div>

      <div className="bg-[#F7F5F0] px-4 pt-5"><div className="max-w-5xl mx-auto"><HeaderAd /></div></div>

      <div className="bg-[#F7F5F0] min-h-screen py-6 px-4">
        <div className="max-w-5xl mx-auto grid grid-cols-1 lg:grid-cols-10 gap-5">
          <div className="lg:col-span-6">
            <div className="bg-white rounded-xl shadow-sm border border-slate-200 p-5">
              {!processing ? (
                <div className="grid sm:grid-cols-2 gap-6">
                  {/* Preview */}
                  <div className="flex flex-col items-center">
                    <div className="w-full aspect-[3/4] max-w-xs bg-slate-100 rounded-xl border border-slate-200 flex items-center justify-center overflow-hidden relative">
                      {thumb ? <img src={thumb} alt="preview" className="max-h-full max-w-full shadow-md" /> : <div className="text-slate-400 flex flex-col items-center gap-2"><FileText className="w-10 h-10" /><span className="text-xs">{t("protectPdf.loadingPreview")}</span></div>}
                      <div className="absolute inset-0 flex items-center justify-center bg-[#14130F]/10"><div className="w-12 h-12 bg-[#14130F]/90 rounded-full flex items-center justify-center shadow-lg"><Lock className="w-6 h-6 text-white" /></div></div>
                    </div>
                    <p className="text-xs text-slate-500 mt-2 truncate max-w-xs">{meta.name}{protectPdfStore.files?.length > 1 && ` +${protectPdfStore.files.length - 1}`}{pageCount > 0 && ` · ${pageCount} ${pageCount > 1 ? t("protectPdf.pagesWord") : t("protectPdf.pageWord")}`}</p>
                  </div>
                  {/* Password form */}
                  <div>
                    <h3 className="font-bold text-[#14130F] mb-1">{t("protectPdf.setPassword")}</h3>
                    <p className="text-sm text-slate-500 mb-4">{t("protectPdf.setPasswordHint")}</p>

                    <label className="block text-xs font-medium text-slate-600 mb-1">{t("protectPdf.passwordLabel")}</label>
                    <div className="relative mb-3">
                      <input type={show ? "text" : "password"} value={password} onChange={(e) => setPassword(e.target.value)} placeholder={t("protectPdf.passwordPlaceholder")}
                        className="w-full border border-slate-300 rounded-lg px-3 py-2.5 pr-10 text-sm focus:border-[#0F8F4F] focus:ring-1 focus:ring-[#0F8F4F] outline-none" />
                      <button type="button" onClick={() => setShow(!show)} className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600">
                        {show ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>

                    {password && (
                      <div className="mb-3">
                        <div className="flex gap-1 mb-1">
                          {[0, 1, 2].map((i) => (<div key={i} className={`h-1.5 flex-1 rounded-full ${i <= sLevel - 1 ? sColors[sLevel] : "bg-slate-200"}`} />))}
                        </div>
                        <span className="text-xs text-slate-500">{sLabels[sLevel]}</span>
                      </div>
                    )}

                    <label className="block text-xs font-medium text-slate-600 mb-1">{t("protectPdf.confirmLabel")}</label>
                    <input type={show ? "text" : "password"} value={confirm} onChange={(e) => setConfirm(e.target.value)} placeholder={t("protectPdf.confirmPlaceholder")}
                      className="w-full border border-slate-300 rounded-lg px-3 py-2.5 text-sm focus:border-[#0F8F4F] focus:ring-1 focus:ring-[#0F8F4F] outline-none mb-4" />

                    <button onClick={handleProtect} className="w-full bg-gradient-to-r from-[#14130F] to-[#14130F] text-white py-3.5 rounded-full font-bold hover:from-[#2B5BFF] hover:to-[#2B5BFF] transition-all shadow-lg flex items-center justify-center gap-2">
                      <Lock className="w-4 h-4" /> {t("protectPdf.protectButton")}
                    </button>
                    {error && <p className="mt-3 text-sm text-[#D6293E] font-medium">{error}</p>}
                  </div>
                </div>
              ) : (
                <div className="py-8 text-center">
                  <div className="w-14 h-14 mx-auto mb-4 border-4 border-slate-200 border-t-emerald-600 rounded-full animate-spin" />
                  <p className="font-bold text-[#14130F] mb-1">{stage}</p>
                  <p className="text-sm text-slate-600 mb-4">{progress}{t("protectPdf.preview.percentComplete")}</p>
                  <div className="max-w-xs mx-auto bg-slate-100 rounded-full h-2 overflow-hidden"><div className="bg-gradient-to-r from-[#14130F] to-[#14130F] h-full rounded-full transition-all duration-300" style={{ width: `${progress}%` }} /></div>
                </div>
              )}
            </div>
            {!processing && <PrivacyNotice variant="inline" className="mt-4" />}
          </div>

          <div className="lg:col-span-4 space-y-4">
            <div className="hidden lg:block bg-white rounded-xl p-3 shadow-sm border border-slate-200">
              <PromoBanner slot={0} />
            </div>

            <div className="hidden lg:block bg-white rounded-xl p-3 shadow-sm border border-slate-200">
              <PromoBanner slot={1} />
            </div>

          </div>
        </div>
      </div>
      {DailyLimitGate}
          </div>
    </Layout>
  )
}

export async function getStaticProps({ locale }) {
  return {
    props: { messages: getPageMessages(locale, ["protectPdf"]) },
    revalidate: 86400,
  }
}
