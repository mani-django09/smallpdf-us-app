import { useState, useEffect, useRef } from "react"
import { useLocalizedRouter } from "../../lib/useLocalizedRouter"
import Layout from "../../components/Layout"
import SEOHead from "../../components/SEOHead"
import { FileText, ArrowLeft, CheckCircle2, Play } from "lucide-react"
import { useTranslations } from "../../lib/i18n"
import { getPageMessages } from '../../lib/i18nLoader'
import { wordToPdfStore } from "../word-to-pdf"
import HeaderAd from "../../components/HeaderAd"
import PromoBanner from "../../components/PromoBanner"
import LoadingPromo from "../../components/LoadingPromo"
import useDailyLimit from '../../hooks/useDailyLimit'
import { useFileSizeGuard } from "../../hooks/useFileSizeGuard"
import { goToDownload } from "../../lib/fullPageNav"
import { postWithProgress } from "../../lib/postWithProgress"

// Dev: NEXT_PUBLIC_API_URL=http://localhost:5011 | Prod: same-origin
function getApiUrl() {
  if (typeof window === 'undefined') return process.env.NEXT_PUBLIC_API_URL || 'http://localhost:5011'
  const { hostname, protocol } = window.location
  if (hostname === 'localhost' || hostname === '127.0.0.1') {
    return process.env.NEXT_PUBLIC_API_URL || 'http://localhost:5011'
  }
  return `${protocol}//${hostname}`
}

