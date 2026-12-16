import { useState, useEffect, useRef } from "react"
import { useLocalizedRouter } from "../../lib/useLocalizedRouter"
import Layout from "../../components/Layout"
import ContinueWith from "../../components/ContinueWith"
import UpgradeUpsell from "../../components/UpgradeUpsell"
import EmailCapture from "../../components/EmailCapture"
import SEOHead from "../../components/SEOHead"
import { useTranslations } from "../../lib/i18n"
import { getPageMessages } from '../../lib/i18nLoader'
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
  ArrowRight,
  Lock,
  Timer,
  Minimize2,
  TrendingDown,
  Printer,
  Trash2,
} from "lucide-react"
import Link from "next/link"
import { useAuth } from "../../context/AuthContext"
import { useIsIndia } from "../../hooks/useIsIndia"
import HeaderAd from "../../components/HeaderAd"
import PromoBanner from "../../components/PromoBanner"
import SidebarAd from "../../components/SidebarAd"
import { printBlob, printFile } from "../../lib/fileActions"
import CompressVerify from "../../components/CompressVerify"
import { loadStash, clearStash } from "../../lib/fileStash"

export default function DownloadCompressPdf() {
  const router = useLocalizedRouter()
  const { jobId } = router.query
  const { t, locale } = useTranslations()

  const routerRef = useRef(router)
  useEffect(() => { routerRef.current = router })
  const [compressResult, setCompressResult] = useState(null)
  const [downloading, setDownloading] = useState(false)
  const [showSuccess, setShowSuccess] = useState(false)
  const [downloadComplete, setDownloadComplete] = useState(false)
  const [copied, setCopied] = useState(false)
  const [countdown, setCountdown] = useState(3600)
  const [mounted, setMounted] = useState(false)
  const [useCount, setUseCount] = useState(0)
  const [printing, setPrinting] = useState(false)
  const [downloadedBlob, setDownloadedBlob] = useState(null)
  const [expired, setExpired] = useState(false)
  const [downloadError, setDownloadError] = useState("")
  const [originals, setOriginals] = useState(null)        // original files kept in this browser (IndexedDB)
  const [originalsChecked, setOriginalsChecked] = useState(false)

  // Upsell — auth + india detection
  const { user } = useAuth()
  const { isIndia } = useIsIndia()
  const isPaidUser = ['starter', 'pro', 'agency', 'enterprise'].includes(user?.plan)

  useEffect(() => {
    setMounted(true)
    // On a reload / shared link the query is empty until the router is ready;
    // redirecting before that sent every refresh back to the upload page.
    if (!router.isReady) return
    // Only trust the stored result if it belongs to THIS job — an earlier
    // compress in the same tab left a stale one that showed the wrong stats.
    let result = null
    try { result = JSON.parse(sessionStorage.getItem("pdfCompressResult") || "null") } catch (_) {}
    if (result && jobId && result.jobId && result.jobId !== jobId) result = null
    if (result) {
      setCompressResult(result)
      setTimeout(() => setShowSuccess(true), 100)
    } else if (jobId) {
      // Session lost (e.g. page refresh, shared link) — fetch metadata from API
      const { hostname, protocol } = window.location
      const API_URL = (hostname === 'localhost' || hostname === '127.0.0.1')
        ? (process.env.NEXT_PUBLIC_API_URL || 'http://localhost:5011')
        : `${protocol}//${hostname}`
      fetch(`${API_URL}/api/compress-meta/${jobId}`)
        .then(r => r.ok ? r.json() : null)
        .then(meta => {
          if (meta) {
            setCompressResult(meta)
            setTimeout(() => setShowSuccess(true), 100)
          } else {
            routerRef.current.push("/compress-pdf")
          }
        })
        .catch(() => routerRef.current.push("/compress-pdf"))
    } else {
      routerRef.current.push("/compress-pdf")
    }
  }, [jobId, router.isReady]) // eslint-disable-line react-hooks/exhaustive-deps

  // Files are deleted 1 h after the job was created (jobId starts with its
  // timestamp) — not 1 h after this page was opened or reloaded.
  useEffect(() => {
    const ts = parseInt(String(jobId || "").split("-")[0], 10)
    if (ts > 1e12) setCountdown(Math.max(0, Math.floor(3600 - (Date.now() - ts) / 1000)))
  }, [jobId])

  useEffect(() => {
    if (!jobId) return
    let dead = false
    loadStash(String(jobId)).then((f) => { if (!dead) { setOriginals(f); setOriginalsChecked(true) } })
    return () => { dead = true }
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

  const formatFileSize = (bytes) => {
    if (bytes >= 1024 * 1024) {
      return (bytes / (1024 * 1024)).toFixed(2) + " " + t('compressPdf.unitMB')
    }
    return (bytes / 1024).toFixed(1) + " " + t('compressPdf.unitKB')
  }

  const handleDownload = async () => {
    if (!jobId) return
    setDownloading(true)

    try {
      const { hostname, protocol } = window.location
      const API_URL = (hostname === 'localhost' || hostname === '127.0.0.1')
        ? (process.env.NEXT_PUBLIC_API_URL || 'http://localhost:5011')
        : `${protocol}//${hostname}`

      const downloadUrl = `${API_URL}/api/download-compressed/${jobId}`
      const response = await fetch(downloadUrl)
      if (response.status === 404) { setExpired(true); return }
      if (!response.ok) throw new Error("Download failed")

      const blob = await response.blob()
      setDownloadedBlob(blob)  // reuse for print
      const url = window.URL.createObjectURL(blob)
      const link = document.createElement("a")
      link.href = url

      // The old /filename="?(.+)"?/ grabbed the closing quote and the whole
      // `; filename*=UTF-8''…` part, so files saved with a mangled name.
      link.download = displayName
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
      setDownloadError(t('compressPdf.download.errorFailed'))
    } finally {
      setDownloading(false)
    }
  }

  const handleCompressAnother = () => {
    if (jobId) clearStash(String(jobId))
    sessionStorage.removeItem("uploadedPdfFiles")
    sessionStorage.removeItem("pdfCompressResult")
    sessionStorage.removeItem("compressionLevel")
    router.push("/compress-pdf")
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
          title: t('compressPdf.download.shareTitle'),
          text: t('compressPdf.download.shareText'),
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
        await printFile(`${API_URL}/api/download-compressed/${compressResult?.jobId}`)
      }
    } catch (err) {
      console.error("Print error:", err)
    } finally {
      setPrinting(false)
    }
  }

  const handleDelete = () => {
    if (!window.confirm(t("fileActions.deleteConfirm"))) return
    if (jobId) clearStash(String(jobId))
    sessionStorage.removeItem("uploadedPdfFiles")
    sessionStorage.removeItem("pdfCompressResult")
    sessionStorage.removeItem("compressionLevel")
    router.push("/compress-pdf")
  }

  if (!compressResult && !jobId) {
    return (
      <Layout>
        <SEOHead
          title={`${t("compressPdf.download.compressionComplete")} | SmallPDF.us`}
          description="Download your compressed PDF files."
          noIndex={true}
        />
        <div className="min-h-screen flex items-center justify-center bg-[#F7F5F0] text-[#14130F]" style={{ fontFamily: "'Sora','Instrument Sans',system-ui,sans-serif" }}>
          <div className="text-center">
            <div className="relative w-12 h-12 mx-auto mb-4">
              <div className="absolute inset-0 border-[3px] border-[#14130F]/10 rounded-full"></div>
              <div className="absolute inset-0 border-[3px] border-t-[#14130F] rounded-full animate-spin"></div>
            </div>
            <p className="text-[#14130F]/65 font-medium text-sm">{t('compressPdf.preparingFiles')}</p>
          </div>
        </div>
      </Layout>
    )
  }

  const fileCount = compressResult?.fileCount || 1
  // Show the name the file will actually download as (the backend keeps the
  // original name). fileName comes from the preview page; the compress-meta
  // fallback (refresh / shared link) has the stored "<ts>-compressed-" name.
  const displayName = fileCount > 1
    ? 'compressed-pdfs.zip'
    : (compressResult?.fileName
      || compressResult?.files?.[0]?.filename?.replace(/^\d+-compressed-/, '')
      || 'compressed-document.pdf')
  const originalSize = compressResult?.totalOriginalSize || 0
  const compressedSize = compressResult?.compressedSize || 0
  const savings = originalSize > 0 ? Math.round((1 - compressedSize / originalSize) * 100) : 0
  const savingsDisplay = savings <= 0 ? '< 1' : savings
  const alreadyOptimized = savings <= 0

  return (
    <Layout title="Download Compressed PDF - SmallPDF.us" description="Download your compressed PDF files">
      <SEOHead
        title={`${t("compressPdf.download.compressionComplete")} | SmallPDF.us`}
        description="Download your compressed PDF files."
        noIndex={true}
      />
      <style jsx global>{`
        @keyframes checkmark-draw { 0% { stroke-dashoffset: 24; } 100% { stroke-dashoffset: 0; } }
        @keyframes fade-up { 0% { opacity: 0; transform: translateY(16px); } 100% { opacity: 1; transform: translateY(0); } }
        @keyframes shimmer { 0% { background-position: -200% 0; } 100% { background-position: 200% 0; } }
        .animate-checkmark { animation: checkmark-draw 0.4s ease-out 0.3s forwards; stroke-dasharray: 24; stroke-dashoffset: 24; }
        .animate-fade-up { animation: fade-up 0.5s ease-out forwards; }
        .animate-fade-up-delay-1 { animation: fade-up 0.5s ease-out 0.1s forwards; opacity: 0; }
        .animate-fade-up-delay-2 { animation: fade-up 0.5s ease-out 0.2s forwards; opacity: 0; }
        .btn-shimmer { background: linear-gradient(90deg, transparent, rgba(255,255,255,0.2), transparent); background-size: 200% 100%; animation: shimmer 2s infinite; }
        @media (prefers-reduced-motion: reduce) { .btn-shimmer { animation: none; } }
      `}</style>

      {/* Homepage look (cream / ink), same as the compress-pdf upload page. 2026-12-15 */}
      <div className="bg-[#F7F5F0] text-[#14130F]" style={{ fontFamily: "'Sora','Instrument Sans',system-ui,sans-serif" }}>


      {/* Header Ad */}
      <div className="px-4 pt-6">
        <div className="max-w-6xl mx-auto">
          <HeaderAd />
        </div>
      </div>

      {/* Success Header */}
      <div className="border-b border-[#14130F]/10">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8">
          <div className="flex flex-col sm:flex-row items-center justify-between gap-4">
            <div className="flex items-center gap-4">
              <div className={`relative flex-shrink-0 ${mounted ? "animate-fade-up" : ""}`}>
                <div className="w-14 h-14 bg-[#C6F432] rounded-2xl flex items-center justify-center">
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
                <h1 className="text-xl sm:text-3xl font-extrabold tracking-tight">
                  {t('compressPdf.download.compressionComplete')}
                </h1>
                <p className="text-[#14130F]/65 text-sm">
                  {fileCount} PDF{fileCount > 1 ? "s" : ""} {t('compressPdf.download.compressedSuccess')}
                </p>
              </div>
            </div>

            <div className={`flex items-center gap-2 ${mounted ? "animate-fade-up-delay-2" : "opacity-0"}`}>
              <div className="inline-flex items-center gap-1.5 bg-white border border-[#14130F]/15 px-3 py-1.5 rounded-full text-xs font-semibold">
                <Timer className="w-3.5 h-3.5" />
                <span>{formatTime(countdown)}</span>
              </div>
              <div className="inline-flex items-center gap-1.5 bg-white border border-[#14130F]/15 px-3 py-1.5 rounded-full text-xs font-semibold">
                <Lock className="w-3.5 h-3.5" />
                <span>{t('compressPdf.download.secure')}</span>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Main Content */}
      <div className="py-8 sm:py-12 px-4">
        <div className="max-w-6xl mx-auto">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-8">
            {/* Main Download Section */}
            <div className="lg:col-span-8 space-y-6">
              <div className="bg-white rounded-[28px] border-2 border-[#14130F] overflow-hidden shadow-[0_28px_60px_-24px_rgba(20,19,15,0.35)]">
                {/* File Header */}
                <div className="bg-[#14130F] px-6 py-5">
                  <div className="flex items-center gap-4">
                    <div className="w-14 h-14 bg-white/10 rounded-2xl flex items-center justify-center flex-shrink-0">
                      <Minimize2 className="w-7 h-7 text-white" />
                    </div>
                    <div className="flex-1 min-w-0">
                      <h2 className="text-lg sm:text-xl font-bold text-white truncate">
                        {displayName}
                      </h2>
                      <div className="flex items-center gap-3 mt-1.5">
                        <span className="inline-flex items-center gap-1.5 bg-[#C6F432] text-[#14130F] px-2.5 py-0.5 rounded-full text-xs font-bold">
                          <span className="w-1.5 h-1.5 bg-[#14130F] rounded-full"></span>
                          {t('compressPdf.download.readyStatus')}
                        </span>
                        <span className="text-white/60 text-sm">
                          {fileCount} {t('compressPdf.download.files')} PDF{fileCount > 1 ? "s" : ""}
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
                    className="group relative w-full bg-[#14130F] text-white py-4 sm:py-5 px-6 rounded-full font-bold text-base sm:text-lg transition-all duration-300 disabled:opacity-60 disabled:cursor-not-allowed flex items-center justify-center gap-3 hover:bg-[#2B5BFF] overflow-hidden focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-[#14130F] focus-visible:ring-offset-2"
                  >
                    <div className="absolute inset-0 btn-shimmer"></div>
                    {downloading ? (
                      <>
                        <div className="w-5 h-5 border-2 border-white/30 border-t-white rounded-full animate-spin"></div>
                        <span className="relative">{t('compressPdf.download.preparingDownload')}</span>
                      </>
                    ) : downloadComplete ? (
                      <>
                        <CheckCircle className="w-5 h-5" />
                        <span className="relative">{t('compressPdf.download.downloadedSuccess')}</span>
                      </>
                    ) : (
                      <>
                        <Download className="w-5 h-5 group-hover:animate-bounce" />
                        <span className="relative">{fileCount > 1 ? t('compressPdf.download.downloadBtnPlural') : t('compressPdf.download.downloadBtn')}</span>
                        <ArrowRight className="w-4 h-4 opacity-0 -ml-2 group-hover:opacity-100 group-hover:ml-0 transition-all duration-300" />
                      </>
                    )}
                  </button>

                  {(expired || downloadError) && (
                    <div role="alert" className="mt-4 bg-[#FFDCDC] rounded-2xl p-4 text-sm font-medium text-[#14130F]">
                      <p>{expired ? t('compressPdf.download.errorExpired') : downloadError}</p>
                      {expired && (
                        <button onClick={handleCompressAnother} className="mt-2 font-semibold underline">
                          {t('compressPdf.download.compressMore')}
                        </button>
                      )}
                    </div>
                  )}

                  {/* Before → after */}
                  {originalSize > 0 && compressedSize > 0 && (
                    <div className="mt-6 rounded-[20px] bg-[#F7F5F0] p-4">
                      <div className="flex items-end justify-between gap-3 mb-3">
                        <div className="min-w-0">
                          <div className="text-xs text-[#14130F]/55">{t('compressPdf.download.originalSize')}</div>
                          <div className="text-lg font-bold text-[#14130F]/40 line-through decoration-2">{formatFileSize(originalSize)}</div>
                        </div>
                        <ArrowRight className="w-5 h-5 text-[#14130F]/40 mb-1.5 flex-shrink-0" />
                        <div className="min-w-0 text-right">
                          <div className="text-xs text-[#14130F]/55">{t('compressPdf.download.compressedSize')}</div>
                          <div className="text-2xl font-extrabold text-[#0F8F4F]">{formatFileSize(compressedSize)}</div>
                        </div>
                      </div>
                      <div className="h-2.5 bg-white rounded-full overflow-hidden border border-[#14130F]/10">
                        <div
                          className="h-full rounded-full bg-[#0F8F4F]"
                          style={{ width: `${Math.max(3, Math.min(100, (compressedSize / originalSize) * 100))}%` }}
                        />
                      </div>
                      <p className="text-xs text-[#14130F]/65 mt-2">
                        {alreadyOptimized
                          ? t('compressPdf.download.alreadyOptimizedDesc')
                          : t('compressPdf.download.savedBytes', { size: formatFileSize(originalSize - compressedSize) })}
                      </p>
                    </div>
                  )}

                  {/* Check the result: sizes, limit pass/fail, readable preview, change target / remove pages */}
                  {compressResult && (
                    <CompressVerify result={compressResult} jobId={jobId} originals={originals} originalsChecked={originalsChecked} />
                  )}

                  {/* Stats */}
                  <div className="grid grid-cols-3 gap-3 mt-6">
                    <div className="text-center p-4 bg-[#F7F5F0] rounded-2xl">
                      <div className="text-2xl sm:text-3xl font-extrabold">{fileCount}</div>
                      <div className="text-xs text-[#14130F]/55 mt-1">{t('compressPdf.download.files')}</div>
                    </div>
                    <div className="text-center p-4 rounded-2xl bg-[#D5F1DE]">
                      <div className="text-2xl sm:text-3xl font-extrabold text-[#0F8F4F]">{savingsDisplay}%</div>
                      <div className="text-xs text-[#14130F]/55 mt-1">{alreadyOptimized ? t('compressPdf.download.alreadyOptimized') : t('compressPdf.download.smaller')}</div>
                    </div>
                    <div className="text-center p-4 bg-[#F7F5F0] rounded-2xl">
                      <div className="text-2xl sm:text-3xl font-extrabold">{t('compressPdf.download.format')}</div>
                      <div className="text-xs text-[#14130F]/55 mt-1">{t('compressPdf.download.format')}</div>
                    </div>
                  </div>

                  {/* Secondary Actions */}
                  <div className="flex items-center gap-3 mt-6 pt-6 border-t border-[#14130F]/10">
                    <button
                      onClick={handleCompressAnother}
                      className="flex-1 py-3 px-4 rounded-full font-bold text-sm border-2 border-[#14130F] hover:bg-[#14130F] hover:text-white transition-colors flex items-center justify-center gap-2"
                    >
                      <RefreshCw className="w-4 h-4" />
                      <span>{t('compressPdf.download.compressMore')}</span>
                    </button>
                    <button
                      onClick={handleShare}
                      className="py-3 px-4 rounded-full font-medium text-sm border-2 border-[#14130F]/15 hover:border-[#14130F] transition-colors flex items-center justify-center gap-2"
                    >
                      <Share2 className="w-4 h-4" />
                    </button>
                    <button
                      onClick={handlePrint}
                      disabled={printing}
                      title={t("fileActions.print")}
                      className="py-3 px-4 rounded-full font-medium text-sm border-2 border-[#14130F]/15 hover:border-[#14130F] transition-colors flex items-center justify-center gap-2 disabled:opacity-60"
                    >
                      {printing ? <div className="w-4 h-4 border-2 border-[#14130F]/40 border-t-transparent rounded-full animate-spin" /> : <Printer className="w-4 h-4" />}
                    </button>
                    <button
                      onClick={handleDelete}
                      title={t("fileActions.delete")}
                      aria-label={t("fileActions.delete")}
                      className="py-3 px-4 rounded-full font-medium text-sm border-2 border-[#14130F]/15 hover:border-[#D6293E] transition-colors flex items-center justify-center gap-2 text-[#D6293E]"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                    <button
                      onClick={handleCopyLink}
                      className="py-3 px-4 rounded-full font-medium text-sm border-2 border-[#14130F]/15 hover:border-[#14130F] transition-colors flex items-center justify-center gap-2"
                    >
                      {copied ? <CheckCircle className="w-4 h-4 text-[#0F8F4F]" /> : <Copy className="w-4 h-4" />}
                    </button>
                  </div>
                  <ContinueWith current="compress-pdf" blob={downloadedBlob} getUrl={() => `/api/download-compressed/${compressResult?.jobId}`} fileName={"compressed.pdf"} />
                  {/* ── Upgrade upsell ── */}
                  <UpgradeUpsell className="mt-4" />

                  <EmailCapture className="mt-3" />
                </div>
              </div>

              {/* Features Grid */}
              <div className="grid grid-cols-2 gap-4">
                {[
                  {
                    icon: TrendingDown,
                    title: t('compressPdf.download.sizeReduced'),
                    desc: alreadyOptimized ? t('compressPdf.download.alreadyOptimized') : `${savingsDisplay}% ${t('compressPdf.download.smaller')}`,
                    color: "",
                  },
                  { icon: Zap,       title: t('compressPdf.download.fastProcessing'),  desc: t('compressPdf.download.fastProcessingDesc'),    color: "" },
                  { icon: Shield,    title: t('compressPdf.download.securePrivate'),    desc: t('compressPdf.download.securePrivateDesc'),     color: "" },
                  { icon: FileText,  title: t('compressPdf.download.fullyFunctional'), desc: t('compressPdf.download.fullyFunctionalDesc'),   color: "" },
                ].map((item, i) => (
                  <div key={i} className="bg-white p-5 rounded-[24px] border-2 border-[#14130F]/10">
                    <div className="w-10 h-10 bg-[#D5F1DE] rounded-xl flex items-center justify-center mb-3">
                      <item.icon className="w-5 h-5 text-[#0F8F4F]" />
                    </div>
                    <h3 className="font-bold mb-1">{item.title}</h3>
                    <p className="text-sm text-[#14130F]/65">{item.desc}</p>
                  </div>
                ))}
              </div>

              {/* More Tools */}
              <div className="bg-white rounded-[28px] border-2 border-[#14130F]/10 overflow-hidden">
                <div className="px-6 py-4 border-b border-[#14130F]/10">
                  <h3 className="text-lg font-extrabold tracking-tight">{t('compressPdf.download.exploreTools')}</h3>
                </div>
                <div className="p-6">
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                    {[
                      {
                        name: t('compressPdf.download.tool1Name'),
                        desc: t('compressPdf.download.tool1Desc'),
                        href: "/merge-pdf",
                        color: "",
                      },
                      { name: t('compressPdf.download.tool2Name'), desc: t('compressPdf.download.tool2Desc'), href: "/pdf-to-png",   color: "" },
                      { name: t('compressPdf.download.tool3Name'), desc: t('compressPdf.download.tool3Desc'), href: "/png-to-webp",  color: "" },
                    ].map((tool) => (
                      <a
                        key={tool.name}
                        href={tool.href}
                        className="group p-4 rounded-[20px] border-2 border-[#14130F]/10 hover:border-[#14130F] transition-all duration-300 bg-[#F7F5F0]"
                      >
                        <div
                          className="w-10 h-10 bg-white rounded-xl flex items-center justify-center mb-3"
                        >
                          <FileText className="w-5 h-5 text-[#14130F]" />
                        </div>
                        <h4 className="font-bold mb-0.5">{tool.name}</h4>
                        <p className="text-sm text-[#14130F]/60 mb-2">{tool.desc}</p>
                        <span className="inline-flex items-center text-sm font-bold">
                          {t('compressPdf.download.tryNow')}
                          <ChevronRight className="w-4 h-4 ml-0.5 group-hover:translate-x-1 transition-transform" />
                        </span>
                      </a>
                    ))}
                  </div>
                </div>
              </div>
              {/* Mid-content Ad */}
              <div className="p-3">
              </div>

            </div>

            {/* Sidebar */}
            <div className="lg:col-span-4 space-y-6">

              {/* Sidebar ad 300x600 (desktop only) */}
              <SidebarAd />

              {/* Sidebar Ad */}
              <div className="bg-white rounded-[24px] border-2 border-[#14130F]/10 p-3">
                <PromoBanner slot={0} />
              </div>

              {/* Sidebar Ad 2 */}
              <div className="bg-white rounded-[24px] border-2 border-[#14130F]/10 p-3">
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
    props: { messages: getPageMessages(locale, ["compressPdf"]) },
    revalidate: 86400,
  }
}
