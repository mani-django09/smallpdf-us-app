import { useKoreanCopy } from '../../lib/i18n'
import withPreviewSelection from '../../components/withPreviewSelection'
import { updatePreview } from '../../lib/previewSelection'
import ToolProgress from '../../components/ToolProgress'
import { useState, useEffect, useRef } from "react"
import { useLocalizedRouter } from "../../lib/useLocalizedRouter"
import Layout from "../../components/Layout"
import SEOHead from "../../components/SEOHead"
import { useNamespaceMessages } from "../../lib/i18n"
import { getPageMessages } from "../../lib/i18nLoader"
import {
  FileText,
  ArrowLeft,
  Play,
  Trash2,
  FileSpreadsheet,
} from "lucide-react"
import HeaderAd from "../../components/HeaderAd"
import PromoBanner from "../../components/PromoBanner"
import LoadingPromo from "../../components/LoadingPromo"
import { getApiUrl } from "../../lib/getApiUrl"
import useDailyLimit from '../../hooks/useDailyLimit'
import { useFileSizeGuard } from "../../hooks/useFileSizeGuard"
import { pdfToExcelStore } from "./index"
import { goToDownload } from "../../lib/fullPageNav"
import { postWithProgress } from "../../lib/postWithProgress"

function PreviewPdfToExcel() {
  const ui = useKoreanCopy()
  const router = useLocalizedRouter()
  const { handleDailyLimitError, DailyLimitGate } = useDailyLimit()
  const t = useNamespaceMessages("pdfToExcel")

  const [filesData, setFilesData] = useState([])
  const [converting, setConverting] = useState(false)
  const [progress, setProgress] = useState(0)
  const [selectedFiles, setSelectedFiles] = useState([])
  const [error, setError] = useState("")
  const { handleApiError, PremiumGateModal } = useFileSizeGuard("pdf-to-excel")

  const routerRef = useRef(router)
  useEffect(() => { routerRef.current = router })

  useEffect(() => {
    // Files live in memory (pdfToExcelStore) — the old base64-in-sessionStorage
    // copy overflowed the ~5 MB quota for PDFs over ~3.7 MB, so "Convert" on
    // the upload page silently did nothing. After a reload the files are gone,
    // so go back to the upload page instead of showing an unconvertible list.
    if (pdfToExcelStore.files.length > 0) {
      setFilesData(pdfToExcelStore.files)
      setSelectedFiles(pdfToExcelStore.files.map((f) => f.id))
    } else {
      routerRef.current.push("/pdf-to-excel")
    }
  }, [])

  const toggleFileSelection = (id) => {
    setSelectedFiles((prev) =>
      prev.includes(id) ? prev.filter((fid) => fid !== id) : [...prev, id],
    )
  }

  const removeFile = (id) => {
    const newFiles = filesData.filter((f) => f.id !== id)
    setFilesData(newFiles)
    setSelectedFiles((prev) => prev.filter((fid) => fid !== id))
    pdfToExcelStore.files = newFiles
    updatePreview('pdf-to-excel', pdfToExcelStore)

    if (newFiles.length === 0) {
      router.push("/pdf-to-excel")
    }
  }

  const formatFileSize = (bytes) => {
    if (bytes >= 1024 * 1024) {
      return (bytes / (1024 * 1024)).toFixed(1) + " MB"
    }
    return (bytes / 1024).toFixed(1) + " KB"
  }

  const handleConvert = async () => {
    const filesToConvert = filesData.filter((f) => selectedFiles.includes(f.id))
    if (filesToConvert.length === 0) return

    setConverting(true)
    setError("")
    setProgress(0)

    try {
      const formData = new FormData()

      for (const fileData of filesToConvert) {
        formData.append("files", fileData.file, fileData.name)
      }

      const apiUrl = getApiUrl()
      const convertResponse = await postWithProgress(`${apiUrl}/api/pdf-to-excel`, {
        method: "POST",
        body: formData,
      }, setProgress)

      // A proxy error page (413/502) is HTML, not JSON.
      const result = await convertResponse.json().catch(() => ({}))
      // Limit modals take over — put the page back so the user can continue.
      if (handleDailyLimitError(convertResponse.status, result, handleConvert) || handleApiError(convertResponse, result)) {
        setConverting(false); setProgress(0); return
      }

      if (convertResponse.ok) {
        setProgress(100)
        sessionStorage.setItem(
          "pdfToExcelConvertResult",
          JSON.stringify({
            ...result,
            fileCount: filesToConvert.length,
            totalSize: filesToConvert.reduce((acc, f) => acc + f.size, 0),
          }),
        )
        setTimeout(() => {
          goToDownload(router, `/pdf-to-excel/download?jobId=${result.jobId}`)
        }, 500)
      } else {
        // Shown on the page (these used to be English alert() pop-ups).
        console.error("Conversion failed:", result)
        setError(result.message || (t.conversionFailedAlert + (result.error || convertResponse.status)))
        setConverting(false); setProgress(0)
      }
    } catch (error) {
      console.error("Error:", error)
      setError((t.conversionErrorAlert || "Conversion error: ") + (ui(error.message, 'Request failed') || ""))
      setConverting(false); setProgress(0)
    }
  }

  const totalSize = filesData.reduce((acc, f) => acc + f.size, 0)
  const selectedCount = selectedFiles.length

  if (filesData.length === 0) {
    return (
      <Layout>
      <div data-homelook-wrap className="min-h-full bg-[#F7F5F0] text-[#14130F]" style={{ fontFamily: "'Sora','Instrument Sans',system-ui,sans-serif" }}>
        <SEOHead title={t.previewPageTitle} noIndex={true} />
        <div className="min-h-screen flex items-center justify-center bg-[#F7F5F0]">
          <div className="text-center">
            <div className="relative w-12 h-12 mx-auto mb-4">
              <div className="absolute inset-0 border-3 border-[#14130F]/15 rounded-full"></div>
              <div className="absolute inset-0 border-3 border-t-blue-600 rounded-full animate-spin"></div>
            </div>
            <p className="text-slate-600 font-medium text-sm">{t.previewLoadingText}</p>
          </div>
        </div>
            </div>
    </Layout>
    )
  }

  return (
    <Layout title={t.previewPageTitle}>
      <div data-homelook-wrap className="min-h-full bg-[#F7F5F0] text-[#14130F]" style={{ fontFamily: "'Sora','Instrument Sans',system-ui,sans-serif" }}>
      {/* noIndex=true — preview is a transient post-upload page with no static content for search engines */}
      <SEOHead title={t.previewPageTitle} noIndex={true} />
      <style jsx global>{`
        @import url('https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800&family=Manrope:wght@500;600;700;800&display=swap');
        .font-display { font-family: 'Manrope', sans-serif; }
        .font-body { font-family: 'Inter', sans-serif; }
      `}</style>

      {/* Header */}
      <div className="py-6 bg-[#F7F5F0] border-b border-slate-200">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-4">
              <button
                onClick={() => router.push("/pdf-to-excel")}
                className="flex items-center gap-2 text-slate-600 hover:text-[#14130F] transition-colors"
              >
                <ArrowLeft className="w-5 h-5" />
                <span className=" text-sm font-medium">{t.previewChangeFile}</span>
              </button>
            </div>
            <h1 className=" text-xl font-extrabold tracking-tight text-[#14130F]">{t.previewHeader}</h1>
            <div className="w-24" />
          </div>
        </div>
      </div>

      {/* Header Ad */}
      <div className="bg-[#F7F5F0] px-4 sm:px-6 lg:px-8 pt-6">
        <div className="max-w-6xl mx-auto">
          <HeaderAd />
        </div>
      </div>

      {/* Main Content */}
      <div className="bg-[#F7F5F0] min-h-screen py-8">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">

            {/* File List Panel */}
            <div className="lg:col-span-2">
              <div className="bg-white rounded-2xl shadow-lg overflow-hidden">
                {/* Panel Header */}
                <div className="px-6 py-4 border-b border-slate-100 bg-[#F7F5F0] flex items-center justify-between">
                  <div>
                    <h2 className=" text-lg font-semibold text-[#14130F]">
                      {t.previewFilesTitle}
                    </h2>
                    <p className=" text-sm text-slate-500">{t.previewFilesSubtitle}</p>
                  </div>
                  <div className="flex items-center gap-3">
                    <button
                      onClick={() => setSelectedFiles(filesData.map((f) => f.id))}
                      className="text-xs font-medium text-[#14130F] hover:text-[#14130F] transition-colors"
                    >
                      {t.previewSelectAll}
                    </button>
                    <span className="text-slate-300">|</span>
                    <button
                      onClick={() => setSelectedFiles([])}
                      className="text-xs font-medium text-slate-500 hover:text-slate-700 transition-colors"
                    >
                      {t.previewDeselectAll}
                    </button>
                  </div>
                </div>

                <div className="divide-y divide-slate-100 max-h-[500px] overflow-y-auto">
                  {filesData.map((file) => (
                    <div
                      key={file.id}
                      className={`p-4 flex items-center gap-4 transition-colors ${
 selectedFiles.includes(file.id) ? "bg-[#F7F5F0]/50" : "hover:bg-slate-50"
 }`}
                    >
                      <label className="flex items-center cursor-pointer">
                        <input
                          type="checkbox"
                          checked={selectedFiles.includes(file.id)}
                          onChange={() => toggleFileSelection(file.id)}
                          className="w-5 h-5 rounded border-slate-300 text-[#14130F] focus:ring-[#14130F] cursor-pointer"
                        />
                      </label>

                      <div className="relative flex-shrink-0">
                        <div className="w-14 h-14 bg-[#14130F] rounded-xl flex items-center justify-center shadow-md">
                          <FileText className="w-7 h-7 text-white" />
                        </div>
                        <div className="absolute -bottom-1 -right-1 w-6 h-6 bg-[#14130F] rounded-md flex items-center justify-center">
                          <FileSpreadsheet className="w-3 h-3 text-white" />
                        </div>
                      </div>

                      <div className="flex-1 min-w-0">
                        <p className=" font-medium text-[#14130F] truncate">{file.name}</p>
                        <div className="flex items-center gap-3 mt-1">
                          <span className=" text-sm text-slate-500">{formatFileSize(file.size)}</span>
                          <span className="inline-flex items-center px-2 py-0.5 rounded text-xs font-medium bg-[#F7F5F0] text-[#14130F]">
                            PDF
                          </span>
                          <span className="text-slate-300">→</span>
                          <span className="inline-flex items-center px-2 py-0.5 rounded text-xs font-medium bg-[#D5F1DE] text-[#0F8F4F]">
                            XLSX
                          </span>
                        </div>
                      </div>

                      <button
                        onClick={() => removeFile(file.id)}
                        className="p-2 text-slate-400 hover:text-[#D6293E] hover:bg-[#FFDCDC] rounded-lg transition-all"
                        title={t.previewRemoveFile}
                      >
                        <Trash2 className="w-5 h-5" />
                      </button>
                    </div>
                  ))}
                </div>

                {/* Convert Button */}
                <div className="p-6 bg-[#F7F5F0] border-t border-slate-100">
                  {converting ? (
                    <div className="space-y-4">
                      <ToolProgress progress={progress} />

                      <p className=" text-xs text-slate-500 text-center">{t.previewWaitText}</p>
                      <div className="flex justify-center">
                        <LoadingPromo />
                      </div>
                    </div>
                  ) : (
                    <>
                    {error && (
                      <div role="alert" className="mb-3 bg-[#FFDCDC] border border-[#D6293E]/30 text-[#D6293E] text-sm rounded-lg p-3">
                        {ui(error, 'Request failed')}
                      </div>
                    )}
                    <button
                      onClick={handleConvert}
                      disabled={selectedCount === 0}
                      className={`w-full py-4 rounded-xl font-semibold text-lg flex items-center justify-center gap-3 transition-all duration-300 ${
 selectedCount > 0
 ? "bg-gradient-to-r from-[#14130F] to-[#14130F] text-white shadow-lg hover:shadow-xl hover:from-[#2B5BFF] hover:to-[#2B5BFF]"
 : "bg-slate-200 text-slate-400 cursor-not-allowed"
 }`}
                    >
                      <Play className="w-5 h-5" />
                      <span>
                        {t.previewConvertButton
                          .replace("{count}", selectedCount)
                          .replace("{plural}", selectedCount !== 1 ? "s" : "")}
                      </span>
                    </button>
                    </>
                  )}
                </div>
              </div>
            </div>

            {/* Sidebar */}
            <div className="space-y-6">
              {/* Sidebar Ad */}
              <div className="hidden lg:block bg-white rounded-2xl shadow-lg p-3">
                <PromoBanner slot={0} />
              </div>

              {/* Sidebar Ad 2 */}
              <div className="hidden lg:block bg-white rounded-2xl shadow-lg p-3">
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
  )
}

export async function getStaticProps({ locale }) {
  return {
    props: { messages: getPageMessages(locale, ["pdfToExcel"]) },
    revalidate: 86400,
  }
}

export default withPreviewSelection(PreviewPdfToExcel, 'pdf-to-excel', pdfToExcelStore)