export default function PreviewWordToPDF() {
  const router = useLocalizedRouter()
  const { handleDailyLimitError, DailyLimitGate } = useDailyLimit()
  const { t } = useTranslations()
  const [fileData, setFileData] = useState(null)
  const [converting, setConverting] = useState(false)
  const [progress, setProgress] = useState(0)
  const [stage, setStage] = useState("")
  const [error, setError] = useState("")
  const { handleApiError, PremiumGateModal } = useFileSizeGuard("word-to-pdf")

  const routerRef = useRef(router)
  useEffect(() => { routerRef.current = router })

  useEffect(() => {
    // Read raw File object from memory store (no size limit, no base64)
    if (wordToPdfStore.file && wordToPdfStore.meta) {
      setFileData(wordToPdfStore.meta)
    } else {
      // Store cleared (e.g. page refresh) — send back to upload
      routerRef.current.push("/word-to-pdf")
    }
  }, [])

  const handleConvert = async () => {
    if (!fileData) return

    setConverting(true)
    setProgress(0)
    setStage(t("wordToPdf.preview.stages.uploading"))

    const stages = [
      { progress: 20, text: t("wordToPdf.preview.stages.uploading"), delay: 300 },
      { progress: 40, text: t("wordToPdf.preview.stages.processing"), delay: 400 },
      { progress: 60, text: t("wordToPdf.preview.stages.converting"), delay: 500 },
      { progress: 80, text: t("wordToPdf.preview.stages.finalizing"), delay: 300 },
      { progress: 95, text: t("wordToPdf.preview.stages.almostDone"), delay: 200 }
    ]

    let currentStage = 0
    let stopped = false
    setError("")
    const updateProgress = () => {
      if (!stopped && currentStage < stages.length) {
        setStage(stages[currentStage].text)
        currentStage++
        setTimeout(updateProgress, stages[currentStage - 1].delay)
      }
    }
    updateProgress()

    try {
      // Use raw File object directly — no base64, no fetch(data:URL)
      const formData = new FormData()
      formData.append("file", wordToPdfStore.file, wordToPdfStore.file.name)

      const API_URL = getApiUrl()
      const convertResponse = await postWithProgress(`${API_URL}/api/word-to-pdf`, {
        method: "POST",
        body: formData,
      }, setProgress, { slow: 2 })

      // A proxy error page (413/502) is HTML, not JSON.
      const result = await convertResponse.json().catch(() => ({}))
      // Limit modals take over — put the page back so the user can continue
      // (the spinner used to keep spinning behind the modal).
      if (handleDailyLimitError(convertResponse.status, result) || handleApiError(convertResponse, result)) {
        stopped = true; setConverting(false); setProgress(0); setStage(""); return
      }

      if (convertResponse.ok && result.downloadUrl) {
        stopped = true
        setProgress(100)
        setStage(t("wordToPdf.preview.stages.complete"))
        // Make downloadUrl absolute so it works in dev (port 5011) and prod (same-origin)
        const absoluteDownloadUrl = result.downloadUrl.startsWith('http')
          ? result.downloadUrl
          : `${API_URL}${result.downloadUrl}`

        sessionStorage.setItem("conversionResult", JSON.stringify({
          ...result,
          downloadUrl: absoluteDownloadUrl,
        }))
        setTimeout(() => {
          goToDownload(router, `/word-to-pdf/download?file=${encodeURIComponent(absoluteDownloadUrl)}`)
        }, 500)
      } else {
        // Failures used to just stop the spinner with no message at all.
        console.error("Conversion failed:", result.error)
        stopped = true
        setError(result.message || t("wordToPdf.preview.errorGeneric"))
        setConverting(false)
        setProgress(0)
        setStage("")
      }
    } catch (error) {
      console.error("Error:", error)
      stopped = true
      setError(t("wordToPdf.preview.errorGeneric"))
      setConverting(false)
      setProgress(0)
      setStage("")
    }
  }

  if (!fileData) {
    return (
      <>
        <SEOHead title={t("wordToPdf.preview.layoutTitle")} noIndex={true} />
        <Layout>
      <div data-homelook-wrap className="min-h-full bg-[#F7F5F0] text-[#14130F]" style={{ fontFamily: "'Sora','Instrument Sans',system-ui,sans-serif" }}>
          <div className="min-h-screen flex items-center justify-center bg-[#F7F5F0]">
            <div className="text-center">
              <div className="relative w-12 h-12 mx-auto mb-3">
                <div className="absolute inset-0 border-3 border-slate-200 rounded-full"></div>
                <div className="absolute inset-0 border-3 border-t-red-600 rounded-full animate-spin"></div>
              </div>
              <p className="text-slate-600 font-medium text-sm">{t("wordToPdf.preview.loading")}</p>
            </div>
          </div>
              </div>
    </Layout>
      </>
    )
  }

  return (
    <>
      <SEOHead title={t("wordToPdf.preview.layoutTitle")} noIndex={true} />
      <Layout
        title={t("wordToPdf.preview.layoutTitle")}
        description={t("wordToPdf.preview.layoutDesc")}
      >
      <div data-homelook-wrap className="min-h-full bg-[#F7F5F0] text-[#14130F]" style={{ fontFamily: "'Sora','Instrument Sans',system-ui,sans-serif" }}>
      <style jsx global>{`
        
        .font-display { font-family: 'Plus Jakarta Sans', sans-serif; }
        .font-body { font-family: 'DM Sans', sans-serif; }
      `}</style>

      {/* Compact Header */}
      <div className="relative overflow-hidden bg-[#F7F5F0] border-b border-slate-200">
        <div className="absolute inset-0 opacity-10">
          <div className="absolute inset-0" style={{
            backgroundImage: `radial-gradient(circle at 2px 2px, #94a3b8 1px, transparent 0)`,
            backgroundSize: '24px 24px'
          }}></div>
        </div>
        
        <div className="relative max-w-5xl mx-auto px-4 py-5">
          <button
            onClick={() => router.push("/word-to-pdf")}
            className="mb-3 flex items-center gap-1.5 text-slate-600 hover:text-[#14130F] transition-colors text-xs font-medium group"
          >
            <ArrowLeft className="w-3.5 h-3.5 group-hover:-translate-x-0.5 transition-transform" />
            <span>{t("wordToPdf.preview.changeFile")}</span>
          </button>

          <div className="flex items-center gap-3">
            <div className="w-10 h-10 bg-white border border-slate-200 rounded-lg flex items-center justify-center">
              <FileText className="w-5 h-5 text-[#14130F]" />
            </div>
            <div>
              <h1 className=" text-lg sm:text-xl font-extrabold tracking-tight text-[#14130F]">
                {t("wordToPdf.preview.readyToConvert")}
              </h1>
              <p className=" text-xs text-slate-600">{t("wordToPdf.preview.headerSubtitle")}</p>
            </div>
          </div>
        </div>
      </div>

      {/* Header Ad */}
      <div className="bg-[#F7F5F0] px-4 pt-5">
        <div className="max-w-4xl mx-auto">
          <HeaderAd />
        </div>
      </div>

      {/* Main Content */}
      <div className="bg-[#F7F5F0] min-h-screen py-6 px-4">
        <div className="max-w-5xl mx-auto">
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
            {/* Main Card */}
            <div className="lg:col-span-2">
              <div className="bg-white rounded-xl shadow-sm border border-slate-200 overflow-hidden">
                {/* File Info Header */}
                <div className="bg-gradient-to-r from-[#14130F] to-[#14130F] p-4">
                  <div className="flex items-center gap-3">
                    <div className="w-11 h-11 bg-gradient-to-br from-[#14130F] to-[#14130F] rounded-lg flex items-center justify-center shadow-lg flex-shrink-0">
                      <FileText className="w-5 h-5 text-white" />
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className=" text-sm font-semibold text-white truncate">{fileData.name}</p>
                      <div className="flex items-center gap-2 text-xs text-slate-400 mt-0.5">
                        <span>{(fileData.size / 1024 / 1024).toFixed(2)} {t("wordToPdf.preview.mbSize")}</span>
                        <span className="w-1 h-1 bg-slate-500 rounded-full"></span>
                        <span>{fileData.name.split('.').pop().toUpperCase()}</span>
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 bg-[#0F8F4F]/20 px-2.5 py-1 rounded-full">
                      <span className="w-1.5 h-1.5 bg-[#0F8F4F] rounded-full"></span>
                      <span className="text-xs font-medium text-[#0F8F4F]">{t("wordToPdf.preview.ready")}</span>
                    </div>
                  </div>
                </div>

                {/* Content */}
                <div className="p-5">
                  {!converting ? (
                    <>
                      {/* Status Card */}
                      <div className="bg-gradient-to-br from-[#F7F5F0] to-slate-100 rounded-xl p-6 text-center border border-slate-200 mb-5">
                        <div className="inline-flex items-center justify-center w-12 h-12 bg-white rounded-xl shadow-sm mb-3 border border-slate-200">
                          <CheckCircle2 className="w-6 h-6 text-[#0F8F4F]" />
                        </div>
                        <h3 className=" text-base font-bold text-[#14130F] mb-1">
                          {t("wordToPdf.preview.documentValidated")}
                        </h3>
                        <p className=" text-sm text-slate-600">
                          {t("wordToPdf.preview.validatedSubtitle")}
                        </p>
                      </div>

                      {error && (
                        <div role="alert" className="mb-3 bg-[#FFDCDC] border border-[#D6293E]/30 text-[#D6293E] text-sm rounded-lg p-3">
                          {error}
                        </div>
                      )}

                      {/* Convert Button */}
                      <button
                        onClick={handleConvert}
                        className="w-full bg-gradient-to-r from-[#D6293E] to-[#D6293E] text-white py-3.5 px-6 rounded-xl font-semibold text-sm hover:from-[#2B5BFF] hover:to-[#2B5BFF] hover:shadow-lg transition-all flex items-center justify-center gap-2"
                      >
                        <Play className="w-4 h-4" />
                        <span>{t("wordToPdf.preview.startConversion")}</span>
                      </button>

                      {/* Quick Stats */}
                      <div className="grid grid-cols-3 gap-3 mt-5">
                        <div className="text-center p-3 bg-[#F7F5F0] rounded-lg border border-slate-100">
                          <div className=" text-lg font-bold text-[#14130F]">{(fileData.size / 1024).toFixed(0)}</div>
                          <div className=" text-xs text-slate-500">{t("wordToPdf.preview.kbSize")}</div>
                        </div>
                        <div className="text-center p-3 bg-[#F7F5F0] rounded-lg border border-slate-100">
                          <div className=" text-lg font-bold text-[#0F8F4F]">&lt;3s</div>
                          <div className=" text-xs text-slate-500">{t("wordToPdf.preview.estTime")}</div>
                        </div>
                        <div className="text-center p-3 bg-[#F7F5F0] rounded-lg border border-slate-100">
                          <div className=" text-lg font-bold text-[#14130F]">100%</div>
                          <div className=" text-xs text-slate-500">{t("wordToPdf.preview.quality")}</div>
                        </div>
                      </div>
                    </>
                  ) : (
                    <div className="py-6">
                      <div className="text-center mb-5">
                        <div className="relative w-14 h-14 mx-auto mb-4">
                          <div className="absolute inset-0 border-4 border-slate-200 rounded-full"></div>
                          <div className="absolute inset-0 border-4 border-t-red-600 border-r-red-600 rounded-full animate-spin"></div>
                        </div>
                        <p className=" text-base font-bold text-[#14130F] mb-0.5">{stage}</p>
                        <p className=" text-sm text-slate-600">{progress}{t("wordToPdf.preview.percentComplete")}</p>
                      </div>

                      <div className="bg-slate-100 rounded-full h-2 overflow-hidden mb-4">
                        <div
                          className="bg-gradient-to-r from-[#14130F] to-[#14130F] h-full transition-all duration-300 ease-out rounded-full"
                          style={{ width: `${progress}%` }}
                        />
                      </div>

                      <div className="bg-[#F7F5F0] border border-[#14130F]/15 rounded-lg p-3">
                        <p className=" text-xs text-[#14130F] text-center">
                          {t("wordToPdf.preview.pleaseWait")}
                        </p>
                      </div>

                      <div className="flex justify-center mt-3">
                        <LoadingPromo />
                      </div>
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* Sidebar */}
            <div className="space-y-4">
              {/* Sidebar Ad */}
              <div className="hidden lg:block bg-white rounded-xl p-3 shadow-sm border border-slate-200">
                <PromoBanner slot={0} />
              </div>

              {/* Sidebar Ad 2 */}
              <div className="hidden lg:block bg-white rounded-xl p-3 shadow-sm border border-slate-200">
                <PromoBanner slot={1} />
              </div>

            </div>
          </div>
        </div>
      </div>
      {DailyLimitGate}
      {PremiumGateModal}
          </div>
    </Layout>
    </>
  )
}

export async function getStaticProps({ locale }) {
  return {
    props: { messages: getPageMessages(locale, ["wordToPdf"]) },
    revalidate: 86400,
  }
}
