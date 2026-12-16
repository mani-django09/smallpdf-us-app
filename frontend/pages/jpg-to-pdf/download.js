import { useState, useEffect } from "react"
import { useLocalizedRouter } from "../../lib/useLocalizedRouter"
import Layout from "../../components/Layout"
import ContinueWith from "../../components/ContinueWith"
import UpgradeUpsell from "../../components/UpgradeUpsell"
import EmailCapture from "../../components/EmailCapture"
import SEOHead from "../../components/SEOHead"
import { useTranslations } from "../../lib/i18n"
import { getPageMessages } from '../../lib/i18nLoader'
import HeaderAd from "../../components/HeaderAd"
import PromoBanner from "../../components/PromoBanner"
import SidebarAd from "../../components/SidebarAd"
import {
  Download,
  FileText,
  CheckCircle,
  Share2,
  RefreshCw,
  Shield,
  Zap,
  Copy,
  ChevronRight,
  Sparkles,
  ArrowRight,
  Lock,
  Timer,
  Printer,
  Trash2,
} from "lucide-react"
import Link from "next/link"
import { useAuth } from "../../context/AuthContext"
import { useIsIndia } from "../../hooks/useIsIndia"
import RelatedTools from "../../components/RelatedTools"
import { printBlob, printFile, filenameFromDisposition } from "../../lib/fileActions"

// Inline translations for strings not yet in JSON files
const INLINE_T = {
  defaultFilename: {
    en: "converted-images.pdf", ja: "変換済み画像.pdf", de: "konvertierte-bilder.pdf",
    fr: "images-converties.pdf", es: "imagenes-convertidas.pdf", it: "immagini-convertite.pdf",
    id: "gambar-dikonversi.pdf", pt: "imagens-convertidas.pdf",
    vi: "anh-da-chuyen-doi.pdf",
    hi: "badli-gai-images.pdf",
    ar: "converted-images.pdf",
    tr: "donusturulen-gorseller.pdf",
    ru: "konvertirovannye-izobrazheniya.pdf", pl: "skonwertowane-obrazy.pdf",
  },
}

