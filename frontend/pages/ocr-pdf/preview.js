// pages/ocr-pdf/preview.js
// Preview & run OCR — shows file info + options, calls /api/ocr-pdf, navigates to download

import { useState, useEffect, useRef } from "react"
import Layout from "../../components/Layout"
import SEOHead from "../../components/SEOHead"
import { useLocalizedRouter } from "../../lib/useLocalizedRouter"
import { useAuth } from "../../context/AuthContext"
import { useTranslations } from "../../lib/i18n"
import { getPageMessages } from '../../lib/i18nLoader'
import {
  ScanText, ArrowLeft, Play, FileText, Shield, Clock,
  Crown, CheckCircle2, AlertCircle,
} from "lucide-react"
import { ocrPdfStore } from "./index"
import HeaderAd from "../../components/HeaderAd"
import PromoBanner from "../../components/PromoBanner"
import useDailyLimit from '../../hooks/useDailyLimit'
import { goToDownload } from "../../lib/fullPageNav"
import { postWithProgress } from "../../lib/postWithProgress"


const STAGES_EN = [
  { pct: 10, label: "Uploading document…" },
  { pct: 25, label: "Pre-processing pages…" },
  { pct: 45, label: "Running text extraction…" },
  { pct: 70, label: "Reconstructing text layout…" },
  { pct: 88, label: "Embedding text layer…" },
  { pct: 96, label: "Finalising your PDF…" },
]


