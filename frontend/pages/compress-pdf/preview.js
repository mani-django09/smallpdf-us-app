import { useState, useEffect, useRef } from "react"
import { useLocalizedRouter } from "../../lib/useLocalizedRouter"
import Layout from "../../components/Layout"
import SEOHead from "../../components/SEOHead"
import { useTranslations } from '../../lib/i18n'
import { getPageMessages } from '../../lib/i18nLoader'
import { FileText, ArrowLeft, Play, Trash2, CheckCircle, Minimize2, Target } from "lucide-react"
import { compressPdfStore } from "./index"
import HeaderAd from "../../components/HeaderAd"
import PromoBanner from "../../components/PromoBanner"
import { useFileSizeGuard } from "../../hooks/useFileSizeGuard"
import useDailyLimit from "../../hooks/useDailyLimit"
import { goToDownload } from "../../lib/fullPageNav"
import { stashFiles } from "../../lib/fileStash"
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

export default function PreviewCompressPdf() {
  const router = useLocalizedRouter()
  const { t, locale } = useTranslations()
  const { handleApiError, PremiumGateModal } = useFileSizeGuard('compress-pdf')
  const { handleDailyLimitError, DailyLimitGate } = useDailyLimit()
  const [filesData, setFilesData] = useState([])
  const [compressing, setCompressing] = useState(false)
  const [progress, setProgress] = useState(0)
  const [stage, setStage] = useState("")
  const [selectedFiles, setSelectedFiles] = useState([])
  // The only mode: fit each PDF just under an exact KB size (e.g. a portal
  // with a 200 KB cap). The server picks the best quality that still fits.
  const [targetSizeKB, setTargetSizeKB] = useState(200)
  const [customTargetInput, setCustomTargetInput] = useState("")
  const [error, setError] = useState("")

  const routerRef = useRef(router)
  useEffect(() => { routerRef.current = router })

  useEffect(() => {
    // Read raw File objects from memory store (no size limit, no base64 needed)
    if (compressPdfStore.files && compressPdfStore.files.length > 0) {
      const files = compressPdfStore.files
      setFilesData(files)
      setSelectedFiles(files.map((f) => f.id))
      // Default: the largest preset that still actually shrinks the smallest file.
      const smallest = Math.min(...files.map((f) => f.size))
      const fitting = [500, 200, 100, 50, 20].find((kb) => kb * 1024 < smallest * 0.9)
      setTargetSizeKB(fitting || 20)
    } else {
      // Store cleared (e.g. page refresh) — send back to upload
      routerRef.current.push("/compress-pdf")
    }
  }, [])

  const toggleFileSelection = (id) => {
    setSelectedFiles((prev) => (prev.includes(id) ? prev.filter((fid) => fid !== id) : [...prev, id]))
  }

  const removeFile = (id) => {
    const newFiles = filesData.filter((f) => f.id !== id)
    setFilesData(newFiles)
    setSelectedFiles((prev) => prev.filter((fid) => fid !== id))
    compressPdfStore.files = newFiles

    if (newFiles.length === 0) {
      router.push("/compress-pdf")
    }
  }

  const formatFileSize = (bytes) => {
    if (bytes >= 1024 * 1024) {
      return (bytes / (1024 * 1024)).toFixed(2) + " " + t('compressPdf.unitMB')
    }
    return (bytes / 1024).toFixed(1) + " " + t('compressPdf.unitKB')
  }

  const handleCompress = async () => {
  const filesToCompress = filesData.filter((f) => selectedFiles.includes(f.id))
  if (filesToCompress.length === 0) return

  setCompressing(true)
  setError("")
  setProgress(0)
  setStage(t('compressPdf.preview.stages.uploading'))

  // Real progress (lib/postWithProgress): upload bytes to 45%, then the
  // server phase keeps creeping instead of freezing at 95% after 13 s.
  // The stage text follows the bar.
  const serverStages = [
    t('compressPdf.preview.stages.analyzing'),
    t('compressPdf.preview.stages.optimizing'),
    t('compressPdf.preview.stages.compressing'),
    t('compressPdf.preview.stages.finalizing'),
  ]
  const onProgress = (p) => {
    setProgress(p)
    if (p >= 45) setStage(serverStages[Math.min(serverStages.length - 1, Math.floor((p - 45) / 13))])
  }

  try {
    const formData = new FormData()

    // Append raw File objects directly — no base64 conversion needed
    for (const fileData of filesToCompress) {
      formData.append("files", fileData.file, fileData.name)
    }
    formData.append("targetSizeKB", String(targetSizeKB))

    const resp = await postWithProgress(`${getApiUrl()}/api/compress-pdf-batch`, { method: "POST", body: formData }, onProgress, { slow: 3 })
    const status = resp.status
    const body = await resp.json().catch(() => null)

    if (status < 200 || status >= 300) {
      // Limit modals take over — put the page back so the user can continue.
      if (handleDailyLimitError(status, body) || handleApiError({ status }, body)) {
        setCompressing(false); setProgress(0); setStage("")
        return
      }
      if (status === 413) throw new Error(t('compressPdf.preview.errorTooLarge'))
      if (body?.error === "CORRUPT_PDF") throw new Error(t('compressPdf.preview.errorCorrupt'))
      // `error` is sometimes a code (FILE_SIZE_LIMIT_EXCEEDED), sometimes a sentence.
      const readable = body?.message || (typeof body?.error === "string" && /\s/.test(body.error) ? body.error : "")
      throw new Error(readable || t('compressPdf.preview.errorFailed'))
    }

    const result = body

    setProgress(100)
    setStage(t('compressPdf.preview.stages.complete'))

    sessionStorage.setItem(
      "pdfCompressResult",
      JSON.stringify({
        ...result,
        fileCount: filesToCompress.length,
        fileName: filesToCompress[0]?.name,
        totalOriginalSize: filesToCompress.reduce((acc, f) => acc + f.size, 0),
        targetSizeKB,
      }),
    )
    
    // Keep the originals in this browser (IndexedDB) so the result page can compress them
    // again with another target / without some pages. The next page is a full page load.
    await stashFiles(result.jobId, filesToCompress.map((f) => f.file))
    setTimeout(() => {
      goToDownload(router, `/compress-pdf/download?jobId=${result.jobId}`)
    }, 500)
  } catch (error) {
    console.error("Compression Error:", error)
    // Previously the spinner just vanished with no message, so people kept
    // clicking Compress (13 retries in a minute seen in the logs).
    setError(error?.network ? t('compressPdf.preview.errorNetwork') : (error?.message || t('compressPdf.preview.errorFailed')))
    setCompressing(false)
    setProgress(0)
    setStage("")
  }
}

  const totalSize = filesData.reduce((acc, f) => acc + f.size, 0)
  const selectedCount = selectedFiles.length

  const targetSizePresets = [20, 50, 100, 200, 500]
  const isCustomTarget = !targetSizePresets.includes(targetSizeKB)

  if (filesData.length === 0) {
    return (
      <Layout>
        <SEOHead
          title={`${t("compressPdf.preview.readyToCompress")} | SmallPDF.us`}
          description="Review and compress your PDF files."
          noIndex={true}
        />
        <div className="min-h-screen flex items-center justify-center bg-[#F7F5F0] text-[#14130F]" style={{ fontFamily: "'Sora','Instrument Sans',system-ui,sans-serif" }}>
          <div className="text-center">
            <div className="relative w-12 h-12 mx-auto mb-3">
              <div className="absolute inset-0 border-[3px] border-[#14130F]/10 rounded-full"></div>
              <div className="absolute inset-0 border-[3px] border-t-[#14130F] rounded-full animate-spin"></div>
            </div>
            <p className="text-[#14130F]/65 font-medium text-sm">{t('compressPdf.gettingReady')}</p>
          </div>
        </div>
      </Layout>
    )
  }

  return (
    <Layout title="Preview & Compress - PDF Compressor" description="Review your PDF files and compress them">
      <SEOHead
        title={`${t("compressPdf.preview.readyToCompress")} | SmallPDF.us`}
        description="Review and compress your PDF files."
        noIndex={true}
      />
      {/* Homepage look (cream / ink), same as the compress-pdf upload page. 2026-12-15 */}
      <div className="bg-[#F7F5F0] text-[#14130F]" style={{ fontFamily: "'Sora','Instrument Sans',system-ui,sans-serif" }}>

      {/* Header */}
      <div className="border-b border-[#14130F]/10">
        <div className="max-w-5xl mx-auto px-4 py-5">
          <button
            onClick={() => router.push("/compress-pdf")}
            className="mb-3 flex items-center gap-1.5 text-[#14130F]/65 hover:text-[#14130F] transition-colors text-xs font-semibold group"
          >
            <ArrowLeft className="w-3.5 h-3.5 group-hover:-translate-x-0.5 transition-transform" />
            <span>{t('compressPdf.preview.changeFiles')}</span>
          </button>

          <div className="flex items-center gap-3">
            <div className="w-11 h-11 bg-[#D5F1DE] rounded-2xl flex items-center justify-center">
              <Minimize2 className="w-5 h-5 text-[#0F8F4F]" />
            </div>
            <div>
              <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight">
                {t('compressPdf.preview.readyToCompress')} {filesData.length} PDF{filesData.length > 1 ? "s" : ""}
              </h1>
              <p className="text-sm text-[#14130F]/65">{t('compressPdf.preview.chooseTargetSize')}</p>
            </div>
          </div>
        </div>
      </div>

      {/* Header Ad */}
      <div className="px-4 pt-6">
        <div className="max-w-4xl mx-auto">
          <HeaderAd />
        </div>
      </div>

      {/* Main Content */}
      <div className="min-h-screen py-6 px-4">
        <div className="max-w-5xl mx-auto">
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
            {/* Main Card */}
            <div className="lg:col-span-2">
              <div className="bg-white rounded-[28px] border-2 border-[#14130F] overflow-hidden shadow-[0_28px_60px_-24px_rgba(20,19,15,0.35)]">
                {/* Header */}
                <div className="bg-[#14130F] p-4 sm:px-5">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-3">
                      <div className="w-11 h-11 bg-white/10 rounded-2xl flex items-center justify-center flex-shrink-0">
                        <Minimize2 className="w-5 h-5 text-white" />
                      </div>
                      <div>
                        <p className="text-sm font-bold text-white">
                          {selectedCount} {t('compressPdf.preview.selectedOf')} {filesData.length} {t('compressPdf.preview.selected')}
                        </p>
                        <p className="text-xs text-white/60 mt-0.5">{t('compressPdf.preview.total')}: {formatFileSize(totalSize)}</p>
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 bg-[#C6F432] px-2.5 py-1 rounded-full">
                      <span className="w-1.5 h-1.5 bg-[#14130F] rounded-full"></span>
                      <span className="text-xs font-bold text-[#14130F]">{t('compressPdf.preview.ready')}</span>
                    </div>
                  </div>
                </div>

                {/* Content */}
                <div className="p-5 sm:p-6">
                  {!compressing ? (
                    <>
                      {/* Target size picker */}
                      <div className="mb-5">
                        <h3 className="text-sm font-bold mb-2 inline-flex items-center gap-1.5">
                          <Target className="w-4 h-4" />
                          {t('compressPdf.preview.modeTarget')}
                        </h3>
                      <div>
                        <p className="text-xs text-[#14130F]/60 mb-3">{t('compressPdf.preview.targetHint')}</p>
                        <div className="flex flex-wrap gap-2 mb-3">
                          {targetSizePresets.map((kb) => (
                            <button
                              key={kb}
                              onClick={() => { setTargetSizeKB(kb); setCustomTargetInput("") }}
                              aria-pressed={!isCustomTarget && targetSizeKB === kb}
                              className={`px-4 py-2 rounded-full border-2 text-sm font-bold transition-all ${
                                !isCustomTarget && targetSizeKB === kb
                                  ? "border-[#14130F] bg-[#14130F] text-white"
                                  : "border-[#14130F]/15 hover:border-[#14130F] bg-white text-[#14130F]"
                              }`}
                            >
                              {kb} KB
                            </button>
                          ))}
                        </div>
                        <div className="flex items-center gap-2">
                          <span className="text-xs font-semibold text-[#14130F]/60">{t('compressPdf.preview.custom')}</span>
                          <div className="relative">
                            <input
                              type="number"
                              min="5"
                              max="500000"
                              placeholder={t('compressPdf.preview.customPlaceholder')}
                              value={customTargetInput}
                              onChange={(e) => {
                                const v = e.target.value
                                setCustomTargetInput(v)
                                const n = parseInt(v, 10)
                                if (Number.isFinite(n) && n >= 5) setTargetSizeKB(n)
                              }}
                              className={`w-28 pl-3 pr-9 py-1.5 rounded-full border-2 text-sm font-semibold outline-none transition-all ${
                                isCustomTarget
                                  ? "border-[#14130F] bg-[#F7F5F0] text-[#14130F]"
                                  : "border-[#14130F]/15 focus:border-[#14130F] text-[#14130F]"
                              }`}
                            />
                            <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-[#14130F]/45 font-medium pointer-events-none">
                              KB
                            </span>
                          </div>
                        </div>
                      </div>
                      </div>

                      {/* File List */}
                      <div className="mb-5">
                        <div className="flex items-center justify-between mb-3">
                          <h3 className="text-sm font-bold">{t('compressPdf.preview.yourPdfFiles')}</h3>
                          <button
                            onClick={() =>
                              setSelectedFiles(
                                selectedFiles.length === filesData.length ? [] : filesData.map((f) => f.id),
                              )
                            }
                            className="text-xs font-semibold underline underline-offset-2 text-[#14130F]/70 hover:text-[#14130F]"
                          >
                            {selectedFiles.length === filesData.length ? t('compressPdf.preview.deselectAll') : t('compressPdf.preview.selectAll')}
                          </button>
                        </div>
                        <div className="space-y-2 max-h-72 overflow-y-auto">
                          {filesData.map((f) => (
                            <div
                              key={f.id}
                              onClick={() => toggleFileSelection(f.id)}
                              className={`relative group cursor-pointer rounded-2xl border-2 transition-all p-3 flex items-center gap-3 ${
                                selectedFiles.includes(f.id)
                                  ? "border-[#14130F] bg-[#F7F5F0]"
                                  : "border-[#14130F]/10 bg-white hover:border-[#14130F]/40"
                              }`}
                            >
                              <div className="w-10 h-10 bg-[#D5F1DE] rounded-xl flex items-center justify-center flex-shrink-0 relative">
                                <FileText className="w-5 h-5 text-[#0F8F4F]" />
                                {selectedFiles.includes(f.id) && (
                                  <div className="absolute -top-1 -right-1 w-4 h-4 bg-[#14130F] rounded-full flex items-center justify-center">
                                    <CheckCircle className="w-3 h-3 text-white" />
                                  </div>
                                )}
                              </div>
                              <div className="flex-1 min-w-0">
                                <p className="text-sm font-semibold truncate">{f.name}</p>
                                <p className="text-xs text-[#14130F]/55">{formatFileSize(f.size)}</p>
                              </div>
                              <button
                                onClick={(e) => {
                                  e.stopPropagation()
                                  removeFile(f.id)
                                }}
                                aria-label="Remove"
                                className="p-1.5 bg-white rounded-full border border-[#14130F]/15 opacity-100 lg:opacity-0 lg:group-hover:opacity-100 transition-opacity"
                              >
                                <Trash2 className="w-4 h-4 text-[#D6293E]" />
                              </button>
                            </div>
                          ))}
                        </div>
                      </div>

                      {error && (
                        <div role="alert" className="mb-3 bg-[#FFDCDC] text-[#14130F] text-sm font-medium rounded-2xl p-3">
                          {error}
                        </div>
                      )}

                      {/* Compress Button */}
                      <button
                        onClick={handleCompress}
                        disabled={selectedCount === 0}
                        className="w-full bg-[#14130F] text-white py-4 px-6 rounded-full font-bold text-base hover:bg-[#2B5BFF] transition-all flex items-center justify-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-[#14130F] focus-visible:ring-offset-2"
                      >
                        <Play className="w-4 h-4" />
                        <span>
                          {selectedCount !== 1 ? t('compressPdf.preview.compressBtnPlural').replace('{n}', selectedCount) : t('compressPdf.preview.compressBtn').replace('{n}', selectedCount)}
                        </span>
                      </button>

                      {/* Stats */}
                      <div className="grid grid-cols-3 gap-3 mt-5">
                        <div className="text-center p-3 bg-[#F7F5F0] rounded-2xl">
                          <div className="text-lg font-extrabold">{selectedCount}</div>
                          <div className="text-xs text-[#14130F]/55">{t('compressPdf.preview.selected')}</div>
                        </div>
                        <div className="text-center p-3 bg-[#F7F5F0] rounded-2xl">
                          <div className="text-lg font-extrabold">
                            ≤{targetSizeKB} KB
                          </div>
                          <div className="text-xs text-[#14130F]/55">{t('compressPdf.preview.modeTarget')}</div>
                        </div>
                        <div className="text-center p-3 bg-[#F7F5F0] rounded-2xl">
                          <div className="text-lg font-extrabold">&lt;10s</div>
                          <div className="text-xs text-[#14130F]/55">{t('compressPdf.preview.estTime')}</div>
                        </div>
                      </div>
                    </>
                  ) : (
                    <div className="py-6">
                      <div className="text-center mb-5">
                        <div className="relative w-14 h-14 mx-auto mb-4">
                          <div className="absolute inset-0 border-4 border-[#14130F]/10 rounded-full"></div>
                          <div className="absolute inset-0 border-4 border-t-[#14130F] border-r-[#14130F] rounded-full animate-spin"></div>
                        </div>
                        <p className="text-base font-bold mb-0.5">{stage}</p>
                        <p className="text-sm text-[#14130F]/65">{progress}{t('compressPdf.preview.percentComplete')}</p>
                      </div>

                      <div className="bg-[#F7F5F0] rounded-full h-2.5 overflow-hidden mb-4 border border-[#14130F]/10">
                        <div
                          className="bg-[#C6F432] h-full transition-all duration-300 ease-out rounded-full"
                          style={{ width: `${progress}%` }}
                        />
                      </div>

                      <div className="bg-[#F7F5F0] rounded-2xl p-3">
                        <p className="text-xs text-[#14130F]/70 text-center">
                          {selectedCount !== 1 ? t('compressPdf.preview.compressBtnPlural').replace('{n}', selectedCount) : t('compressPdf.preview.compressBtn').replace('{n}', selectedCount)}{" "}
                          (≤{targetSizeKB} KB)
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
              <div className="bg-white rounded-[24px] p-3 border-2 border-[#14130F]/10">
                <PromoBanner slot={0} />
              </div>

              {/* Sidebar Ad 2 */}
              <div className="bg-white rounded-[24px] p-3 border-2 border-[#14130F]/10">
                <PromoBanner slot={1} />
              </div>

            </div>
          </div>
        </div>
      </div>
      </div>
      {PremiumGateModal}
      {DailyLimitGate}
    </Layout>
  )
}

export async function getStaticProps({ locale }) {
  return {
    props: { messages: getPageMessages(locale, ["compressPdf"]) },
    revalidate: 86400,
  }
}
