import { useState, useEffect, useRef } from "react"
import { useLocalizedRouter } from "../../lib/useLocalizedRouter"
import Layout from "../../components/Layout"
import UpgradeUpsell from "../../components/UpgradeUpsell"
import EmailCapture from "../../components/EmailCapture"
import SEOHead from "../../components/SEOHead"
import { useNamespaceMessages } from "../../lib/i18n"
import { getPageMessages } from "../../lib/i18nLoader"
import {
  Download,
  FileSpreadsheet,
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
  FileText,
  Table,
  Printer,
  Trash2,
} from "lucide-react"
import Link from "next/link"
import { useAuth } from "../../context/AuthContext"
import { useIsIndia } from "../../hooks/useIsIndia"
import { printBlob, printFile, filenameFromDisposition } from "../../lib/fileActions"
import HeaderAd from "../../components/HeaderAd"
import PromoBanner from "../../components/PromoBanner"
import SidebarAd from "../../components/SidebarAd"

export default function DownloadPdfToExcel() {
  const router = useLocalizedRouter()
  const t = useNamespaceMessages("pdfToExcel")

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

  const routerRef = useRef(router)
  useEffect(() => { routerRef.current = router })

  useEffect(() => {
    setMounted(true)
    const result = sessionStorage.getItem("pdfToExcelConvertResult")
    if (result) {
      try {
        const parsed = JSON.parse(result)
        setConvertResult(parsed)
        setTimeout(() => setShowSuccess(true), 100)
      } catch (err) {
        console.error("Error parsing result:", err)
        routerRef.current.push("/pdf-to-excel")
      }
    } else if (!jobId) {
      console.log("No result found, redirecting...")
      routerRef.current.push("/pdf-to-excel")
    }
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
      const apiUrl = process.env.NEXT_PUBLIC_API_URL || "http://localhost:5011"
      const downloadUrl = `${apiUrl}/api/download-excel/${convertResult.jobId}`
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

      const contentDisposition = response.headers.get("content-disposition")
      let filename = convertResult.files?.[0]?.filename || "converted-spreadsheet.xlsx"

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
      alert(t.downloadFailedAlert + error.message)
    } finally {
      setDownloading(false)
    }
  }

  const handleConvertAnother = () => {
    sessionStorage.removeItem("uploadedPdfFilesForExcel")
    sessionStorage.removeItem("pdfToExcelConvertResult")
    router.push("/pdf-to-excel")
  }

  const handleCopyLink = () => {
    const fullUrl = window.location.href
    navigator.clipboard.writeText(fullUrl)
    setCopied(true)
    setTimeout(() => setCopied(false), 2000)
  }

  const handleShare = async () => {
    if (navigator.share) {
      try {
        await navigator.share({
          title: t.shareTitle,
          text: t.shareText,
          url: window.location.href,
        })
      } catch (err) {
        console.log("Share failed:", err)
      }
    } else {
      handleCopyLink()
    }
  }

  const handlePrint = async () => {
    setPrinting(true)
    try {
      if (downloadedBlob) {
        printBlob(downloadedBlob)
      } else {
        const { hostname, protocol } = window.location
        const API_URL = (hostname === 'localhost' || hostname === '127.0.0.1')
          ? (process.env.NEXT_PUBLIC_API_URL || 'http://localhost:5011')
          : `${protocol}//${hostname}`
        await printFile(`${API_URL}/api/download-excel/${convertResult?.jobId}`)
      }
    } catch (err) {
      console.error("Print error:", err)
    } finally {
      setPrinting(false)
    }
  }

  const handleDelete = () => {
    if (!window.confirm(t.deleteConfirm)) return
    sessionStorage.removeItem("uploadedPdfFilesForExcel")
    sessionStorage.removeItem("pdfToExcelConvertResult")
    router.push("/pdf-to-excel")
  }

  if (!convertResult && !jobId) {
    return (
      <Layout>
      <div data-homelook-wrap className="min-h-full bg-[#F7F5F0] text-[#14130F]" style={{ fontFamily: "'Sora','Instrument Sans',system-ui,sans-serif" }}>
        <SEOHead title={t.downloadTitle} noIndex={true} />
        <div className="min-h-screen flex items-center justify-center bg-[#F7F5F0]">
          <div className="text-center">
            <div className="relative w-12 h-12 mx-auto mb-4">
              <div className="absolute inset-0 border-3 border-[#14130F]/15 rounded-full"></div>
              <div className="absolute inset-0 border-3 border-t-blue-600 rounded-full animate-spin"></div>
            </div>
            <p className="text-slate-600 font-medium text-sm">{t.downloadLoadingText}</p>
          </div>
        </div>
            </div>
    </Layout>
    )
  }

  const fileCount = convertResult?.fileCount || 1
  const files = convertResult?.files || []

  return (
    <Layout title={t.downloadTitle} description={t.downloadDescription}>
      <div data-homelook-wrap className="min-h-full bg-[#F7F5F0] text-[#14130F]" style={{ fontFamily: "'Sora','Instrument Sans',system-ui,sans-serif" }}>
      {/* noIndex=true — download is a transient post-conversion page, not for indexing */}
      <SEOHead title={t.downloadTitle} description={t.downloadDescription} noIndex={true} />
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
      <div className="bg-[#F7F5F0] px-4 sm:px-6 lg:px-8 pt-6">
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
                  {t.downloadSuccessTitle}
                </h1>
                <p className=" text-slate-600 text-sm">
                  {t.downloadSuccessSubtitle
                    .replace("{count}", fileCount)
                    .replace("{plural}", fileCount > 1 ? "s" : "")}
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
                <span>{t.secureLabel}</span>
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
                      <FileSpreadsheet className="w-7 h-7 text-white" />
                    </div>
                    <div className="flex-1 min-w-0">
                      <h2 className=" text-lg sm:text-xl font-semibold text-white truncate">
                        {files.length === 1
                          ? files[0]?.filename
                          : `${fileCount} Excel Spreadsheets`}
                      </h2>
                      <div className="flex items-center gap-3 mt-1.5">
                        <span className="inline-flex items-center gap-1.5 bg-[#0F8F4F]/20 text-[#0F8F4F] px-2.5 py-0.5 rounded-full text-xs font-medium">
                          <span className="w-1.5 h-1.5 bg-[#0F8F4F] rounded-full"></span>
                          {t.readyToDownload}
                        </span>
                        {files.length === 1 && files[0]?.fileSize && (
                          <span className="text-slate-400 text-sm">
                            {(files[0].fileSize / 1024).toFixed(1)} KB
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                </div>

                {/* Converted Files List */}
                {files.length > 0 && (
                  <div className="px-6 py-4 border-b border-[#14130F]/15 bg-[#F7F5F0]/50">
                    <h3 className=" text-sm font-semibold text-[#14130F] mb-3">
                      {t.convertedFilesTitle}
                    </h3>
                    <div className="space-y-2">
                      {files.map((file, index) => (
                        <div
                          key={index}
                          className="flex items-center gap-3 p-2 bg-white rounded-lg border border-[#14130F]/15"
                        >
                          <div className="w-8 h-8 bg-[#14130F] rounded flex items-center justify-center flex-shrink-0">
                            <FileSpreadsheet className="w-4 h-4 text-white" />
                          </div>
                          <div className="flex-1 min-w-0">
                            <p className="text-sm font-medium text-[#14130F] truncate">{file.filename}</p>
                            <p className="text-xs text-slate-500">
                              {file.originalName && `${t.fromLabel}${file.originalName}`}
                              {file.fileSize && ` • ${(file.fileSize / 1024).toFixed(1)} KB`}
                            </p>
                          </div>
                          <CheckCircle className="w-5 h-5 text-[#0F8F4F] flex-shrink-0" />
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Download Actions */}
                <div className="p-6 sm:p-8">
                  {convertResult?.ocrUsed && (
                    <div className="mb-4 bg-amber-50 border border-amber-200 rounded-xl p-3 text-sm text-amber-900">
                      {t.ocrNote}
                    </div>
                  )}
                  <button
                    onClick={handleDownload}
                    disabled={downloading}
                    className="group relative w-full bg-gradient-to-r from-[#14130F] to-[#14130F] text-white py-4 sm:py-5 px-6 rounded-xl font-semibold text-base sm:text-lg transition-all duration-300 disabled:opacity-60 disabled:cursor-not-allowed flex items-center justify-center gap-3 shadow-lg hover:shadow-xl hover:from-[#2B5BFF] hover:to-[#2B5BFF] overflow-hidden"
                  >
                    <div className="absolute inset-0 btn-shimmer"></div>
                    {downloading ? (
                      <>
                        <div className="w-5 h-5 border-2 border-white/30 border-t-white rounded-full animate-spin"></div>
                        <span className="relative">{t.downloadingButton}</span>
                      </>
                    ) : downloadComplete ? (
                      <>
                        <CheckCircle className="w-5 h-5" />
                        <span className="relative">{t.downloadComplete}</span>
                      </>
                    ) : (
                      <>
                        <Download className="w-5 h-5 group-hover:animate-bounce" />
                        <span className="relative">
                          {files.length > 1 ? t.downloadAllButton : t.downloadButton}
                        </span>
                        <ArrowRight className="w-4 h-4 opacity-0 -ml-2 group-hover:opacity-100 group-hover:ml-0 transition-all duration-300" />
                      </>
                    )}
                  </button>

                  {/* Stats */}
                  <div className="grid grid-cols-3 gap-3 mt-6">
                    <div className="text-center p-4 bg-[#F7F5F0] rounded-xl border border-[#14130F]/15">
                      <div className=" text-2xl sm:text-3xl font-bold text-[#14130F]">{fileCount}</div>
                      <div className=" text-xs text-slate-500 mt-1">
                        {t.filesLabel.replace("{plural}", fileCount > 1 ? "s" : "")}
                      </div>
                    </div>
                    <div className="text-center p-4 bg-[#F7F5F0] rounded-xl border border-[#14130F]/15">
                      <div className=" text-2xl sm:text-3xl font-bold text-[#0F8F4F]">XLSX</div>
                      <div className=" text-xs text-slate-500 mt-1">{t.formatLabel}</div>
                    </div>
                    <div className="text-center p-4 bg-[#F7F5F0] rounded-xl border border-[#14130F]/15">
                      <div className=" text-2xl sm:text-3xl font-bold text-[#14130F]">100%</div>
                      <div className=" text-xs text-slate-500 mt-1">{t.freeLabel}</div>
                    </div>
                  </div>

                  {/* Secondary Actions */}
                  <div className="flex items-center gap-3 mt-6 pt-6 border-t border-[#14130F]/15">
                    <button
                      onClick={handleConvertAnother}
                      className="flex-1 py-3 px-4 rounded-xl font-medium text-sm bg-[#F7F5F0] hover:bg-[#F7F5F0] transition-colors flex items-center justify-center gap-2 text-slate-700"
                    >
                      <RefreshCw className="w-4 h-4" />
                      <span>{t.convertMore}</span>
                    </button>
                    <button
                      onClick={handleShare}
                      className="py-3 px-4 rounded-xl font-medium text-sm bg-[#F7F5F0] hover:bg-[#F7F5F0] transition-colors flex items-center justify-center gap-2 text-slate-700"
                    >
                      <Share2 className="w-4 h-4" />
                    </button>
                    <button
                      onClick={handlePrint}
                      disabled={printing}
                      title={t.printLabel}
                      className="py-3 px-4 rounded-xl font-medium text-sm bg-[#F7F5F0] hover:bg-[#F7F5F0] transition-colors flex items-center justify-center gap-2 text-slate-700 disabled:opacity-60"
                    >
                      {printing ? <div className="w-4 h-4 border-2 border-slate-400 border-t-transparent rounded-full animate-spin" /> : <Printer className="w-4 h-4" />}
                    </button>
                    <button
                      onClick={handleDelete}
                      title={t.deleteLabel}
                      className="py-3 px-4 rounded-xl font-medium text-sm bg-[#FFDCDC] hover:bg-[#FFDCDC] transition-colors flex items-center justify-center gap-2 text-[#D6293E]"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                    <button
                      onClick={handleCopyLink}
                      className="py-3 px-4 rounded-xl font-medium text-sm bg-[#F7F5F0] hover:bg-[#F7F5F0] transition-colors flex items-center justify-center gap-2 text-slate-700"
                    >
                      {copied ? <CheckCircle className="w-4 h-4 text-[#0F8F4F]" /> : <Copy className="w-4 h-4" />}
                    </button>
                  </div>
                  {/* ── Upgrade upsell ── */}
                  <UpgradeUpsell className="mt-4" />

                  <EmailCapture className="mt-3" />
                </div>
              </div>

              {/* Features Grid */}
              <div className="grid grid-cols-2 gap-4">
                {[
                  { icon: Table,       title: t.downloadFeature1Title, desc: t.downloadFeature1Desc, color: "bg-[#14130F]" },
                  { icon: Sparkles,    title: t.downloadFeature2Title, desc: t.downloadFeature2Desc, color: "bg-[#14130F]" },
                  { icon: Shield,      title: t.downloadFeature3Title, desc: t.downloadFeature3Desc, color: "bg-slate-600" },
                  { icon: Zap,         title: t.downloadFeature4Title, desc: t.downloadFeature4Desc, color: "bg-amber-500" },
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
                  <h3 className=" text-lg font-semibold text-[#14130F]">{t.moreToolsTitle}</h3>
                </div>
                <div className="p-6">
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                    {[
                      { name: t.moreTool1Name, desc: t.moreTool1Desc, href: "/excel-to-pdf",  color: "bg-[#14130F]" },
                      { name: t.moreTool2Name, desc: t.moreTool2Desc, href: "/pdf-to-word",   color: "bg-[#14130F]" },
                      { name: t.moreTool3Name, desc: t.moreTool3Desc, href: "/merge-pdf",     color: "bg-[#14130F]" },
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
                          {t.tryNow}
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
              <div className="bg-white rounded-2xl border border-[#14130F]/15 p-3">
                <PromoBanner slot={0} />
              </div>

              {/* Sidebar Ad 2 */}
              <div className="bg-white rounded-2xl border border-[#14130F]/15 p-3">
                <PromoBanner slot={1} />
              </div>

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
    props: { messages: getPageMessages(locale, ["pdfToExcel"]) },
    revalidate: 86400,
  }
}