import { useKoreanCopy } from '../../lib/i18n'
import NextImage from 'next/image'
import { useState, useEffect, useRef } from "react"
import { useLocalizedRouter } from "../../lib/useLocalizedRouter"
import Layout from "../../components/Layout"
import SEOHead from "../../components/SEOHead"
import { useTranslations } from "../../lib/i18n"
import { getPageMessages } from '../../lib/i18nLoader'
import { ArrowLeft, ImageIcon, Check, Download, AlertCircle } from "lucide-react"
import HeaderAd from "../../components/HeaderAd"
import PromoBanner from "../../components/PromoBanner"
import { goToDownload } from "../../lib/fullPageNav"

export default function PreviewPDFtoPNG() {
  const ui = useKoreanCopy()
  const router = useLocalizedRouter()
  const { t, locale } = useTranslations()
  const [conversionResult, setConversionResult] = useState(null)
  const [pages, setPages] = useState([])
  const [selectedPages, setSelectedPages] = useState([])
  const [processing, setProcessing] = useState(false)
  const [progress, setProgress] = useState(0)
  const [stage, setStage] = useState("")
  const [mounted, setMounted] = useState(false)
  const [downloadError, setDownloadError] = useState("")
  // Backend origin for the page images (dev: :5011, prod: same origin).
  const apiBase = typeof window !== "undefined" && (window.location.hostname === "localhost" || window.location.hostname === "127.0.0.1")
    ? (process.env.NEXT_PUBLIC_API_URL || "http://localhost:5011")
    : ""

  // ✅ FIX: Use a ref for router inside useEffect to avoid infinite re-render loop.
  // useLocalizedRouter() returns a new object each render, so putting it in the
  // dependency array causes: effect runs → router changes → effect runs → loop.
  const routerRef = useRef(router)
  useEffect(() => { routerRef.current = router })

  useEffect(() => {
    setMounted(true)
    const storedResult = sessionStorage.getItem("pdfToPngResult")

    if (storedResult) {
      try {
        const parsed = JSON.parse(storedResult)
        setConversionResult(parsed)

        // Create page list from the conversion result
        const pageList = Array.from({ length: parsed.pageCount }, (_, i) => ({
          id: i + 1,
          url: parsed.files ? parsed.files[i] : null,
          selected: true,
        }))
        setPages(pageList)
        setSelectedPages(pageList.map((p) => p.id))
      } catch (err) {
        console.error("Error parsing conversion result:", err)
        routerRef.current.push("/pdf-to-png")
      }
    } else {
      routerRef.current.push("/pdf-to-png")
    }
  }, []) // ✅ Empty deps - runs once on mount only

  const togglePage = (pageId) => {
    setSelectedPages((prev) => (prev.includes(pageId) ? prev.filter((id) => id !== pageId) : [...prev, pageId]))
  }

  const selectAll = () => setSelectedPages(pages.map((p) => p.id))
  const deselectAll = () => setSelectedPages([])

  const handleDownload = async () => {
    if (selectedPages.length === 0) return

    setProcessing(true)
    setProgress(0)
    setStage(t('pdfToPng.previewStagePreparing') || "Preparing images...")

    // The PNGs were already made on the previous step; nothing is uploaded
    // here. The old staged animation set 100% and then its timers dragged
    // the bar back to 45/70/90%, so it just completes now.

    try {
      // Store download info
      sessionStorage.setItem(
        "pdfToPngDownload",
        JSON.stringify({
          ...conversionResult,
          selectedPages: selectedPages,
          totalSelected: selectedPages.length,
        }),
      )

      setProgress(100)
      setStage(t('pdfToPng.previewStageComplete') || "Complete!")

      setTimeout(() => {
        goToDownload(router, `/pdf-to-png/download?jobId=${conversionResult.jobId}`)
      }, 500)
    } catch (error) {
      console.error("Error preparing download:", error)
      setDownloadError(t("pdfToPng.previewErrorRetry") || "Failed to prepare download. Please try again.")
      setProcessing(false)
    }
  }

  if (!conversionResult) {
    return (
      <Layout>
      <div data-homelook-wrap className="min-h-full bg-[#F7F5F0] text-[#14130F]" style={{ fontFamily: "'Sora','Instrument Sans',system-ui,sans-serif" }}>
        <SEOHead title={t("pdfToPng.previewPageTitle") || ui("Preview PNG Images - PDF to PNG | SmallPDF.us")} noIndex={true} />
        <div className="min-h-screen flex items-center justify-center bg-[#F7F5F0]">
          <div className="text-center">
            <div className="relative w-12 h-12 mx-auto mb-3">
              <div className="absolute inset-0 border-3 border-[#14130F]/15 rounded-full"></div>
              <div className="absolute inset-0 border-3 border-t-blue-600 rounded-full animate-spin"></div>
            </div>
            <p className="text-slate-600 font-medium text-sm">{t('pdfToPng.previewLoading')}</p>
          </div>
        </div>
            </div>
    </Layout>
    )
  }

  return (
    <Layout>
      <div data-homelook-wrap className="min-h-full bg-[#F7F5F0] text-[#14130F]" style={{ fontFamily: "'Sora','Instrument Sans',system-ui,sans-serif" }}>
      {/* noIndex — transient post-upload preview page, no static indexable content */}
      <SEOHead
        title={t('pdfToPng.previewPageTitle') || ui("Preview PNG Images - PDF to PNG | SmallPDF.us")}
        noIndex={true}
      />
        <style jsx global>{`
          .font-display {
            font-family: 'Plus Jakarta Sans', sans-serif;
          }
          .font-body {
            font-family: 'DM Sans', sans-serif;
          }
        `}</style>

        {/* Header */}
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

          <div className="relative max-w-5xl mx-auto px-4 py-5">
            <button
              onClick={() => router.push("/pdf-to-png")}
              className="mb-3 flex items-center gap-1.5 text-slate-600 hover:text-[#14130F] transition-colors text-xs font-medium group"
            >
              <ArrowLeft className="w-3.5 h-3.5 group-hover:-translate-x-0.5 transition-transform" />
              <span>{t('pdfToPng.previewConvertAnother')}</span>
            </button>

            <div className="flex items-center gap-3">
              <div className="w-10 h-10 bg-white border border-slate-200 rounded-lg flex items-center justify-center">
                <ImageIcon className="w-5 h-5 text-[#14130F]" />
              </div>
              <div>
                <h1 className=" text-lg sm:text-xl font-extrabold tracking-tight text-[#14130F]">
                  {`${conversionResult.pageCount} ${conversionResult.pageCount === 1 ? t('pdfToPng.previewImagesReadySingular') : t('pdfToPng.previewImagesReady')}`}
                </h1>
                <p className=" text-xs text-slate-600">{conversionResult.originalName}</p>
              </div>
            </div>
          </div>
        </div>

        {/* Header Ad */}
        <div className="bg-[#F7F5F0] px-4 pt-5">
          <div className="max-w-5xl mx-auto">
            <HeaderAd />
          </div>
        </div>

        {/* Main Content */}
        <div className="bg-[#F7F5F0] min-h-screen py-6 px-4">
          <div className="max-w-7xl mx-auto">
            <div className="grid grid-cols-1 lg:grid-cols-4 gap-5">
              {/* Main Card */}
              <div className="lg:col-span-3">
                <div className="bg-white rounded-xl shadow-sm border border-[#14130F]/15 overflow-hidden">
                  {/* Header */}
                  <div className="px-5 py-4 bg-gradient-to-r from-[#14130F] to-[#14130F] flex items-center justify-between">
                    <div>
                      <h2 className=" text-base font-bold text-white mb-0.5">{t('pdfToPng.previewSelectImages')}</h2>
                      <p className=" text-xs text-white/80">
                        {`${selectedPages.length} ${t('pdfToPng.previewOf')} ${pages.length} ${t('pdfToPng.previewSelected')}`}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        onClick={selectAll}
                        className="text-xs font-medium text-white/75 hover:text-white transition-colors"
                      >
                        {t('pdfToPng.previewSelectAll')}
                      </button>
                      <span className="text-white/40">|</span>
                      <button
                        onClick={deselectAll}
                        className="text-xs font-medium text-white/75 hover:text-white transition-colors"
                      >
                        {t('pdfToPng.previewDeselectAll')}
                      </button>
                    </div>
                  </div>

                  {/* Content */}
                  <div className="p-5">
                    {!processing ? (
                      <>
                        {/* Page Grid */}
                        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-4 mb-5">
                          {pages.map((page) => (
                            <div
                              key={page.id}
                              onClick={() => togglePage(page.id)}
                              className={`relative bg-[#F7F5F0] rounded-xl border-2 overflow-hidden cursor-pointer transition-all hover:shadow-lg group ${
 selectedPages.includes(page.id)
 ? "border-[#14130F] ring-2 ring-[#14130F]/15"
 : "border-slate-200 hover:border-[#14130F]/15"
 }`}
                            >
                              {/* Preview */}
                              <div className="aspect-[3/4] bg-gradient-to-br from-[#F7F5F0] to-[#F7F5F0] flex items-center justify-center">
                                {page.url ? (
                                  // Real page preview (was only a generic PNG icon for every page).
                                  <NextImage unoptimized width={256} height={256}
                                    src={page.url.startsWith("http") ? page.url : `${apiBase}${page.url}`}
                                    alt={`${t('pdfToPng.previewPageLabel')} ${page.id}`}
                                    loading="lazy"
                                    className="w-full h-full object-contain bg-white"
                                  />
                                ) : (
                                <div className="text-center">
                                  <div className="w-12 h-12 bg-gradient-to-br from-[#14130F] to-[#14130F] rounded-xl flex items-center justify-center mx-auto mb-2 group-hover:scale-110 transition-transform">
                                    <ImageIcon className="w-6 h-6 text-white" />
                                  </div>
                                  <span className="text-xs font-medium text-slate-500">PNG</span>
                                </div>
                                )}
                              </div>

                              {/* Selection Indicator */}
                              <div
                                className={`absolute top-2 right-2 w-6 h-6 rounded-full flex items-center justify-center transition-all ${
 selectedPages.includes(page.id)
 ? "bg-[#14130F] "
 : "bg-white border-2 border-slate-300"
 }`}
                              >
                                {selectedPages.includes(page.id) && <Check className="w-4 h-4 text-white" />}
                              </div>

                              {/* Page Number */}
                              <div className="p-2 bg-white border-t border-slate-100 text-center">
                                <span className="text-sm font-semibold text-slate-700">
                                  {t('pdfToPng.previewPageLabel') ? `${t('pdfToPng.previewPageLabel')} ${page.id}` : `Page ${page.id}`}
                                </span>
                              </div>
                            </div>
                          ))}
                        </div>

                        {/* Download Error */}
                        {downloadError && (
                          <div className="mb-4 bg-[#FFDCDC] border border-[#D6293E]/30 rounded-xl p-4 flex items-start gap-3">
                            <AlertCircle className="w-5 h-5 text-[#D6293E] flex-shrink-0 mt-0.5" />
                            <div className="flex-1">
                              <p className=" text-sm text-[#D6293E]">{ui(downloadError, 'Request failed')}</p>
                              <button
                                onClick={() => setDownloadError("")}
                                className="text-xs text-[#D6293E] hover:text-[#D6293E] mt-1 underline"
                              >
                                {t('pdfToPng.dismiss') || ui("Dismiss")}
                              </button>
                            </div>
                          </div>
                        )}

                        {/* Download Button */}
                        <button
                          onClick={handleDownload}
                          disabled={selectedPages.length === 0}
                          className="w-full bg-gradient-to-r from-[#14130F] to-[#14130F] text-white py-3.5 px-6 rounded-xl font-semibold text-sm hover:from-[#2B5BFF] hover:to-[#2B5BFF] hover:shadow-lg transition-all flex items-center justify-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed"
                        >
                          <Download className="w-4 h-4" />
                          <span>
                            {t('pdfToPng.previewDownloadButton') || `Download ${selectedPages.length} PNG Image${selectedPages.length !== 1 ? "s" : ""}`}
                          </span>
                        </button>

                        {/* Stats */}
                        <div className="grid grid-cols-3 gap-3 mt-5">
                          <div className="text-center p-3 bg-[#F7F5F0] rounded-lg border border-[#14130F]/15">
                            <div className=" text-lg font-bold text-[#14130F]">{pages.length}</div>
                            <div className=" text-xs text-slate-500">{t('pdfToPng.previewTotalPages')}</div>
                          </div>
                          <div className="text-center p-3 bg-[#F7F5F0] rounded-lg border border-[#14130F]/15">
                            <div className=" text-lg font-bold text-[#14130F]">{selectedPages.length}</div>
                            <div className=" text-xs text-slate-500">{t('pdfToPng.previewSelected')}</div>
                          </div>
                          <div className="text-center p-3 bg-[#F7F5F0] rounded-lg border border-[#14130F]/15">
                            <div className=" text-lg font-bold text-[#14130F]">150</div>
                            <div className=" text-xs text-slate-500">{t('pdfToPng.previewDpi')}</div>
                          </div>
                        </div>
                      </>
                    ) : (
                      <div className="py-6">
                        <div className="text-center mb-5">
                          <div className="relative w-14 h-14 mx-auto mb-4">
                            <div className="absolute inset-0 border-4 border-[#14130F]/15 rounded-full"></div>
                            <div className="absolute inset-0 border-4 border-t-blue-600 border-r-blue-600 rounded-full animate-spin"></div>
                          </div>
                          <p className=" text-base font-bold text-[#14130F] mb-0.5">{stage}</p>
                          <p className=" text-sm text-slate-600">{progress}% {t('pdfToPng.previewProgressComplete')}</p>
                        </div>

                        <div className="bg-[#F7F5F0] rounded-full h-2 overflow-hidden mb-4">
                          <div
                            className="bg-gradient-to-r from-[#14130F] to-[#14130F] h-full transition-all duration-300 ease-out rounded-full"
                            style={{ width: `${progress}%` }}
                          />
                        </div>

                        <div className="bg-[#F7F5F0] border border-[#14130F]/15 rounded-lg p-3">
                          <p className=" text-xs text-[#14130F] text-center">
                            {t('pdfToPng.previewPreparingDownload') || `Preparing ${selectedPages.length} PNG images for download...`}
                          </p>
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              </div>

              {/* Sidebar */}
              <div className="space-y-4">
                {/* Sidebar Ad */}
                <div className="bg-white rounded-xl p-3 shadow-sm border border-[#14130F]/15">
                  <PromoBanner slot={0} />
                </div>

                {/* Sidebar Ad 2 */}
                <div className="bg-white rounded-xl p-3 shadow-sm border border-[#14130F]/15">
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
    props: { messages: getPageMessages(locale, ["pdfToPng"]) },
    revalidate: 86400,
  }
}
