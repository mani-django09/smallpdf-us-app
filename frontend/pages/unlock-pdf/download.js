import PrivacyNotice from "../../components/PrivacyNotice"
import { useState, useEffect, useRef } from "react"
import { useLocalizedRouter } from "../../lib/useLocalizedRouter"
import Layout from "../../components/Layout"
import ContinueWith from "../../components/ContinueWith"
import ResultTools from "../../components/ResultTools"
import UpgradeUpsell from "../../components/UpgradeUpsell"
import EmailCapture from "../../components/EmailCapture"
import SEOHead from "../../components/SEOHead"
import {
  Download,
  CheckCircle2,
  ArrowLeft,
  FileText,
  Unlock,
  Shield,
  Sparkles,
  ChevronRight,
  RefreshCw,
  Printer,
  RotateCcw,
  Zap,
  ArrowRight,
} from "lucide-react"
import Link from "next/link"
import { useAuth } from "../../context/AuthContext"
import { useIsIndia } from "../../hooks/useIsIndia"
import { useTranslations } from "../../lib/i18n"
import { getPageMessages } from '../../lib/i18nLoader'
import { printBlob, printFile } from "../../lib/fileActions"
import HeaderAd from "../../components/HeaderAd"
import PromoBanner from "../../components/PromoBanner"
import SidebarAd from "../../components/SidebarAd"


