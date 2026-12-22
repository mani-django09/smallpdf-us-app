import { useKoreanCopy } from '../../lib/i18n'
import { getApiUrl } from '../../lib/getApiUrl'
import useCopyLink from '../../hooks/useCopyLink'
import useOutput, { PREVIEW } from '../../hooks/useOutput'
import { useState, useEffect } from "react"
import { useLocalizedRouter } from "../../lib/useLocalizedRouter"
import Layout from "../../components/Layout"
import ContinueWith from "../../components/ContinueWith"
import PrivacyNotice from "../../components/PrivacyNotice"
import ResultTools from "../../components/ResultTools"
import UpgradeUpsell from "../../components/UpgradeUpsell"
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
  Minimize2,
  TrendingDown,
  Printer,
  RotateCcw,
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
  const ui = useKoreanCopy()
  const router = useLocalizedRouter()
  const { jobId } = router.query
  const { t, locale } = useTranslations()

  const [loadError, setLoadError] = useState(null)
  const [attempt, setAttempt] = useState(0)
  const [compressResult, setCompressResult] = useState(null)
  const [downloading, setDownloading] = useState(false)
  const [showSuccess, setShowSuccess] = useState(false)
  const [downloadComplete, setDownloadComplete] = useState(false)
  const { copied, handleCopyLink, copyLabel } = useCopyLink()
  const [mounted, setMounted] = useState(false)
  const [printing, setPrinting] = useState(false)
  const output = useOutput()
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
    if (!router.isReady) return
    if (typeof jobId !== 'string' || !/^[a-zA-Z0-9_-]+$/.test(jobId)) {
      setLoadError('download.errorMessage')
      return
    }
    const controller = new AbortController()
    let active = true
    const timeout = setTimeout(() => controller.abort(), 15000)
    async function load() {
      let local
      try { local = JSON.parse(sessionStorage.getItem('pdfCompressResult')) } catch {}
      try {
        // Revalidate on refresh too. A tab can outlive the server file.
        const response = await fetch(getApiUrl() + '/api/compress-meta/' + jobId, {
          signal: controller.signal, cache: 'no-store',
        })
        if (!active) return
        if ([404, 410].includes(response.status)) {
          setLoadError('download.errorMessage')
          return
        }
        if (!response.ok) throw new Error(ui('metadata unavailable'))
        const meta = await response.json()
        if (meta?.jobId !== jobId || !meta.success) throw new Error(ui('invalid metadata'))
        if (active) {
          setCompressResult(local?.jobId === jobId ? local : meta)
          setShowSuccess(true)
        }
      } catch {
        if (active) setLoadError('recovery.network')
      } finally {
        clearTimeout(timeout)
      }
    }
    load()
    return () => { active = false; clearTimeout(timeout); controller.abort() }
  }, [jobId, router.isReady, attempt, ui])

  useEffect(() => {
    if (!jobId) return
    let dead = false
    loadStash(String(jobId)).then((f) => { if (!dead) { setOriginals(f); setOriginalsChecked(true) } })
    return () => { dead = true }
  }, [jobId])

  const formatFileSize = (bytes) => {
    if (bytes >= 1024 * 1024) {
      return (bytes / (1024 * 1024)).toFixed(2) + " " + t('compressPdf.unitMB')
    }
    return (bytes / 1024).toFixed(1) + " " + t('compressPdf.unitKB')
  }

  const handleDownload = async (mode) => {
    if (!jobId) return
    setDownloadError("")
    setDownloading(true)

    try {
      const { hostname, protocol } = window.location
      const API_URL = (hostname === 'localhost' || hostname === '127.0.0.1')
        ? (process.env.NEXT_PUBLIC_API_URL || 'http://localhost:5011')
        : `${protocol}//${hostname}`

      const downloadUrl = `${API_URL}/api/download-compressed/${jobId}`
      const response = await output.read(downloadUrl)
      if ([404, 410].includes(response.status)) { setExpired(true); return }
      if (!response.ok) throw new Error(ui("Download failed"))

      const blob = await response.blob()
      setDownloadedBlob(blob)  // reuse for print
      const url = window.URL.createObjectURL(blob)
      const link = document.createElement("a")
      link.href = url

      // The old /filename="?(.+)"?/ grabbed the closing quote and the whole
      // `; filename*=UTF-8''…` part, so files saved with a mangled name.
      link.download = displayName
      if (output.prepare(link, mode)) return { name: link.download }
      document.body.appendChild(link)
      link.click()
      document.body.removeChild(link)
      window.URL.revokeObjectURL(url)

      setDownloadComplete(true)
      setTimeout(() => setDownloadComplete(false), 3000)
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

  const handleReset = () => {
    if (window.confirm(t("fileActions.deleteConfirm"))) clearResult()
  }

  const clearResult = () => {
    if (jobId) clearStash(String(jobId))
    sessionStorage.removeItem("uploadedPdfFiles")
    sessionStorage.removeItem("pdfCompressResult")
    sessionStorage.removeItem("compressionLevel")
    router.push("/compress-pdf")
  }

  if (loadError || expired) {
    return (
      <Layout>
        <SEOHead title={t('download.errorHeading')} noIndex />
        <section className="mx-auto max-w-lg px-5 py-20 text-center">
          <h1 role="alert" className="mb-6 text-lg font-bold">{t(loadError || 'download.errorMessage')}</h1>
          {loadError === 'recovery.network' && (
            <button className="mb-4 rounded-full bg-black px-5 py-3 text-white"
              onClick={() => { setLoadError(null); setAttempt(n => n + 1) }}>
              {t('recovery.retry')}
            </button>
          )}
          <button className="block mx-auto underline" onClick={() => router.replace('/compress-pdf')}>
            {t('compressPdf.download.compressMore')}
          </button>
        </section>
      </Layout>
    )
  }

  if (!compressResult) {
    return (
      <Layout>
        <SEOHead
          title={`${t("compressPdf.download.compressionComplete")} | SmallPDF.us`}
          description={ui("Download your compressed PDF files.")}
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
    <Layout title={ui("Download Compressed PDF - SmallPDF.us")} description={ui("Download your compressed PDF files")}>
      <SEOHead
        title={`${t("compressPdf.download.compressionComplete")} | SmallPDF.us`}
        description={ui("Download your compressed PDF files.")}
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

                  {downloadError && (
                    <div role="alert" className="mt-4 bg-[#FFDCDC] rounded-2xl p-4 text-sm font-medium text-[#14130F]">
                      <p>{ui(downloadError, 'Request failed')}</p>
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
                      onClick={handleShare} aria-label={t('resultTools.share')}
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
                      onClick={handleReset}
                      title={t("fileActions.delete")}
                      aria-label={t("fileActions.delete")}
                      className="py-3 px-4 rounded-full font-medium text-sm border-2 border-[#14130F]/15 hover:border-[#D6293E] transition-colors flex items-center justify-center gap-2 text-[#D6293E]"
                    >
                      <RotateCcw className="w-4 h-4" />
                    </button>
                    <button
                      onClick={handleCopyLink}
                      aria-label={copyLabel} title={copyLabel}
                      className="py-3 px-4 rounded-full font-medium text-sm border-2 border-[#14130F]/15 hover:border-[#14130F] transition-colors flex items-center justify-center gap-2"
                    >
                      {copied ? <CheckCircle className="w-4 h-4 text-[#0F8F4F]" /> : <Copy className="w-4 h-4" />}
                    </button>
                  </div>
                  <PrivacyNotice className="mt-4" result={compressResult} onDeleted={clearResult} />
                  <ResultTools output={output} busy={!!downloading} prepare={() => handleDownload(PREVIEW)} current="compress-pdf" blob={downloadedBlob} />
                  <ContinueWith current="compress-pdf" blob={downloadedBlob} getUrl={() => `/api/download-compressed/${compressResult?.jobId}`} fileName={"compressed.pdf"} />
                  {/* ── Upgrade upsell ── */}
                  <UpgradeUpsell className="mt-4" />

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
                  { icon: Shield,    title: t('compressPdf.download.securePrivate'),    desc: t('limits.privacy.inline'),     color: "" },
                  { icon: FileText,  title: t('compressPdf.download.fullyFunctional'), desc: t('compressPdf.download.fullyFunctionalDesc'),   color: "" },
                ].map((item, i) => (
                  <div key={i} className="bg-white p-5 rounded-[24px] border-2 border-[#14130F]/10">
                    <div className="w-10 h-10 bg-[#D5F1DE] rounded-xl flex items-center justify-center mb-3">
                      <item.icon className="w-5 h-5 text-[#0F8F4F]" />
                    </div>
                    <h3 className="font-bold mb-1">{ui(item.title)}</h3>
                    <p className="text-sm text-[#14130F]/65">{ui(item.desc)}</p>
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
                        <h4 className="font-bold mb-0.5">{ui(tool.name)}</h4>
                        <p className="text-sm text-[#14130F]/60 mb-2">{ui(tool.desc)}</p>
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