export default function OcrPdfPreview() {
  const router = useLocalizedRouter()
  const { handleDailyLimitError, DailyLimitGate } = useDailyLimit()
  const { user, authFetch } = useAuth()
  const { t, locale } = useTranslations()
  // Any paid plan gets the paid OCR limits + Word/TXT exports (matches the server)
  const isPro = ["starter", "pro", "agency", "enterprise"].includes(user?.plan)

  const [file, setFile] = useState(null)
  const [status, setStatus] = useState("ready") // ready | processing | error
  const [progress, setProgress] = useState(0)
  const [stage, setStage] = useState("")
  const [errMsg, setErrMsg] = useState("")

  const didRun = useRef(false)

  // Build translated stages, falling back to EN labels
  const stageLabels = (() => {
    const items = t("ocrPdf.process.stages")
    if (Array.isArray(items) && items.length >= 6) return items
    return STAGES_EN.map(s => s.label)
  })()

  const STAGES = STAGES_EN.map((s, i) => ({ pct: s.pct, label: stageLabels[i] || s.label }))

  useEffect(() => {
    if (didRun.current) return
    didRun.current = true
    const f = ocrPdfStore.get()
    if (!f) {
      router.push("/ocr-pdf")
      return
    }
    setFile(f)
    setStage(STAGES[0].label)
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  const handleRunOcr = async () => {
    if (!file) return
    setStatus("processing")
    setProgress(0)
    setErrMsg("")

    let stageIdx = 0
    const tick = setInterval(() => {
      if (stageIdx < STAGES.length - 1) {
        stageIdx++
        setStage(STAGES[stageIdx].label)
      }
    }, 900)

    try {
      const formData = new FormData()
      formData.append("file", file)
      formData.append("language", locale === "vi" ? "vie" : locale === "ar" ? "ara" : locale === "tr" ? "tur" : locale === "ru" ? "rus" : locale === "pl" ? "pol" : "eng")

      const API_URL =
        typeof window !== "undefined" &&
        (window.location.hostname === "localhost" || window.location.hostname === "127.0.0.1")
          ? process.env.NEXT_PUBLIC_API_URL || "http://localhost:5011"
          : `${window.location.protocol}//${window.location.hostname}`

      // authFetch attaches the stored JWT — `user.token` never existed, so paid
      // users were always treated as free (1 OCR/day, 2 pages).
      const res = await postWithProgress(`${API_URL}/api/ocr-pdf`, {
        method: "POST",
        body: formData,
      }, setProgress, { slow: 3 })

      clearInterval(tick)

      if (!res.ok) {
        const data = await res.json().catch(() => ({}))
        if (handleDailyLimitError(res.status, data)) {  // daily-limit upgrade modal
          setStatus("ready")
          setProgress(0)
          return
        }
        throw new Error(data.message || data.error || `Server error ${res.status}`)
      }

      const data = await res.json()
      setProgress(100)
      sessionStorage.setItem("ocrPdfResult", JSON.stringify(data))
      ocrPdfStore.clear()
      setTimeout(() => goToDownload(router, "/ocr-pdf/download"), 400)
    } catch (err) {
      clearInterval(tick)
      setErrMsg(err.message || "Something went wrong. Please try again.")
      setStatus("error")
    }
  }

  const formatSize = (bytes) => {
    if (!bytes) return ""
    if (bytes >= 1024 * 1024) return (bytes / (1024 * 1024)).toFixed(1) + " MB"
    return (bytes / 1024).toFixed(0) + " KB"
  }

  if (!file) {
    return (
      <Layout>
      <div data-homelook-wrap className="min-h-full bg-[#F7F5F0] text-[#14130F]" style={{ fontFamily: "'Sora','Instrument Sans',system-ui,sans-serif" }}>
        <SEOHead title={t("ocrPdf.preview.pageTitle")} noIndex={true} />
        <div className="min-h-screen flex items-center justify-center bg-[#F7F5F0]">
          <div className="relative w-12 h-12">
            <div className="absolute inset-0 border-4 border-[#14130F]/15 rounded-full" />
            <div className="absolute inset-0 border-4 border-t-violet-600 rounded-full animate-spin" />
          </div>
        </div>
            </div>
    </Layout>
    )
  }

  return (
    <>
      <SEOHead title={t("ocrPdf.preview.pageTitle")} noIndex={true} />
      <Layout>
      <div data-homelook-wrap className="min-h-full bg-[#F7F5F0] text-[#14130F]" style={{ fontFamily: "'Sora','Instrument Sans',system-ui,sans-serif" }}>
        {/* Header */}
        <div className="relative overflow-hidden bg-[#F7F5F0] border-b border-slate-200">
          <div className="absolute inset-0 opacity-10"
            style={{ backgroundImage: "radial-gradient(circle at 2px 2px, #94a3b8 1px, transparent 0)", backgroundSize: "24px 24px" }}
          />
          <div className="relative max-w-4xl mx-auto px-4 py-5">
            <button
              onClick={() => router.push("/ocr-pdf")}
              className="mb-3 flex items-center gap-1.5 text-slate-600 hover:text-[#14130F] text-xs font-medium transition-colors"
            >
              <ArrowLeft className="w-3.5 h-3.5" /> {t("ocrPdf.preview.changeFile")}
            </button>
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 bg-white border border-slate-200 rounded-lg flex items-center justify-center">
                <ScanText className="w-5 h-5 text-[#14130F]" />
              </div>
              <div>
                <h1 className="text-lg sm:text-xl font-extrabold tracking-tight text-[#14130F]">{t("ocrPdf.preview.headerTitle")}</h1>
                <p className="text-xs text-slate-600">{t("ocrPdf.preview.headerSubtitle")}</p>
              </div>
            </div>
          </div>
        </div>

        {/* Ad */}
        {/* Ad */}
        <div className="bg-[#F7F5F0] px-4 pt-5">
          <div className="max-w-4xl mx-auto">
            <HeaderAd />
          </div>
        </div>

        {/* Content */}
        <div className="bg-[#F7F5F0] min-h-screen py-6 px-4">
          <div className="max-w-5xl mx-auto grid grid-cols-1 lg:grid-cols-3 gap-5">

            {/* Main card */}
            <div className="lg:col-span-2">
              <div className="bg-white rounded-xl shadow-sm border border-slate-200 overflow-hidden">

                {/* File info header */}
                <div className="bg-gradient-to-r from-[#14130F] to-[#14130F] p-4">
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 bg-gradient-to-br from-[#14130F] to-[#14130F] rounded-lg flex items-center justify-center shadow-md">
                      <FileText className="w-5 h-5 text-white" />
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-semibold text-white truncate">{file.name}</p>
                      <p className="text-xs text-slate-400">{formatSize(file.size)} · PDF</p>
                    </div>
                    <div className="flex items-center gap-1.5 bg-[#0F8F4F]/20 px-2.5 py-1 rounded-full">
                      <span className="w-1.5 h-1.5 bg-[#0F8F4F] rounded-full" />
                      <span className="text-xs font-medium text-[#0F8F4F]">{t("ocrPdf.preview.fileReady")}</span>
                    </div>
                  </div>
                </div>

                {/* Body */}
                <div className="p-5">
                  {status === "ready" && (
                    <>
                      {!isPro && (
                        <div className="bg-amber-50 border border-amber-200 rounded-xl p-4 mb-5">
                          <div className="flex items-start gap-3">
                            <Clock className="w-4 h-4 text-amber-600 mt-0.5 flex-shrink-0" />
                            <div>
                              <p className="text-sm font-semibold text-amber-900">{t("ocrPdf.preview.freePlanTitle")}</p>
                              <p className="text-xs text-amber-700 mt-1">{t("ocrPdf.preview.freePlanDesc")}</p>
                            </div>
                          </div>
                        </div>
                      )}
                      {isPro && (
                        <div className="bg-[#F7F5F0] border border-[#14130F]/15 rounded-xl p-4 mb-5">
                          <div className="flex items-center gap-2">
                            <Crown className="w-4 h-4 text-[#14130F]" />
                            <span className="text-sm font-semibold text-[#14130F]">{t("ocrPdf.preview.proPlanDesc")}</span>
                          </div>
                        </div>
                      )}

                      <div className="bg-[#F7F5F0] rounded-xl p-4 border border-slate-200 mb-5">
                        <p className="text-xs font-semibold text-slate-700 mb-3 uppercase tracking-wide">{t("ocrPdf.preview.whatYoullReceive")}</p>
                        <div className="space-y-2">
                          <div className="flex items-center gap-2 text-sm text-slate-700">
                            <CheckCircle2 className="w-4 h-4 text-[#0F8F4F] flex-shrink-0" />
                            {t("ocrPdf.preview.receiveSearchablePdf")}
                          </div>
                          {isPro && (
                            <>
                              <div className="flex items-center gap-2 text-sm text-slate-700">
                                <CheckCircle2 className="w-4 h-4 text-[#0F8F4F] flex-shrink-0" />
                                {t("ocrPdf.preview.receiveDocx")}
                              </div>
                              <div className="flex items-center gap-2 text-sm text-slate-700">
                                <CheckCircle2 className="w-4 h-4 text-[#0F8F4F] flex-shrink-0" />
                                {t("ocrPdf.preview.receiveTxt")}
                              </div>
                            </>
                          )}
                          {!isPro && (
                            <div className="flex items-center gap-2 text-sm text-slate-400">
                              <Crown className="w-4 h-4 text-[#14130F] flex-shrink-0" />
                              {t("ocrPdf.preview.receiveProOnly")}
                            </div>
                          )}
                        </div>
                      </div>

                      <button
                        onClick={handleRunOcr}
                        className="w-full bg-gradient-to-r from-[#14130F] to-[#14130F] hover:from-[#2B5BFF] hover:to-[#2B5BFF] text-white font-bold py-3.5 rounded-xl transition-all flex items-center justify-center gap-2 shadow-lg "
                      >
                        <Play className="w-4 h-4" />
                        {t("ocrPdf.preview.runOcrButton")}
                      </button>

                      <div className="mt-4 flex items-center justify-center gap-4 text-xs text-slate-500">
                        <span className="flex items-center gap-1"><Shield className="w-3.5 h-3.5 text-[#0F8F4F]" /> {t("ocrPdf.preview.securePrivate")}</span>
                        <span className="w-1 h-1 bg-slate-300 rounded-full" />
                        <span className="flex items-center gap-1"><Clock className="w-3.5 h-3.5 text-[#14130F]" /> {t("ocrPdf.preview.autoDeleted")}</span>
                      </div>
                    </>
                  )}

                  {status === "processing" && (
                    <div className="py-4">
                      <div className="text-center mb-6">
                        <div className="relative w-14 h-14 mx-auto mb-4">
                          <div className="absolute inset-0 border-4 border-[#14130F]/15 rounded-full" />
                          <div className="absolute inset-0 border-4 border-t-violet-600 border-r-violet-600 rounded-full animate-spin" />
                          <ScanText className="absolute inset-0 m-auto w-6 h-6 text-[#14130F]" />
                        </div>
                        <p className="font-bold text-[#14130F] mb-1">{stage}</p>
                        <p className="text-sm text-slate-500">{progress}% {t("ocrPdf.preview.pleaseWait")}</p>
                      </div>
                      <div className="bg-slate-100 rounded-full h-2.5 overflow-hidden mb-3">
                        <div
                          className="bg-gradient-to-r from-[#14130F] to-[#14130F] h-full rounded-full transition-all duration-700 ease-out"
                          style={{ width: `${progress}%` }}
                        />
                      </div>
                    </div>
                  )}

                  {status === "error" && (
                    <div className="text-center py-4">
                      <div className="w-14 h-14 bg-[#FFDCDC] rounded-full flex items-center justify-center mx-auto mb-4">
                        <AlertCircle className="w-8 h-8 text-[#D6293E]" />
                      </div>
                      <h2 className="font-bold text-[#14130F] mb-2">{t("ocrPdf.preview.ocrFailed")}</h2>
                      <p className="text-sm text-slate-600 mb-5">{errMsg}</p>
                      <div className="space-y-3">
                        <button
                          onClick={() => { setStatus("ready"); setProgress(0) }}
                          className="w-full bg-[#14130F] hover:bg-[#2B5BFF] text-white font-bold py-3 rounded-xl transition-colors"
                        >
                          {t("ocrPdf.preview.tryAgain")}
                        </button>
                        {!isPro && errMsg.toLowerCase().includes("limit") && (
                          <a
                            href="/pricing"
                            className="flex items-center justify-center gap-2 w-full border-2 border-[#14130F]/15 text-[#14130F] font-semibold py-3 rounded-xl hover:bg-[#F7F5F0] transition-colors text-sm"
                          >
                            <Crown className="w-4 h-4" /> {t("ocrPdf.preview.upgradeToPro")}
                          </a>
                        )}
                        <button
                          onClick={() => router.push("/ocr-pdf")}
                          className="w-full text-sm text-slate-500 hover:text-slate-700 underline"
                        >
                          {t("ocrPdf.preview.uploadDifferent")}
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* Sidebar */}
            <div className="space-y-4">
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
    </>
  )
}

export async function getStaticProps({ locale }) {
  return {
    props: { messages: getPageMessages(locale, ["ocrPdf"]) },
    revalidate: 86400,
  }
}