export default function DownloadUnlockPdf() {
  const router = useLocalizedRouter()
  const { t } = useTranslations()
  const { user } = useAuth()
  const { isIndia } = useIsIndia()
  const isPaidUser = ['starter', 'pro', 'agency', 'enterprise'].includes(user?.plan)
  const [result, setResult] = useState(null)
  const [downloading, setDownloading] = useState(false)
  const [downloadComplete, setDownloadComplete] = useState(false)
  const [printing, setPrinting] = useState(false)
  const [downloadedBlob, setDownloadedBlob] = useState(null)
  const [mounted, setMounted] = useState(false)
  const [useCount, setUseCount] = useState(0)

  // ✅ FIX: routerRef prevents infinite re-render loop.
  // useLocalizedRouter() returns a new object every render, so using it
  // directly in useEffect deps causes: effect → router change → effect → loop.
  const routerRef = useRef(router)
  useEffect(() => { routerRef.current = router })

  useEffect(() => {
    setMounted(true)
    const storedResult = sessionStorage.getItem("unlockPdfResult")

    if (storedResult) {
      try {
        const parsed = JSON.parse(storedResult)
        setResult(parsed)
      } catch (err) {
        console.error("Error parsing result:", err)
        routerRef.current.push("/unlock-pdf")
      }
    } else {
      routerRef.current.push("/unlock-pdf")
    }
  }, []) // ✅ Empty deps - runs once on mount only

  const handleDownload = async (file) => {
    try {
      setDownloading(true)
      const API_URL = (() => {
        if (typeof window === 'undefined') return process.env.NEXT_PUBLIC_API_URL || 'http://localhost:5011'
        const { hostname, protocol } = window.location
        if (hostname === 'localhost' || hostname === '127.0.0.1') {
          return process.env.NEXT_PUBLIC_API_URL || 'http://localhost:5011'
        }
        return `${protocol}//${hostname}`
      })()

      if (result.fileCount === 1) {
        const response = await fetch(`${API_URL}${result.downloadUrl}`)
        const blob = await response.blob()
        setDownloadedBlob(blob)  // reuse for print - backend deletes file after first serve
        const url = window.URL.createObjectURL(blob)
        const a = document.createElement("a")
        a.href = url
        a.download = file.unlockedName
          ? file.unlockedName.replace(/^(unlocked-)+/, 'unlocked-')
          : "unlocked.pdf"
        document.body.appendChild(a)
        a.click()
        window.URL.revokeObjectURL(url)
        document.body.removeChild(a)
      } else {
        const response = await fetch(`${API_URL}/api/download-unlocked/${result.jobId}`)
        const blob = await response.blob()
        setDownloadedBlob(blob)  // reuse for print - backend deletes file after first serve
        const url = window.URL.createObjectURL(blob)
        const a = document.createElement("a")
        a.href = url
        a.download = `unlocked-pdfs-${result.jobId}.zip`
        document.body.appendChild(a)
        a.click()
        window.URL.revokeObjectURL(url)
        document.body.removeChild(a)
      }

      setDownloadComplete(true)
      setTimeout(() => {
        setDownloadComplete(false)
      }, 3000)
      // ── Track usage for inline upsell card ───────────────────────────
      if (!isPaidUser) {
        try {
          const prev = parseInt(localStorage.getItem('smpdf_use_count') || '0', 10)
          const next = prev + 1
          localStorage.setItem('smpdf_use_count', String(next))
          setUseCount(next)
        } catch {}
      }
    } catch (error) {
      console.error("Download error:", error)
      alert(t("unlockPdf.downloadErrorAlert"))
    } finally {
      setDownloading(false)
    }
  }

  const handleDownloadAll = async () => {
    if (result.fileCount === 1 && result.files && result.files.length > 0) {
      await handleDownload(result.files[0])
    } else {
      await handleDownload(null)
    }
  }

  const handleNewConversion = () => {
    sessionStorage.removeItem("unlockPdfResult")
    router.push("/unlock-pdf")
  }

  const handlePrint = async () => {
    setPrinting(true)
    try {
      if (downloadedBlob) {
        printBlob(downloadedBlob)
      } else {
        await printFile(result?.downloadUrl)
      }
    } catch (err) {
      console.error("Print error:", err)
    } finally {
      setPrinting(false)
    }
  }

  const handleReset = () => {
    if (window.confirm(t("fileActions.deleteConfirm"))) clearResult()
  }

  const clearResult = () => {
    sessionStorage.removeItem("unlockPdfResult")
    router.push("/unlock-pdf")
  }

  const formatFileSize = (bytes) => {
    if (!bytes) return "N/A"
    if (bytes === 0) return "0 B"
    const k = 1024
    const sizes = ["B", "KB", "MB", "GB"]
    const i = Math.floor(Math.log(bytes) / Math.log(k))
    return parseFloat((bytes / Math.pow(k, i)).toFixed(1)) + " " + sizes[i]
  }

  if (!result) {
    return (
      <Layout>
      <div data-homelook-wrap className="min-h-full bg-[#F7F5F0] text-[#14130F]" style={{ fontFamily: "'Sora','Instrument Sans',system-ui,sans-serif" }}>
        <SEOHead title={`${t("unlockPdf.downloadSuccessTitle")} | SmallPDF.us`} noIndex={true} />
        <div className="min-h-screen bg-gradient-to-b from-amber-50 to-white py-12 px-4 flex items-center justify-center">
          <div className="text-center">
            <div className="animate-spin w-12 h-12 border-4 border-amber-600 border-t-transparent rounded-full mx-auto mb-4"></div>
            <p className="text-slate-600">{t("unlockPdf.downloadLoadingText")}</p>
          </div>
        </div>
            </div>
    </Layout>
    )
  }

  const fileCount = result.fileCount
  const filePlural = fileCount !== 1 ? "s" : ""

  return (
    <Layout>
      <div data-homelook-wrap className="min-h-full bg-[#F7F5F0] text-[#14130F]" style={{ fontFamily: "'Sora','Instrument Sans',system-ui,sans-serif" }}>
      <SEOHead title={`${t("unlockPdf.downloadSuccessTitle")} | SmallPDF.us`} description="Download your password-unlocked PDF." noIndex={true} />
      <div className="min-h-screen bg-gradient-to-b from-amber-50 to-white py-8 px-4">
        <div className="max-w-4xl mx-auto">

          {/* Header Ad */}
          <div className="mb-6">
            <HeaderAd />
          </div>

          {/* Success Header */}
          <div className="text-center mb-8">
            <div className="inline-flex items-center justify-center w-20 h-20 bg-gradient-to-br from-[#14130F] to-[#14130F] rounded-full mb-4 shadow-xl animate-bounce">
              <CheckCircle2 className="w-10 h-10 text-white" />
            </div>

            <h1 className="text-3xl md:text-4xl font-extrabold tracking-tight text-[#14130F] mb-3">
              {t("unlockPdf.downloadSuccessTitle")}
            </h1>

            <p className="text-lg text-slate-600 max-w-2xl mx-auto">
              {fileCount > 1
                ? t("unlockPdf.downloadSuccessSubtitleMultiple")
                : t("unlockPdf.downloadSuccessSubtitleSingle")}
            </p>
          </div>

          {/* Main Download Card */}
          <div className="bg-white rounded-2xl shadow-2xl border-2 border-slate-200 overflow-hidden mb-6">
            {/* Header */}
            <div className="bg-gradient-to-r from-amber-600 to-[#14130F] px-6 py-4">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-3">
                  <div className="w-12 h-12 bg-white/20 backdrop-blur-sm rounded-xl flex items-center justify-center">
                    <Unlock className="w-6 h-6 text-white" />
                  </div>
                  <div className="text-white">
                    <h2 className="font-bold text-lg">
                      {t("unlockPdf.downloadCardTitle").replaceAll("{plural}", fileCount > 1 ? "s" : "")}
                    </h2>
                    <p className="text-sm text-amber-100">
                      {t("unlockPdf.downloadCardSubtitle").replace("{count}", fileCount).replaceAll("{plural}", filePlural)}
                    </p>
                  </div>
                </div>

                {downloadComplete && (
                  <div className="flex items-center gap-2 bg-white/20 backdrop-blur-sm px-3 py-1.5 rounded-full">
                    <CheckCircle2 className="w-4 h-4 text-white" />
                    <span className="text-white text-sm font-semibold">{t("unlockPdf.downloadGotItBadge")}</span>
                  </div>
                )}
              </div>
            </div>

            {/* Files List */}
            <div className="p-6">
              {result.files && result.files.length > 0 ? (
                <div className="space-y-3 mb-6">
                  {result.files.map((file, index) => (
                    <div
                      key={index}
                      className="flex items-center justify-between p-4 bg-[#F7F5F0] rounded-xl border border-slate-200 hover:border-amber-300 hover:bg-amber-50/50 transition-all"
                    >
                      <div className="flex items-center gap-3 flex-1 min-w-0">
                        <div className="w-10 h-10 bg-[#F7F5F0] rounded-lg flex items-center justify-center flex-shrink-0">
                          <FileText className="w-5 h-5 text-[#14130F]" />
                        </div>
                        <div className="flex-1 min-w-0">
                          <h3 className="font-semibold text-[#14130F] truncate">
                            {file.unlockedName || file.originalName}
                          </h3>
                          <div className="flex items-center gap-2 text-sm text-slate-600">
                            <span>{formatFileSize(file.fileSize)}</span>
                            {file.originalSize && (
                              <>
                                <span className="text-slate-400">•</span>
                                <div className="flex items-center gap-1 text-[#0F8F4F]">
                                  <CheckCircle2 className="w-3.5 h-3.5" />
                                  <span>{t("unlockPdf.downloadUnlockedBadge")}</span>
                                </div>
                              </>
                            )}
                          </div>
                        </div>
                      </div>

                      {result.fileCount === 1 && (
                        <button
                          onClick={() => handleDownload(file)}
                          disabled={downloading}
                          className="ml-4 inline-flex items-center gap-2 bg-gradient-to-r from-[#14130F] to-[#14130F] text-white px-4 py-2 rounded-full font-semibold hover:from-[#2B5BFF] hover:to-[#2B5BFF] transition-all shadow-md hover:shadow-lg disabled:opacity-50 disabled:cursor-not-allowed"
                        >
                          <Download className="w-4 h-4" />
                          <span className="hidden sm:inline">{t("unlockPdf.downloadIndividualBtn")}</span>
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              ) : (
                <div className="mb-6 p-6 bg-amber-50 border-2 border-amber-200 rounded-xl text-center">
                  <Sparkles className="w-12 h-12 text-amber-600 mx-auto mb-3" />
                  <p className="text-slate-700 font-semibold">
                    {t("unlockPdf.downloadFilesReady").replace("{count}", fileCount).replaceAll("{plural}", filePlural)}
                  </p>
                </div>
              )}

              {/* Download Button */}
              <button
                onClick={handleDownloadAll}
                disabled={downloading}
                className={`w-full flex items-center justify-center gap-3 py-4 rounded-full font-bold text-lg transition-all shadow-xl ${
 downloading
 ? "bg-slate-300 text-slate-500 cursor-not-allowed"
 : "bg-gradient-to-r from-[#14130F] to-[#14130F] text-white hover:from-[#2B5BFF] hover:to-[#2B5BFF] hover:shadow-2xl"
 }`}
              >
                {downloading ? (
                  <>
                    <div className="animate-spin w-6 h-6 border-3 border-white border-t-transparent rounded-full"></div>
                    <span>{t("unlockPdf.downloadingBtn")}</span>
                  </>
                ) : (
                  <>
                    <Download className="w-6 h-6" />
                    <span>
                      {fileCount > 1
                        ? t("unlockPdf.downloadBtnMultiple")
                        : t("unlockPdf.downloadBtnSingle")}
                    </span>
                  </>
                )}
              </button>

              <div className="mt-4 text-center">
                <p className="text-sm text-slate-600">
                  {fileCount > 1
                    ? t("unlockPdf.downloadHintMultiple")
                    : t('limits.privacy.inline')}
                </p>
              </div>
            </div>
          </div>
          {/* ── Upgrade upsell ── */}
          <ResultTools current="unlock-pdf" blob={downloadedBlob} />
          <UpgradeUpsell className="mt-4" />

          <EmailCapture className="mt-3" />
          {/* Features Grid */}
          <div className="grid md:grid-cols-3 gap-4 mb-8">
            <div className="bg-white rounded-xl p-5 border border-slate-200 shadow-md hover:shadow-lg transition-all">
              <div className="flex items-start gap-3">
                <div className="w-10 h-10 bg-[#D5F1DE] rounded-lg flex items-center justify-center flex-shrink-0">
                  <CheckCircle2 className="w-5 h-5 text-[#0F8F4F]" />
                </div>
                <div>
                  <h3 className="font-bold text-[#14130F] mb-1">{t("unlockPdf.downloadFeature1Title")}</h3>
                  <p className="text-sm text-slate-600">{t("unlockPdf.downloadFeature1Desc")}</p>
                </div>
              </div>
            </div>

            <div className="bg-white rounded-xl p-5 border border-slate-200 shadow-md hover:shadow-lg transition-all">
              <div className="flex items-start gap-3">
                <div className="w-10 h-10 bg-[#F7F5F0] rounded-lg flex items-center justify-center flex-shrink-0">
                  <FileText className="w-5 h-5 text-[#14130F]" />
                </div>
                <div>
                  <h3 className="font-bold text-[#14130F] mb-1">{t("unlockPdf.downloadFeature2Title")}</h3>
                  <p className="text-sm text-slate-600">{t("unlockPdf.downloadFeature2Desc")}</p>
                </div>
              </div>
            </div>

            <div className="bg-white rounded-xl p-5 border border-slate-200 shadow-md hover:shadow-lg transition-all">
              <div className="flex items-start gap-3">
                <div className="w-10 h-10 bg-amber-100 rounded-lg flex items-center justify-center flex-shrink-0">
                  <Shield className="w-5 h-5 text-amber-600" />
                </div>
                <div>
                  <h3 className="font-bold text-[#14130F] mb-1">{t("unlockPdf.downloadFeature3Title")}</h3>
                  <p className="text-sm text-slate-600">{t('limits.privacy.inline')}</p>
                </div>
              </div>
            </div>
          </div>

          {/* Action Buttons */}
          <div className="flex flex-col sm:flex-row gap-4">
            <button
              onClick={handleNewConversion}
              className="flex-1 flex items-center justify-center gap-2 bg-white text-amber-600 border-2 border-amber-600 px-6 py-3 rounded-xl font-bold hover:bg-amber-50 transition-all shadow-md hover:shadow-lg"
            >
              <RefreshCw className="w-5 h-5" />
              <span>{t("unlockPdf.downloadUnlockMoreBtn")}</span>
            </button>

            <button
              onClick={handlePrint}
              disabled={printing}
              title={t("fileActions.print")}
              className="flex-1 flex items-center justify-center gap-2 bg-slate-100 text-slate-700 border-2 border-slate-200 px-6 py-3 rounded-xl font-bold hover:bg-slate-200 transition-all shadow-md hover:shadow-lg disabled:opacity-60"
            >
              {printing ? <div className="w-5 h-5 border-2 border-slate-400 border-t-transparent rounded-full animate-spin" /> : <Printer className="w-5 h-5" />}
              <span>Print</span>
            </button>

            <button
              onClick={handleReset}
              title={t("fileActions.delete")}
              className="flex-1 flex items-center justify-center gap-2 bg-[#FFDCDC] text-[#D6293E] border-2 border-[#D6293E]/30 px-6 py-3 rounded-xl font-bold hover:bg-[#FFDCDC] transition-all shadow-md hover:shadow-lg"
            >
              <RotateCcw className="w-5 h-5" />
              <span>{t("fileActions.delete")}</span>
            </button>

            <button
              onClick={() => router.push("/")}
              className="flex-1 flex items-center justify-center gap-2 bg-slate-100 text-slate-700 border-2 border-slate-200 px-6 py-3 rounded-xl font-bold hover:bg-slate-200 transition-all shadow-md hover:shadow-lg"
            >
              <ArrowLeft className="w-5 h-5" />
              <span>{t("unlockPdf.downloadBackHomeBtn")}</span>
            </button>
          </div>
          <PrivacyNotice className="mt-4" result={result} onDeleted={clearResult} />
          <ContinueWith current="unlock-pdf" blob={downloadedBlob} getUrl={() => result?.fileCount === 1 ? result?.downloadUrl : `/api/download-unlocked/${result?.jobId}`} fileName={"unlocked.pdf"} />

          {/* Mid-content Ad */}
          <div className="mt-6 bg-white rounded-2xl p-3 shadow-sm border border-slate-200">
          </div>

          {/* Related Tools */}
          <div className="mt-8 bg-gradient-to-br from-[#F7F5F0] to-[#F7F5F0] rounded-2xl p-6 border-2 border-[#14130F]/15">
            <h3 className="text-xl font-bold text-[#14130F] mb-4">{t("unlockPdf.downloadRelatedTitle")}</h3>

            <div className="grid md:grid-cols-2 gap-3">
              {[
                { nameKey: "relatedTool1Name", descKey: "relatedTool1Desc", href: "/merge-pdf",    iconBg: "bg-[#F7F5F0]",   iconColor: "text-[#14130F]",   hoverBorder: "hover:border-[#14130F]/15",   hoverIcon: "group-hover:bg-[#F7F5F0]"   },
                { nameKey: "relatedTool2Name", descKey: "relatedTool2Desc", href: "/compress-pdf", iconBg: "bg-[#F7F5F0]", iconColor: "text-[#14130F]", hoverBorder: "hover:border-[#14130F]/15",   hoverIcon: "group-hover:bg-[#F7F5F0]" },
                { nameKey: "relatedTool3Name", descKey: "relatedTool3Desc", href: "/split-pdf",    iconBg: "bg-[#D5F1DE]",  iconColor: "text-[#0F8F4F]",  hoverBorder: "hover:border-[#14130F]/15",   hoverIcon: "group-hover:bg-[#D5F1DE]"  },
                { nameKey: "relatedTool4Name", descKey: "relatedTool4Desc", href: "/pdf-to-word",  iconBg: "bg-[#F7F5F0]", iconColor: "text-[#14130F]", hoverBorder: "hover:border-[#14130F]/15",   hoverIcon: "group-hover:bg-[#F7F5F0]" },
              ].map((tool) => (
                <button
                  key={tool.nameKey}
                  onClick={() => router.push(tool.href)}
                  className={`flex items-center gap-3 p-4 bg-white rounded-xl hover:bg-[#F7F5F0] transition-all border border-slate-200 ${tool.hoverBorder} text-left group`}
                >
                  <div className={`w-10 h-10 ${tool.iconBg} rounded-lg flex items-center justify-center flex-shrink-0 ${tool.hoverIcon} transition-colors`}>
                    <FileText className={`w-5 h-5 ${tool.iconColor}`} />
                  </div>
                  <div className="flex-1">
                    <div className="font-semibold text-[#14130F] mb-0.5">{t(`unlockPdf.${tool.nameKey}`)}</div>
                    <div className="text-sm text-slate-600">{t(`unlockPdf.${tool.descKey}`)}</div>
                  </div>
                  <ChevronRight className="w-5 h-5 text-slate-400 group-hover:text-[#14130F] transition-colors" />
                </button>
              ))}
            </div>
          </div>

          {/* Two ads side-by-side so they don't stack into a tall empty gap when unfilled */}
          <div className="mt-6 grid grid-cols-1 sm:grid-cols-2 gap-4">
            {/* Sidebar ad 300x600 (desktop only) */}
            <SidebarAd />

            <div className="bg-white rounded-2xl p-3 shadow-sm border border-slate-200">
              <div className="flex justify-center"><PromoBanner slot={0} /></div>
            </div>
            {/* Sidebar Ad 2 */}
            <div className="bg-white rounded-2xl border border-slate-200 p-3">
              <div className="flex justify-center"><PromoBanner slot={1} /></div>
            </div>
          </div>
        </div>
      </div>
          </div>
    </Layout>
  )
}

export async function getStaticProps({ locale }) {
  return {
    props: { messages: getPageMessages(locale, ["unlockPdf"]) },
    revalidate: 86400,
  }
}
