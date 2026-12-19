import PrivacyNotice from "../../components/PrivacyNotice"
import { useState, useEffect } from "react"
import { useLocalizedRouter } from "../../lib/useLocalizedRouter"
import Layout from "../../components/Layout"
import ContinueWith from "../../components/ContinueWith"
import ResultTools from "../../components/ResultTools"
import UpgradeUpsell from "../../components/UpgradeUpsell"
import EmailCapture from "../../components/EmailCapture"
import SEOHead from "../../components/SEOHead"
import { useTranslations } from "../../lib/i18n"
import { getPageMessages } from '../../lib/i18nLoader'
import {
  Download,
  CheckCircle2,
  ImageIcon,
  ArrowLeft,
  Shield,
  FileImage,
  Share2,
  RefreshCw,
  AlertCircle,
  Printer,
  RotateCcw,
  Zap,
  ArrowRight,
} from "lucide-react"
import Link from "next/link"
import { useAuth } from "../../context/AuthContext"
import { useIsIndia } from "../../hooks/useIsIndia"
import { printBlob, printFile } from "../../lib/fileActions"
import HeaderAd from "../../components/HeaderAd"
import PromoBanner from "../../components/PromoBanner"
import SidebarAd from "../../components/SidebarAd"


export default function DownloadJPG() {
  const router = useLocalizedRouter()
  const { t, locale } = useTranslations()
  const { user } = useAuth()
  const { isIndia } = useIsIndia()
  const isPaidUser = ['starter', 'pro', 'agency', 'enterprise'].includes(user?.plan)
  const [result, setResult] = useState(null)
  const [downloading, setDownloading] = useState(false)
  const [downloaded, setDownloaded] = useState(false)
  const [error, setError] = useState("")
  const [printing, setPrinting] = useState(false)
  const [downloadedBlob, setDownloadedBlob] = useState(null)
  const [mounted, setMounted] = useState(false)
  const [useCount, setUseCount] = useState(0)

  useEffect(() => {
    setMounted(true)
    const storedResult = sessionStorage.getItem("jpgConversionResult")

    if (storedResult) {
      try {
        const parsed = JSON.parse(storedResult)
        setResult(parsed)
      } catch (err) {
        console.error("Error parsing result:", err)
        setError(t('pdfToJpg.loadResultError') || "Failed to load conversion result")
      }
    } else {
      router.push("/pdf-to-jpg")
    }
  }, [])

  const handleDownload = async () => {
    if (!result || !result.downloadUrl) {
      setError(t('pdfToJpg.downloadUrlNotFound') || 'Download URL not found')
      return
    }

    setDownloading(true)
    setError("")

    try {
      const API_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:5011'
      const downloadUrl = `${API_URL}${result.downloadUrl}`
      
      const response = await fetch(downloadUrl)
      
      if (!response.ok) {
        throw new Error(`Download failed: ${response.status} ${response.statusText}`)
      }
      
      const blob = await response.blob()
      setDownloadedBlob(blob)  // reuse for print - backend deletes file after first serve

      const url = window.URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      
      // Determine filename based on isZip flag
      let downloadFilename
      if (result.isZip === true) {
        const zipBase = result.originalName?.replace(/\.pdf$/i, '') || 'converted'
        downloadFilename = `${zipBase}-images.zip`
      } else {
        const originalBaseName = result.originalName?.replace(/\.pdf$/i, '') || 'converted'
        downloadFilename = `${originalBaseName}.jpg`
      }
      
      a.download = downloadFilename
      document.body.appendChild(a)
      a.click()
      window.URL.revokeObjectURL(url)
      document.body.removeChild(a)
      
      setDownloaded(true)
      // ── Track usage for inline upsell card ───────────────────────────
      if (!isPaidUser) {
        try {
          const prev = parseInt(localStorage.getItem('smpdf_use_count') || '0', 10)
          const next = prev + 1
          localStorage.setItem('smpdf_use_count', String(next))
          setUseCount(next)
        } catch {}
      }
    } catch (err) {
      console.error('Download error:', err)
      setError(`${t('pdfToJpg.downloadFailed') || 'Download failed: '}${err.message}`)
    } finally {
      setDownloading(false)
    }
  }

  const handleConvertAnother = () => {
    sessionStorage.removeItem("jpgConversionResult")
    sessionStorage.removeItem("uploadedPDFFile")
    router.push("/pdf-to-jpg")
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
    sessionStorage.removeItem("jpgConversionResult")
    sessionStorage.removeItem("uploadedPDFFile")
    router.push("/pdf-to-jpg")
  }

  const formatFileSize = (bytes) => {
    if (!bytes) return "N/A"
    if (bytes >= 1024 * 1024) {
      return (bytes / (1024 * 1024)).toFixed(2) + " MB"
    }
    return (bytes / 1024).toFixed(1) + " KB"
  }

  // Loading state
  if (!result) {
    return (
      <Layout>
      <div data-homelook-wrap className="min-h-full bg-[#F7F5F0] text-[#14130F]" style={{ fontFamily: "'Sora','Instrument Sans',system-ui,sans-serif" }}>
        <SEOHead title={t('pdfToJpg.downloadPageTitle') || "Download JPG Images | SmallPDF.us"} noIndex={true} />
        <div className="min-h-screen flex items-center justify-center bg-[#F7F5F0]">
          <div className="text-center">
            <div className="relative w-12 h-12 mx-auto mb-3">
              <div className="absolute inset-0 border-3 border-slate-200 rounded-full"></div>
              <div className="absolute inset-0 border-3 border-t-blue-600 rounded-full animate-spin"></div>
            </div>
            <p className="text-slate-600 font-medium text-sm">{t('pdfToJpg.loadingImages')}</p>
          </div>
        </div>
            </div>
    </Layout>
    )
  }

  return (
    <Layout title="Download JPG Images" description="Your converted JPG images are ready">
      <div data-homelook-wrap className="min-h-full bg-[#F7F5F0] text-[#14130F]" style={{ fontFamily: "'Sora','Instrument Sans',system-ui,sans-serif" }}>
      {/* noIndex — transient post-conversion page, no static indexable content */}
      <SEOHead title={t('pdfToJpg.downloadPageTitle') || "Download JPG Images | SmallPDF.us"} noIndex={true} />
      <style jsx global>{`
        
        .font-display { font-family: 'Plus Jakarta Sans', sans-serif; }
        .font-body { font-family: 'DM Sans', sans-serif; }
        
        @keyframes checkmark {
          0% { transform: scale(0); opacity: 0; }
          50% { transform: scale(1.2); }
          100% { transform: scale(1); opacity: 1; }
        }
        .animate-checkmark { animation: checkmark 0.5s ease-out forwards; }
      `}</style>


      {/* Header Ad */}
      <div className="bg-[#F7F5F0] px-4 pt-6">
        <div className="max-w-3xl mx-auto">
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

        <div className="relative max-w-5xl mx-auto px-4 py-6">
          <div className="flex items-center gap-4">
            <div className="w-14 h-14 bg-white border border-slate-200 rounded-xl flex items-center justify-center">
              <CheckCircle2 className="w-8 h-8 text-[#14130F] animate-checkmark" />
            </div>
            <div>
              <h1 className=" text-xl sm:text-2xl font-extrabold tracking-tight text-[#14130F]">
                {t('pdfToJpg.conversionComplete')}
              </h1>
              <p className=" text-sm text-slate-600">
                {result.pageCount === 1 
                  ? t('pdfToJpg.singleImageReady')
                  : `${result.pageCount} ${t('pdfToJpg.multipleImagesReady')}`
                }
              </p>
            </div>
          </div>
        </div>
      </div>

      {/* Main Content */}
      <div className="bg-[#F7F5F0] min-h-screen py-8 px-4">
        <div className="max-w-3xl mx-auto">
          
          {/* Error Message */}
          {error && (
            <div className="mb-6 bg-[#FFDCDC] border border-[#D6293E]/30 rounded-xl p-4 flex items-start gap-3">
              <AlertCircle className="w-5 h-5 text-[#D6293E] flex-shrink-0 mt-0.5" />
              <div>
                <p className="font-medium text-[#D6293E]">{error}</p>
                <button 
                  onClick={() => setError("")}
                  className="text-sm text-[#D6293E] hover:text-[#D6293E] mt-1"
                >
                  {t('pdfToJpg.dismiss')}
                </button>
              </div>
            </div>
          )}

          {/* Download Card */}
          <div className="bg-white rounded-2xl shadow-lg border border-slate-200 overflow-hidden mb-6">
            {/* File Info */}
            <div className="bg-gradient-to-r from-[#14130F] to-[#14130F] p-5">
              <div className="flex items-center gap-4">
                <div className="w-14 h-14 bg-gradient-to-br from-[#14130F] to-[#14130F] rounded-xl flex items-center justify-center shadow-lg">
                  {result.isZip ? (
                    <FileImage className="w-7 h-7 text-white" />
                  ) : (
                    <ImageIcon className="w-7 h-7 text-white" />
                  )}
                </div>
                <div className="flex-1">
                  <p className=" text-base font-semibold text-white truncate">
                    {result.isZip 
                      ? result.convertedName 
                      : `${result.originalName?.replace(/\.pdf$/i, '')}.jpg`
                    }
                  </p>
                  <div className="flex items-center gap-3 text-sm text-slate-400 mt-1">
                    <span>{formatFileSize(result.fileSize)}</span>
                    <span className="w-1 h-1 bg-slate-500 rounded-full"></span>
                    <span>
                      {result.pageCount === 1 
                        ? "1 Image (JPG)" 
                        : `${result.pageCount} Images (ZIP)`
                      }
                    </span>
                  </div>
                </div>
                <div className="flex items-center gap-2 bg-[#0F8F4F]/20 px-3 py-1.5 rounded-full">
                  <span className="w-2 h-2 bg-[#0F8F4F] rounded-full"></span>
                  <span className="text-sm font-medium text-[#0F8F4F]">{t('pdfToJpg.ready')}</span>
                </div>
              </div>
            </div>

            {/* Download Actions */}
            <div className="p-6">
              {/* Info Banner for Single Image */}
              {!result.isZip && (
                <div className="bg-[#F7F5F0] border border-[#14130F]/15 rounded-xl p-4 mb-5">
                  <div className="flex items-start gap-3">
                    <ImageIcon className="w-5 h-5 text-[#14130F] mt-0.5" />
                    <div>
                      <p className=" text-sm font-semibold text-[#14130F]">
                        {t('pdfToJpg.singlePagePdf')}
                      </p>
                      <p className=" text-xs text-[#14130F] mt-1">
                        {t('pdfToJpg.singlePageDesc')}
                      </p>
                    </div>
                  </div>
                </div>
              )}

              {/* Info Banner for ZIP */}
              {result.isZip && (
                <div className="bg-[#F7F5F0] border border-[#14130F]/15 rounded-xl p-4 mb-5">
                  <div className="flex items-start gap-3">
                    <FileImage className="w-5 h-5 text-[#14130F] mt-0.5" />
                    <div>
                      <p className=" text-sm font-semibold text-[#14130F]">
                        {result.pageCount} {t('pdfToJpg.imagesInZip')}
                      </p>
                      <p className=" text-xs text-[#14130F] mt-1">
                        {t('pdfToJpg.multiPageDesc')}
                      </p>
                    </div>
                  </div>
                </div>
              )}

              {/* Download Button */}
              <button
                onClick={handleDownload}
                disabled={downloading}
                className={`w-full py-4 px-6 rounded-xl font-semibold text-base flex items-center justify-center gap-3 transition-all ${
 downloaded
 ? "bg-[#D5F1DE] text-[#0F8F4F] border-2 border-[#0F8F4F]/30"
 : downloading
 ? "bg-slate-100 text-slate-400 cursor-not-allowed"
 : "bg-gradient-to-r from-[#14130F] to-[#14130F] text-white hover:from-[#2B5BFF] hover:to-[#2B5BFF] hover:shadow-lg "
 }`}
              >
                {downloading ? (
                  <>
                    <RefreshCw className="w-5 h-5 animate-spin" />
                    <span>{t('pdfToJpg.downloading')}</span>
                  </>
                ) : downloaded ? (
                  <>
                    <CheckCircle2 className="w-5 h-5" />
                    <span>{t('pdfToJpg.downloadedSuccess')}</span>
                  </>
                ) : (
                  <>
                    <Download className="w-5 h-5" />
                    <span>
                      {result.isZip 
                        ? `${t('pdfToJpg.downloadZip').replace('images', result.pageCount + ' images')}` 
                        : t('pdfToJpg.downloadJpgImage')
                      }
                    </span>
                  </>
                )}
              </button>

              {/* Download Again Button */}
              {downloaded && (
                <button
                  onClick={() => { setDownloaded(false); handleDownload(); }}
                  className="w-full mt-3 py-3 px-6 rounded-xl font-medium text-sm flex items-center justify-center gap-2 border-2 border-slate-200 text-slate-700 hover:bg-slate-50 transition-all"
                >
                  <Download className="w-4 h-4" />
                  <span>{t('pdfToJpg.downloadAgain')}</span>
                </button>
              )}

              {/* Security Note */}
              <div className="mt-5 flex items-center justify-center gap-4 text-xs text-slate-500">
                <div className="flex items-center gap-1.5">
                  <Shield className="w-4 h-4 text-[#0F8F4F]" />
                  <span>{t('pdfToJpg.secureDownload')}</span>
                </div>
              </div>
            </div>
          </div>

          {/* ── Upgrade upsell ── */}
          <ResultTools current="pdf-to-jpg" blob={downloadedBlob} />
          <UpgradeUpsell className="mt-4" />

          <EmailCapture className="mt-3" />
          {/* Print + Delete actions (a ZIP can't be printed) */}
          <div className="flex items-center gap-3 mt-4">
            {!result.isZip && <button
              onClick={handlePrint}
              disabled={printing}
              title={t("fileActions.print")}
              className="flex-1 py-3 px-4 rounded-xl font-medium text-sm bg-slate-100 hover:bg-slate-200 transition-colors flex items-center justify-center gap-2 text-slate-700 disabled:opacity-60"
            >
              {printing ? <div className="w-4 h-4 border-2 border-slate-400 border-t-transparent rounded-full animate-spin" /> : <Printer className="w-4 h-4" />}
              <span>{t("fileActions.print")}</span>
            </button>}
            <button
              onClick={handleReset}
              title={t("fileActions.delete")}
              className="py-3 px-4 rounded-xl font-medium text-sm bg-[#FFDCDC] hover:bg-[#FFDCDC] transition-colors flex items-center justify-center gap-2 text-[#D6293E]"
            >
              <RotateCcw className="w-4 h-4" />
            </button>
          </div>
          <PrivacyNotice className="mt-4" result={result} onDeleted={clearResult} />
          <ContinueWith current="pdf-to-jpg" blob={downloadedBlob} getUrl={() => result?.downloadUrl} fileName={"page.jpg"} />

          {/* Convert Another */}
          <div className="text-center mt-4">
            <button
              onClick={handleConvertAnother}
              className="inline-flex items-center gap-2 text-slate-600 hover:text-[#14130F] font-medium text-sm transition-colors"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>{t('pdfToJpg.convertAnother')}</span>
            </button>
          </div>

          {/* Mid-content Ad */}
          <div className="mt-6 bg-white rounded-xl p-3 shadow-sm border border-slate-200">
          </div>

          {/* Tips Section */}
          <div className="mt-8 bg-white rounded-xl p-5 border border-slate-200">
            <h3 className=" text-sm font-semibold text-[#14130F] mb-3">
              {t('pdfToJpg.whatCanYouDo')}
            </h3>
            <div className="grid grid-cols-2 gap-3">
              {[
                { icon: Share2, text: t('pdfToJpg.shareOnSocial') },
                { icon: FileImage, text: t('pdfToJpg.useInPresentations') },
                { icon: ImageIcon, text: t('pdfToJpg.addToDocuments') },
                { icon: Download, text: t('pdfToJpg.archiveForLater') },
              ].map((item, i) => (
                <div key={i} className="flex items-center gap-2 text-xs text-slate-600">
                  <item.icon className="w-4 h-4 text-[#14130F]" />
                  <span>{item.text}</span>
                </div>
              ))}
            </div>
          </div>

          {/* Two ads side-by-side so they don't stack into a tall empty gap when unfilled */}
          <div className="mt-6 grid grid-cols-1 sm:grid-cols-2 gap-4">
            {/* Sidebar ad 300x600 (desktop only) */}
            <SidebarAd />

            <div className="bg-white rounded-xl p-3 shadow-sm border border-slate-200">
              <div className="flex justify-center"><PromoBanner slot={0} /></div>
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
    props: { messages: getPageMessages(locale, ["pdfToJpg"]) },
    revalidate: 86400,
  }
}
