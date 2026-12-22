import { useKoreanCopy } from '../../lib/i18n'
import { updatePreview } from '../../lib/previewSelection'
import withPreviewSelection from '../../components/withPreviewSelection'
import NextImage from 'next/image'
import ToolProgress from '../../components/ToolProgress'
import { useState, useEffect, useRef } from "react"
import { useLocalizedRouter } from "@/lib/useLocalizedRouter"
import Layout from "@/components/Layout"
import SEOHead from "@/components/SEOHead"
import { useTranslations } from "@/lib/i18n"
import { getPageMessages } from '../../lib/i18nLoader'
import { FileText, ArrowLeft, Sparkles, Scissors, CheckCircle, Eye, X } from "lucide-react"
import { splitPdfStore } from "./index"
import HeaderAd from "../../components/HeaderAd"
import PromoBanner from "../../components/PromoBanner"
import useDailyLimit from '../../hooks/useDailyLimit'
import { goToDownload } from "../../lib/fullPageNav"
import { postWithProgress } from "../../lib/postWithProgress"

function PreviewSplitPdf() {
  const ui = useKoreanCopy()
  const router = useLocalizedRouter()
  const { handleDailyLimitError, DailyLimitGate } = useDailyLimit()
  const { t } = useTranslations()
  const [fileData, setFileData] = useState(null)
  const [splitting, setSplitting] = useState(false)
  const [progress, setProgress] = useState(0)
  const [previewModal, setPreviewModal] = useState({ open: false, page: null })
  const [splitError, setSplitError] = useState("")

  const routerRef = useRef(router)
  useEffect(() => { routerRef.current = router })

  useEffect(() => {
    if (splitPdfStore.fileData) {
      setFileData(splitPdfStore.fileData)
    } else {
      routerRef.current.push("/split-pdf")
    }
  }, [])

  const handleSplit = async () => {
    if (!fileData?.selectedPages.length) return

    setSplitError("")
    setSplitting(true)
    setProgress(0)

    try {
      const formData = new FormData()
      formData.append("file", fileData.file, fileData.name)
      if (fileData.thumbnailToken) formData.append("thumbnailToken", fileData.thumbnailToken)
      formData.append("pages", JSON.stringify(fileData.selectedPages))

      // Dev: NEXT_PUBLIC_API_URL=http://localhost:5011 | Prod: same-origin
      const API_URL = (typeof window !== 'undefined' && window.location.hostname !== 'localhost' && window.location.hostname !== '127.0.0.1')
        ? `${window.location.protocol}//${window.location.hostname}`
        : (process.env.NEXT_PUBLIC_API_URL || 'http://localhost:5011')

      const splitResponse = await postWithProgress(`${API_URL}/api/split-pdf`, {
        method: "POST",
        body: formData,
      }, setProgress)

      const result = await splitResponse.json()
      if (handleDailyLimitError(splitResponse.status, result, handleSplit)) { setSplitting(false); setProgress(0); return }  // daily-limit upgrade modal

      if (splitResponse.ok) {
        setProgress(100)
        sessionStorage.setItem(
          "splitPdfResult",
          JSON.stringify({
            ...result,
            originalName: fileData.name,
            selectedPages: fileData.selectedPages,
            totalPages: fileData.pageCount,
          }),
        )
        setTimeout(() => {
          goToDownload(router, `/split-pdf/download?jobId=${result.jobId}`)
        }, 600)
      } else {
        console.error("Split failed:", result.error)
        // Was silent: the progress bar just vanished and the user saw nothing.
        if (result.error === "PASSWORD_PROTECTED") setSplitError(t("toolErrors.passwordProtected", { name: fileData.name }))
        else if (result.error === "CORRUPT_PDF") setSplitError(t("toolErrors.corrupt", { name: fileData.name }))
        else setSplitError(t("splitPdf.errorProcessFailed"))
        setSplitting(false)
        setProgress(0)
      }
    } catch (error) {
      console.error("Error:", error)
      setSplitError(t("splitPdf.errorProcessFailed"))
      setSplitting(false)
      setProgress(0)
    }
  }

  if (!fileData) {
    return (
      <>
        <SEOHead title={t("splitPdf.previewTitle")} noIndex={true} />
        <Layout>
      <div data-homelook-wrap className="min-h-full bg-[#F7F5F0] text-[#14130F]" style={{ fontFamily: "'Sora','Instrument Sans',system-ui,sans-serif" }}>
        <div className="min-h-screen flex items-center justify-center bg-[#F7F5F0]">
          <div className="text-center">
            <div className="relative w-12 h-12 mx-auto mb-3">
              <div className="absolute inset-0 border-3 border-slate-200 rounded-full"></div>
              <div className="absolute inset-0 border-3 border-t-purple-600 rounded-full animate-spin"></div>
            </div>
            <p className="text-slate-600 font-medium text-sm">{t("splitPdf.previewLoading")}</p>
          </div>
        </div>
            </div>
    </Layout>
      </>
    )
  }

  const selectedPages = fileData.selectedPages || []
  const pageThumbnails = fileData.pageThumbnails || []
  const selectPages = numbers => {
    const next = { ...fileData, selectedPages: numbers }
    setFileData(next)
    splitPdfStore.fileData = next
    updatePreview('split-pdf', splitPdfStore)
  }

  return (
    <>
      <SEOHead title={t("splitPdf.previewTitle")} noIndex={true} />
      <Layout title={t("splitPdf.previewTitle")} description={t("splitPdf.previewDescription")}>
      <div data-homelook-wrap className="min-h-full bg-[#F7F5F0] text-[#14130F]" style={{ fontFamily: "'Sora','Instrument Sans',system-ui,sans-serif" }}>
      <style jsx global>{`
        .font-display { font-family: 'Plus Jakarta Sans', sans-serif; }
        .font-body { font-family: 'DM Sans', sans-serif; }
        @keyframes fade-in { from { opacity: 0; transform: translateY(10px); } to { opacity: 1; transform: translateY(0); } }
        .animate-fade-in { animation: fade-in 0.3s ease-out forwards; }
        @keyframes pulse-ring { 0% { transform: scale(0.95); opacity: 1; } 100% { transform: scale(1.3); opacity: 0; } }
        .animate-pulse-ring { animation: pulse-ring 1.5s ease-out infinite; }
      `}</style>

      {/* Preview Modal */}
      {previewModal.open && previewModal.page && (
        <div className="fixed inset-0 bg-black/80 backdrop-blur-sm z-50 flex items-center justify-center p-4" onClick={() => setPreviewModal({ open: false, page: null })}>
          <div className="bg-white rounded-2xl max-w-2xl w-full overflow-hidden shadow-2xl animate-fade-in" onClick={(e) => e.stopPropagation()}>
            <div className="bg-[#14130F] px-6 py-4 flex items-center justify-between">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 bg-[#14130F] rounded-lg flex items-center justify-center">
                  <FileText className="w-5 h-5 text-white" />
                </div>
                <div>
                  <h3 className=" font-semibold text-white">{ui("Page")} {previewModal.page.pageNumber}</h3>
                  <p className="text-sm text-slate-400">{fileData?.name}</p>
                </div>
              </div>
              <button onClick={() => setPreviewModal({ open: false, page: null })} className="p-2 hover:bg-slate-700 rounded-lg transition-colors">
                <X className="w-5 h-5 text-white" />
              </button>
            </div>
            <div className="p-6 bg-slate-100">
              <NextImage unoptimized width={0} height={0} src={previewModal.page.thumbnail} alt={`Page ${previewModal.page.pageNumber}`} className="w-full h-auto rounded-lg shadow-lg" />
            </div>
          </div>
        </div>
      )}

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
            onClick={() => router.push("/split-pdf")}
            className="mb-3 flex items-center gap-1.5 text-slate-600 hover:text-[#14130F] transition-colors text-xs font-medium group"
          >
            <ArrowLeft className="w-3.5 h-3.5 group-hover:-translate-x-0.5 transition-transform" />
            <span>{t("splitPdf.uploadButton")}</span>
          </button>

          <div className="flex items-center gap-3">
            <div className="w-10 h-10 bg-white border border-slate-200 rounded-lg flex items-center justify-center">
              <Scissors className="w-5 h-5 text-[#14130F]" />
            </div>
            <div>
              <h1 className=" text-lg sm:text-xl font-extrabold tracking-tight text-[#14130F]">
                {t("splitPdf.previewReadyTitle")
                  .replace("{count}", selectedPages.length)
                  .replace("{plural}", selectedPages.length > 1 ? "s" : "")}
              </h1>
              <p className=" text-xs text-slate-600">{t("splitPdf.previewReadySubtitle")}</p>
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
                {/* Header */}
                <div className="bg-[#14130F] p-4">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-3">
                      <div className="w-11 h-11 bg-[#14130F] rounded-lg flex items-center justify-center shadow-lg flex-shrink-0">
                        <FileText className="w-5 h-5 text-white" />
                      </div>
                      <div>
                        <p className=" text-sm font-semibold text-white truncate max-w-xs">
                          {fileData.name}
                        </p>
                        <p className="text-xs text-slate-400 mt-0.5">
                          {t("splitPdf.previewExtractingOf")
                            .replace("{selected}", selectedPages.length)
                            .replace("{total}", fileData.pageCount)}
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 bg-white/10 px-2.5 py-1 rounded-full">
                      <span className="w-1.5 h-1.5 bg-[#14130F] rounded-full"></span>
                      <span className="text-xs font-medium text-white/75">{t("splitPdf.previewReady")}</span>
                    </div>
                  </div>
                </div>

                {/* Content */}
                <div className="p-5">
                  {!splitting ? (
                    <>
                      {/* Selected Pages Preview */}
                      <div className="mb-5">
                        <h3 className=" text-sm font-semibold text-[#14130F] mb-3">
                          {t("splitPdf.previewSelectedPagesTitle")}
                        </h3>
                        <div className="mb-3 flex gap-4 text-sm underline">
                          <button onClick={() => selectPages(pageThumbnails.map(p => p.pageNumber))}>{t("splitPdf.selectAll")}</button>
                          <button onClick={() => selectPages([])}>{t("splitPdf.deselectAll")}</button>
                        </div>
                        <div className="grid grid-cols-4 sm:grid-cols-5 md:grid-cols-6 gap-3 max-h-64 overflow-y-auto p-1">
                          {pageThumbnails.map((page) => (
                            <div
                              key={page.pageNumber}
                              className="relative group rounded-lg overflow-hidden border-2 border-[#14130F] shadow-md"
                            >
                              <div className="aspect-[3/4] bg-white relative overflow-hidden">
                                {page.thumbnail && <NextImage unoptimized width={300} height={400}
                                  src={page.thumbnail}
                                  alt={`Page ${page.pageNumber}`}
                                  className="w-full h-full object-cover object-top"
                                />}
                                
                                {/* Overlay */}
                                <div className="absolute inset-0 bg-white/10" />
                                
                                <button type="button" className="absolute inset-0 p-1 flex items-start"
                                  aria-label={String(page.pageNumber)} aria-pressed={selectedPages.includes(page.pageNumber)}
                                  onClick={() => selectPages(selectedPages.includes(page.pageNumber)
                                    ? selectedPages.filter(number => number !== page.pageNumber)
                                    : [...selectedPages, page.pageNumber].sort((a, b) => a - b))}>
                                  <span className="bg-white rounded-full border border-black w-5 h-5">
                                    {selectedPages.includes(page.pageNumber) && <CheckCircle className="w-full h-full bg-black rounded-full text-white" />}
                                  </span>
                                </button>
                                {/* Preview button */}
                                <button
                                  onClick={() => setPreviewModal({ open: true, page })}
                                  className="absolute top-1 right-1 p-1 bg-white/90 rounded-full shadow opacity-0 group-hover:opacity-100 transition-opacity hover:bg-white"
                                  title={ui("Preview")}
                                >
                                  <Eye className="w-3 h-3 text-slate-600" />
                                </button>
                              </div>
                              
                              {/* Page number */}
                              <div className="text-center py-1 text-xs font-medium bg-[#F7F5F0] text-[#14130F]">
                                {page.pageNumber}
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>

                      {/* Page Range Display */}
                      <div className="bg-[#F7F5F0] rounded-lg p-4 mb-5">
                        <p className=" text-sm font-semibold text-slate-700 mb-2">{t("splitPdf.previewPagesToExtract")}</p>
                        <div className="flex flex-wrap gap-1.5">
                          {selectedPages.map((pageNum) => (
                            <span
                              key={pageNum}
                              className="inline-flex items-center px-2.5 py-1 bg-[#F7F5F0] text-[#14130F] text-xs font-medium rounded-full"
                            >
                              {pageNum}
                            </span>
                          ))}
                        </div>
                      </div>

                      {splitError && <p className="mb-3 text-sm text-[#D6293E] font-medium">{ui(splitError, 'Request failed')}</p>}

                      {/* Split Button */}
                      <button
                        onClick={handleSplit} disabled={!selectedPages.length}
                        className="w-full bg-[#14130F] text-white py-3.5 px-6 rounded-full font-semibold text-sm hover:bg-[#2B5BFF] hover: transition-all flex items-center justify-center gap-2"
                      >
                        <Scissors className="w-4 h-4" />
                        <span>
                          {t("splitPdf.previewSplitButton")
                            .replace("{count}", selectedPages.length)
                            .replace("{plural}", selectedPages.length !== 1 ? "s" : "")}
                        </span>
                      </button>

                      {/* Quick Stats */}
                      <div className="grid grid-cols-3 gap-3 mt-5">
                        <div className="text-center p-3 bg-[#F7F5F0] rounded-lg border border-slate-100">
                          <div className=" text-lg font-bold text-[#14130F]">{selectedPages.length}</div>
                          <div className=" text-xs text-slate-500">{t("splitPdf.previewExtracting")}</div>
                        </div>
                        <div className="text-center p-3 bg-[#F7F5F0] rounded-lg border border-slate-100">
                          <div className=" text-lg font-bold text-[#14130F]">{fileData.pageCount}</div>
                          <div className=" text-xs text-slate-500">{t("splitPdf.previewTotalPages")}</div>
                        </div>
                        <div className="text-center p-3 bg-[#F7F5F0] rounded-lg border border-slate-100">
                          <div className=" text-lg font-bold text-[#14130F]">PDF</div>
                          <div className=" text-xs text-slate-500">{t("splitPdf.previewOutputFormat")}</div>
                        </div>
                      </div>
                    </>
                  ) : (
                    <div className="py-8">
                      {/* Progress Animation */}
                      <div className="text-center mb-6">
                        <div className="relative w-20 h-20 mx-auto mb-5">
                          <div className="absolute inset-0 border-4 border-[#14130F]/15 rounded-full animate-pulse-ring"></div>
                          <div className="absolute inset-0 border-4 border-slate-200 rounded-full"></div>
                          <div className="absolute inset-0 border-4 border-t-purple-600 border-r-purple-600 rounded-full animate-spin"></div>
                          <div className="absolute inset-3 bg-[#F7F5F0] rounded-full flex items-center justify-center">
                            <Scissors className="w-6 h-6 text-[#14130F]" />
                          </div>
                        </div>
                        <ToolProgress progress={progress} />

                      </div>

                      {/* Info Box */}
                      <div className="bg-[#F7F5F0] border border-[#14130F]/15 rounded-xl p-4">
                        <div className="flex items-start gap-3">
                          <div className="w-8 h-8 bg-[#F7F5F0] rounded-lg flex items-center justify-center flex-shrink-0">
                            <Sparkles className="w-4 h-4 text-[#14130F]" />
                          </div>
                          <div>
                            <p className=" text-sm font-semibold text-[#14130F]">{t("splitPdf.previewSplittingTitle")}</p>
                            <p className=" text-xs text-[#14130F] mt-1">
                              {t("splitPdf.previewSplittingDesc")
                                .replace("{count}", selectedPages.length)
                                .replace("{plural}", selectedPages.length !== 1 ? "s" : "")}
                            </p>
                          </div>
                        </div>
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
          </div>
    </Layout>
    </>
  )
}

export async function getStaticProps({ locale }) {
  return {
    props: { messages: getPageMessages(locale, ["splitPdf"]) },
    revalidate: 86400,
  }
}

export default withPreviewSelection(PreviewSplitPdf, 'split-pdf', splitPdfStore)