export default function DownloadJpgToPdf() {
  const router = useLocalizedRouter()
  const { t, locale } = useTranslations()

  // Helper: pick the right locale from INLINE_T, fall back to English
  const ti = (key) => INLINE_T[key]?.[locale] ?? INLINE_T[key]?.en ?? key
  const { jobId } = router.query
  const [convertResult, setConvertResult] = useState(null)
  const [downloading, setDownloading] = useState(false)
  const [showSuccess, setShowSuccess] = useState(false)
  const [downloadComplete, setDownloadComplete] = useState(false)
  const [copied, setCopied] = useState(false)
  const [countdown, setCountdown] = useState(3600)
  const [mounted, setMounted] = useState(false)
  const [useCount, setUseCount] = useState(0)
  const [printing, setPrinting] = useState(false)
  const [downloadedBlob, setDownloadedBlob] = useState(null)

  // Upsell — auth + india detection
  const { user } = useAuth()
  const { isIndia } = useIsIndia()
  const isPaidUser = ['starter', 'pro', 'agency', 'enterprise'].includes(user?.plan)

  useEffect(() => {
    setMounted(true)
    const result = sessionStorage.getItem("jpgConvertResult")
    if (result) {
      try {
        const parsed = JSON.parse(result)
        setConvertResult(parsed)
        setTimeout(() => setShowSuccess(true), 100)
      } catch (err) {
        console.error("Error parsing result:", err)
        router.push("/jpg-to-pdf")
      }
    } else if (!jobId) {
      router.push("/jpg-to-pdf")
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [jobId])

  useEffect(() => {
    if (countdown > 0) {
      const timer = setInterval(() => {
        setCountdown((prev) => prev - 1)
      }, 1000)
      return () => clearInterval(timer)
    }
  }, [countdown])

  const formatTime = (seconds) => {
    const mins = Math.floor(seconds / 60)
    const secs = seconds % 60
    return `${mins}:${secs.toString().padStart(2, "0")}`
  }

  const handleDownload = async () => {
  if (!convertResult?.jobId) return
  setDownloading(true)

  try {
    // Use the correct endpoint for JPG to PDF downloads - works in dev and prod
    const { hostname, protocol } = window.location
    const API_URL = (hostname === 'localhost' || hostname === '127.0.0.1')
      ? (process.env.NEXT_PUBLIC_API_URL || 'http://localhost:5011')
      : `${protocol}//${hostname}`

    const downloadUrl = `${API_URL}/api/download-jpg-pdf/${convertResult.jobId}`
    const response = await fetch(downloadUrl)
    
    if (!response.ok) {
      const errorData = await response.json()
      throw new Error(errorData.error || "Download failed")
    }

    const blob = await response.blob()
    setDownloadedBlob(blob)  // reuse for print - backend deletes file after first serve
    const url = window.URL.createObjectURL(blob)
    const link = document.createElement("a")
    link.href = url

    // Get filename from Content-Disposition header or use default
    const contentDisposition = response.headers.get("content-disposition")
    let filename = "converted-images.pdf"
    
    filename = filenameFromDisposition(contentDisposition, filename)

    link.download = filename
    document.body.appendChild(link)
    link.click()
    document.body.removeChild(link)
    window.URL.revokeObjectURL(url)

    setDownloadComplete(true)
    setTimeout(() => setDownloadComplete(false), 3000)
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
    alert(t("jpgToPdf.download.downloadFailed").replace("{{error}}", error.message))
  } finally {
    setDownloading(false)
  }
}

  const handleConvertAnother = () => {
    sessionStorage.removeItem("uploadedJpgFiles")
    sessionStorage.removeItem("jpgConvertResult")
    router.push("/jpg-to-pdf")
  }

  const handleCopyLink = () => {
    const fullUrl = window.location.href
    navigator.clipboard.writeText(fullUrl)
    setCopied(true)
    setTimeout(() => setCopied(false), 2000)
  }

  const handlePrint = async () => {
    if (!convertResult?.jobId) return
    setPrinting(true)
    try {
      if (downloadedBlob) {
        // Reuse already-fetched blob — backend deletes file after first download
        printBlob(downloadedBlob)
      } else {
        // User clicked Print before Download — try to fetch directly
        const { hostname, protocol } = window.location
        const API_URL = (hostname === 'localhost' || hostname === '127.0.0.1')
          ? (process.env.NEXT_PUBLIC_API_URL || 'http://localhost:5011')
          : `${protocol}//${hostname}`
        await printFile(`${API_URL}/api/download-jpg-pdf/${convertResult.jobId}`)
      }
    } catch (err) {
      console.error("Print error:", err)
    } finally {
      setPrinting(false)
    }
  }

  const handleDelete = () => {
    if (!window.confirm(t("fileActions.deleteConfirm"))) return
    sessionStorage.removeItem("jpgConvertResult")
    sessionStorage.removeItem("uploadedJpgFiles")
    router.push("/jpg-to-pdf")
  }

  const handleShare = async () => {
    if (navigator.share) {
      try {
        await navigator.share({
          title: t("jpgToPdf.download.shareTitle"),
          text: t("jpgToPdf.download.shareText"),
          url: window.location.href,
        })
      } catch (err) {
        console.log("Share failed:", err)
      }
    } else {
      handleCopyLink()
    }
  }

  if (!convertResult && !jobId) {
    return (
      <Layout>
      <div data-homelook-wrap className="min-h-full bg-[#F7F5F0] text-[#14130F]" style={{ fontFamily: "'Sora','Instrument Sans',system-ui,sans-serif" }}>
        <SEOHead
          title={t("jpgToPdf.download.layoutTitle")}
          description="Download your converted PDF file."
          noIndex={true}
        />
        <div className="min-h-screen flex items-center justify-center bg-[#F7F5F0]">
          <div className="text-center">
            <div className="relative w-12 h-12 mx-auto mb-4">
              <div className="absolute inset-0 border-3 border-[#14130F]/15 rounded-full"></div>
              <div className="absolute inset-0 border-3 border-t-orange-600 rounded-full animate-spin"></div>
            </div>
            <p className="text-slate-600 font-medium text-sm">{t("jpgToPdf.download.loading")}</p>
          </div>
        </div>
            </div>
    </Layout>
    )
  }

  const fileCount = convertResult?.fileCount || 1

  return (
    <Layout title={t("jpgToPdf.download.layoutTitle")} description={t("jpgToPdf.download.layoutDesc")}>
      <div data-homelook-wrap className="min-h-full bg-[#F7F5F0] text-[#14130F]" style={{ fontFamily: "'Sora','Instrument Sans',system-ui,sans-serif" }}>
      <SEOHead
        title={t("jpgToPdf.download.layoutTitle")}
        description="Download your converted PDF file."
        noIndex={true}
      />
      <style jsx global>{`
        @import url('https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800&family=Manrope:wght@500;600;700;800&display=swap');
        .font-display { font-family: 'Manrope', sans-serif; }
        .font-body { font-family: 'Inter', sans-serif; }
        @keyframes checkmark-draw { 0% { stroke-dashoffset: 24; } 100% { stroke-dashoffset: 0; } }
        @keyframes fade-up { 0% { opacity: 0; transform: translateY(16px); } 100% { opacity: 1; transform: translateY(0); } }
        @keyframes shimmer { 0% { background-position: -200% 0; } 100% { background-position: 200% 0; } }
        .animate-checkmark { animation: checkmark-draw 0.4s ease-out 0.3s forwards; stroke-dasharray: 24; stroke-dashoffset: 24; }
        .animate-fade-up { animation: fade-up 0.5s ease-out forwards; }
        .animate-fade-up-delay-1 { animation: fade-up 0.5s ease-out 0.1s forwards; opacity: 0; }
        .animate-fade-up-delay-2 { animation: fade-up 0.5s ease-out 0.2s forwards; opacity: 0; }
        .btn-shimmer { background: linear-gradient(90deg, transparent, rgba(255,255,255,0.2), transparent); background-size: 200% 100%; animation: shimmer 2s infinite; }
      `}</style>

      {/* Header Ad */}
      <div className="bg-[#F7F5F0] px-4 pt-6">
        <div className="max-w-6xl mx-auto">
          <HeaderAd />
        </div>
      </div>

      {/* Success Header */}
      <div className="relative overflow-hidden bg-[#F7F5F0] border-b border-slate-200">
        <div className="absolute inset-0 opacity-10">
          <div
            className="absolute inset-0"
            style={{
              backgroundImage: `radial-gradient(circle at 2px 2px, #94a3b8 1px, transparent 0)`,
              backgroundSize: "24px 24px",
            }}
          ></div>
        </div>

        <div className="relative max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8">
          <div className="flex flex-col sm:flex-row items-center justify-between gap-4">
            <div className="flex items-center gap-4">
              <div className={`relative flex-shrink-0 ${mounted ? "animate-fade-up" : ""}`}>
                <div className="w-14 h-14 bg-white border border-slate-200 rounded-xl flex items-center justify-center">
                  <svg className="w-7 h-7 text-[#14130F]" viewBox="0 0 24 24" fill="none">
                    <path
                      d="M5 13l4 4L19 7"
                      stroke="currentColor"
                      strokeWidth="3"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      className="animate-checkmark"
                    />
                  </svg>
                </div>
              </div>
              <div className={`${mounted ? "animate-fade-up-delay-1" : "opacity-0"}`}>
                <h1 className=" text-xl sm:text-2xl font-extrabold tracking-tight text-[#14130F] tracking-tight">
                  {t("jpgToPdf.download.headerTitle")}
                </h1>
                <p className=" text-slate-600 text-sm">
                  {fileCount > 1 ? t("jpgToPdf.download.headerSubtitle_plural").replace("{{count}}", fileCount) : t("jpgToPdf.download.headerSubtitle_singular").replace("{{count}}", fileCount)}
                </p>
              </div>
            </div>

            <div className={`flex items-center gap-2 ${mounted ? "animate-fade-up-delay-2" : "opacity-0"}`}>
              <div className="inline-flex items-center gap-1.5 bg-white border border-slate-200 px-3 py-1.5 rounded-full text-xs font-medium text-[#14130F]">
                <Timer className="w-3.5 h-3.5" />
                <span>{formatTime(countdown)}</span>
              </div>
              <div className="inline-flex items-center gap-1.5 bg-white border border-slate-200 px-3 py-1.5 rounded-full text-xs font-medium text-[#14130F]">
                <Lock className="w-3.5 h-3.5" />
                <span>{t("jpgToPdf.download.secure")}</span>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Main Content */}
      <div className="bg-[#F7F5F0] py-8 sm:py-12 px-4">
        <div className="max-w-6xl mx-auto">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-8">
            {/* Main Download Section */}
            <div className="lg:col-span-8 space-y-6">
              <div className="bg-white rounded-2xl border border-[#14130F]/15 shadow-lg overflow-hidden">
                {/* File Header */}
                <div className="bg-[#14130F] px-6 py-5">
                  <div className="flex items-center gap-4">
                    <div className="w-14 h-14 bg-[#14130F] rounded-xl flex items-center justify-center shadow-lg flex-shrink-0">
                      <FileText className="w-7 h-7 text-white" />
                    </div>
                    <div className="flex-1 min-w-0">
                      <h2 className=" text-lg sm:text-xl font-semibold text-white truncate">
                        {ti("defaultFilename")}
                      </h2>
                      <div className="flex items-center gap-3 mt-1.5">
                        <span className="inline-flex items-center gap-1.5 bg-white/10 text-white/75 px-2.5 py-0.5 rounded-full text-xs font-medium">
                          <span className="w-1.5 h-1.5 bg-[#14130F] rounded-full"></span>
                          {t("jpgToPdf.download.ready")}
                        </span>
                        <span className="text-slate-400 text-sm">
                          {fileCount > 1 ? t("jpgToPdf.download.imageCount_plural").replace("{{count}}", fileCount) : t("jpgToPdf.download.imageCount_singular").replace("{{count}}", fileCount)}
                        </span>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Download Actions */}
                <div className="p-6 sm:p-8">
                  <button
                    onClick={handleDownload}
                    disabled={downloading}
                    className="group relative w-full bg-[#14130F] text-white py-4 sm:py-5 px-6 rounded-full font-semibold text-base sm:text-lg transition-all duration-300 disabled:opacity-60 disabled:cursor-not-allowed flex items-center justify-center gap-3 hover: hover:bg-[#2B5BFF] overflow-hidden"
                  >
                    <div className="absolute inset-0 btn-shimmer"></div>
                    {downloading ? (
                      <>
                        <div className="w-5 h-5 border-2 border-white/30 border-t-white rounded-full animate-spin"></div>
                        <span className="relative">{t("jpgToPdf.download.preparingDownload")}</span>
                      </>
                    ) : downloadComplete ? (
                      <>
                        <CheckCircle className="w-5 h-5" />
                        <span className="relative">{t("jpgToPdf.download.downloadedSuccess")}</span>
                      </>
                    ) : (
                      <>
                        <Download className="w-5 h-5 group-hover:animate-bounce" />
                        <span className="relative">{t("jpgToPdf.download.downloadBtn")}</span>
                        <ArrowRight className="w-4 h-4 opacity-0 -ml-2 group-hover:opacity-100 group-hover:ml-0 transition-all duration-300" />
                      </>
                    )}
                  </button>

                  {/* Stats */}
                  <div className="grid grid-cols-3 gap-3 mt-6">
                    <div className="text-center p-4 bg-[#F7F5F0] rounded-xl border border-[#14130F]/15">
                      <div className=" text-2xl sm:text-3xl font-bold text-[#14130F]">{fileCount}</div>
                      <div className=" text-xs text-slate-500 mt-1">{t("jpgToPdf.download.images")}</div>
                    </div>
                    <div className="text-center p-4 bg-[#F7F5F0] rounded-xl border border-[#14130F]/15">
                      <div className=" text-2xl sm:text-3xl font-bold text-[#14130F]">100%</div>
                      <div className=" text-xs text-slate-500 mt-1">{t("jpgToPdf.download.quality")}</div>
                    </div>
                    <div className="text-center p-4 bg-[#F7F5F0] rounded-xl border border-[#14130F]/15">
                      <div className=" text-2xl sm:text-3xl font-bold text-[#14130F]">PDF</div>
                      <div className=" text-xs text-slate-500 mt-1">{t("jpgToPdf.download.format")}</div>
                    </div>
                  </div>

                  {/* Secondary Actions */}
                  <div className="flex items-center gap-3 mt-6 pt-6 border-t border-[#14130F]/15">
                    <button
                      onClick={handleConvertAnother}
                      className="flex-1 py-3 px-4 rounded-xl font-medium text-sm bg-[#F7F5F0] hover:bg-[#F7F5F0] transition-colors flex items-center justify-center gap-2 text-slate-700"
                    >
                      <RefreshCw className="w-4 h-4" />
                      <span>{t("jpgToPdf.download.convertMore")}</span>
                    </button>
                    <button
                      onClick={handleShare}
                      title="Share"
                      className="py-3 px-4 rounded-xl font-medium text-sm bg-[#F7F5F0] hover:bg-[#F7F5F0] transition-colors flex items-center justify-center gap-2 text-slate-700"
                    >
                      <Share2 className="w-4 h-4" />
                    </button>
                    <button
                      onClick={handlePrint}
                      disabled={printing}
                      title={t("fileActions.print")}
                      className="py-3 px-4 rounded-xl font-medium text-sm bg-[#F7F5F0] hover:bg-[#F7F5F0] transition-colors flex items-center justify-center gap-2 text-slate-700 disabled:opacity-60"
                    >
                      {printing ? <div className="w-4 h-4 border-2 border-slate-400 border-t-transparent rounded-full animate-spin" /> : <Printer className="w-4 h-4" />}
                    </button>
                    <button
                      onClick={handleDelete}
                      title={t("fileActions.delete")}
                      className="py-3 px-4 rounded-xl font-medium text-sm bg-[#FFDCDC] hover:bg-[#FFDCDC] transition-colors flex items-center justify-center gap-2 text-[#D6293E]"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                    <button
                      onClick={handleCopyLink}
                      title="Copy link"
                      className="py-3 px-4 rounded-xl font-medium text-sm bg-[#F7F5F0] hover:bg-[#F7F5F0] transition-colors flex items-center justify-center gap-2 text-slate-700"
                    >
                      {copied ? <CheckCircle className="w-4 h-4 text-[#14130F]" /> : <Copy className="w-4 h-4" />}
                    </button>
                  </div>
                  <ContinueWith current="jpg-to-pdf" blob={downloadedBlob} getUrl={() => `/api/download-jpg-pdf/${convertResult?.jobId}`} fileName={"images.pdf"} />
                  {/* ── Upgrade upsell ── */}
                  <UpgradeUpsell className="mt-4" />

                  <EmailCapture className="mt-3" />
                </div>
              </div>

              {/* Features Grid */}
              <div className="grid grid-cols-2 gap-4">
                {[
                  { icon: Sparkles, title: t("jpgToPdf.download.feat1Title"), desc: t("jpgToPdf.download.feat1Desc"), color: "bg-[#14130F]" },
                  { icon: Zap, title: t("jpgToPdf.download.feat2Title"), desc: t("jpgToPdf.download.feat2Desc"), color: "bg-amber-500" },
                  { icon: Shield, title: t("jpgToPdf.download.feat3Title"), desc: t("jpgToPdf.download.feat3Desc"), color: "bg-slate-600" },
                  { icon: FileText, title: t("jpgToPdf.download.feat4Title"), desc: t("jpgToPdf.download.feat4Desc"), color: "bg-[#14130F]" },
                ].map((item, i) => (
                  <div key={i} className="bg-white p-5 rounded-xl border border-[#14130F]/15">
                    <div
                      className={`w-10 h-10 ${item.color} rounded-lg flex items-center justify-center mb-3 shadow-lg`}
                    >
                      <item.icon className="w-5 h-5 text-white" />
                    </div>
                    <h3 className=" font-semibold text-[#14130F] mb-1">{item.title}</h3>
                    <p className=" text-sm text-slate-600">{item.desc}</p>
                  </div>
                ))}
              </div>

              {/* More Tools */}
              <div className="bg-white rounded-2xl border border-[#14130F]/15 overflow-hidden">
                <div className="px-6 py-4 border-b border-[#14130F]/15 bg-[#F7F5F0]">
                  <h3 className=" text-lg font-semibold text-[#14130F]">{t("jpgToPdf.download.moreToolsTitle")}</h3>
                </div>
                <div className="p-6">
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                    {[
                      {
                        name: t("jpgToPdf.download.tool1Name"),
                        desc: t("jpgToPdf.download.tool1Desc"),
                        href: "/pdf-to-jpg",
                        color: "bg-[#14130F]",
                      },
                      { name: t("jpgToPdf.download.tool2Name"), desc: t("jpgToPdf.download.tool2Desc"), href: "/compress-pdf", color: "bg-[#14130F]" },
                      { name: t("jpgToPdf.download.tool3Name"), desc: t("jpgToPdf.download.tool3Desc"), href: "/merge-pdf", color: "bg-amber-600" },
                    ].map((tool) => (
                      <a
                        key={tool.name}
                        href={tool.href}
                        className="group p-4 rounded-xl border border-[#14130F]/15 hover:border-[#14130F]/15 hover:shadow-lg transition-all duration-300 bg-white"
                      >
                        <div
                          className={`w-10 h-10 ${tool.color} rounded-lg flex items-center justify-center mb-3 shadow-md group-hover:scale-110 transition-transform duration-300`}
                        >
                          <FileText className="w-5 h-5 text-white" />
                        </div>
                        <h4 className=" font-semibold text-[#14130F] mb-0.5">{tool.name}</h4>
                        <p className=" text-sm text-slate-500 mb-2">{tool.desc}</p>
                        <span className="inline-flex items-center text-sm font-medium text-slate-700 group-hover:text-[#14130F] transition-colors">
                          {t("jpgToPdf.download.tryNow")}
                          <ChevronRight className="w-4 h-4 ml-0.5 group-hover:translate-x-1 transition-transform" />
                        </span>
                      </a>
                    ))}
                  </div>
                </div>
              </div>
              {/* Mid-content Ad */}
              <div className="bg-white rounded-2xl border border-slate-200 p-3">
              </div>

            </div>

            {/* Sidebar */}
            <div className="lg:col-span-4 space-y-6">

              {/* Sidebar ad 300x600 (desktop only) */}
              <SidebarAd />

              {/* Sidebar Ad */}
              <div className="hidden lg:block bg-white rounded-2xl border border-[#14130F]/15 p-3">
                <PromoBanner slot={0} />
              </div>

              {/* Sidebar Ad 2 */}
              <div className="hidden lg:block bg-white rounded-2xl border border-[#14130F]/15 p-3">
                <PromoBanner slot={1} />
              </div>

            </div>
          </div>
        </div>
      </div>

      {/* Related Tools — shown after download to encourage next action */}
      <RelatedTools look="home" current="jpg-to-pdf" />
          </div>
    </Layout>
  )
}

export async function getStaticProps({ locale }) {
  return {
    props: { messages: getPageMessages(locale, ["jpgToPdf"]) },
    revalidate: 86400,
  }
}
