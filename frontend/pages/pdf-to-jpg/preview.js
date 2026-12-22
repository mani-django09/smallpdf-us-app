import { useKoreanCopy } from '../../lib/i18n'
import withPreviewSelection from '../../components/withPreviewSelection'
import { inspectPdf } from '../../lib/inspectPdf'
import ToolProgress from '../../components/ToolProgress'
import { useState, useEffect } from "react"
import { useLocalizedRouter } from "../../lib/useLocalizedRouter"
import { getApiUrl } from "../../lib/getApiUrl"
import Layout from "../../components/Layout"
import SEOHead from "../../components/SEOHead"
import { useTranslations } from "../../lib/i18n"
import { getPageMessages } from '../../lib/i18nLoader'
import {
  ImageIcon,
  ArrowLeft,
  CheckCircle2,
  Play,
  FileImage,
  Settings,
} from "lucide-react"
import HeaderAd from "../../components/HeaderAd"
import PromoBanner from "../../components/PromoBanner"
import LoadingPromo from "../../components/LoadingPromo"
import useDailyLimit from '../../hooks/useDailyLimit'
import { pdfToJpgStore } from "./index"
import { goToDownload } from "../../lib/fullPageNav"
import { postWithProgress } from "../../lib/postWithProgress"

function PreviewPDFToJPG() {
  const ui = useKoreanCopy()
  const router = useLocalizedRouter()
  const { handleDailyLimitError, DailyLimitGate } = useDailyLimit()
  const { t, locale } = useTranslations()
  const [fileData, setFileData] = useState(null)
  const [converting, setConverting] = useState(false)
  const [progress, setProgress] = useState(0)
  const [quality, setQuality] = useState("high")
  const [convertError, setConvertError] = useState("")

  useEffect(() => {
    // File comes from memory; after a reload it's gone → back to upload.
    if (pdfToJpgStore.file) {
      setFileData(pdfToJpgStore.file)
    } else {
      router.push("/pdf-to-jpg")
    }
  }, [router])

  const [pages, setPages] = useState(null)
  const [invalid, setInvalid] = useState('')
  useEffect(() => {
    if (!fileData) return
    let active = true
    inspectPdf(fileData.file).then(n => {
      if (active) setPages(n)
    }).catch(error => {
      if (active) setInvalid(error.name === 'PasswordException' ? 'passwordProtected' : 'corrupt')
    })
    return () => { active = false }
  }, [fileData])

  const handleConvert = async () => {
    if (!fileData || !pages) return

    setConverting(true)
    setConvertError("")
    setProgress(0)

    try {
      const file = fileData.file

      const formData = new FormData()
      formData.append("file", file)
      formData.append("quality", quality)

      const API_URL = getApiUrl()
      const convertResponse = await postWithProgress(`${API_URL}/api/pdf-to-jpg`, {
        method: "POST",
        body: formData,
      }, setProgress)

      const result = await convertResponse.json()
      if (handleDailyLimitError(convertResponse.status, result, handleConvert)) { setConverting(false); setProgress(0); return }  // daily-limit upgrade modal

      if (convertResponse.ok) {
        setProgress(100)
        sessionStorage.setItem("jpgConversionResult", JSON.stringify(result))
        pdfToJpgStore.file = null
        setTimeout(() => {
          goToDownload(router, `/pdf-to-jpg/download?file=${encodeURIComponent(result.downloadUrl)}`)
        }, 500)
      } else {
        // Show error inline instead of alert()
        setConvertError(result.error === 'PASSWORD_PROTECTED' ? t('toolErrors.passwordProtected', { name: fileData.name }) : result.error === 'CORRUPT_PDF' ? t('toolErrors.corrupt', { name: fileData.name }) : result.error === 'FILE_TOO_LARGE' ? t('toolErrors.fileTooLarge', { name: fileData.name }) : t('pdfToJpg.conversionFailed') + (result.error || ''))
        setConverting(false)
      }
    } catch (error) {
      console.error("Conversion error:", error)
      setConvertError(t('pdfToJpg.convertError'))
      setConverting(false)
    }
  }
  if (!fileData) {
    return (
      <Layout>
      <div data-homelook-wrap className="min-h-full bg-[#F7F5F0] text-[#14130F]" style={{ fontFamily: "'Sora','Instrument Sans',system-ui,sans-serif" }}>
        <SEOHead title={t("pdfToJpg.previewPageTitle")} noIndex={true} />
        <div className="min-h-screen flex items-center justify-center bg-[#F7F5F0]">
          <div className="text-center">
            <div className="relative w-12 h-12 mx-auto mb-3">
              <div className="absolute inset-0 border-3 border-slate-200 rounded-full"></div>
              <div className="absolute inset-0 border-3 border-t-amber-600 rounded-full animate-spin"></div>
            </div>
            <p className="text-slate-600 font-medium text-sm">{t('pdfToJpg.loading')}</p>
          </div>
        </div>
            </div>
    </Layout>
    )
  }

  return (
    <Layout title={ui("Preview & Convert - PDF to JPG")} description={ui("Preview your PDF and convert to JPG images")}>
      <div data-homelook-wrap className="min-h-full bg-[#F7F5F0] text-[#14130F]" style={{ fontFamily: "'Sora','Instrument Sans',system-ui,sans-serif" }}>
      {/* noIndex — transient post-upload page, no static indexable content */}
      <SEOHead title={t("pdfToJpg.previewPageTitle")} noIndex={true} />
      <style jsx global>{`
        
        .font-display { font-family: 'Plus Jakarta Sans', sans-serif; }
        .font-body { font-family: 'DM Sans', sans-serif; }
      `}</style>

      {/* Compact Header */}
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
            onClick={() => router.push("/pdf-to-jpg")}
            className="mb-3 flex items-center gap-1.5 text-slate-600 hover:text-[#14130F] transition-colors text-xs font-medium group"
          >
            <ArrowLeft className="w-3.5 h-3.5 group-hover:-translate-x-0.5 transition-transform" />
            <span>{t('pdfToJpg.changeFile')}</span>
          </button>

          <div className="flex items-center gap-3">
            <div className="w-10 h-10 bg-white border border-slate-200 rounded-lg flex items-center justify-center">
              <FileImage className="w-5 h-5 text-[#14130F]" />
            </div>
            <div>
              <h1 className=" text-lg sm:text-xl font-extrabold tracking-tight text-[#14130F]">{t('pdfToJpg.readyToExtract')}</h1>
              <p className=" text-xs text-slate-600">{t('pdfToJpg.configureStart')}</p>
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
                {/* File Info Header */}
                <div className="bg-gradient-to-r from-[#14130F] to-[#14130F] p-4">
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 bg-gradient-to-br from-[#14130F] to-[#14130F] rounded-lg flex items-center justify-center shadow-md">
                      <ImageIcon className="w-5 h-5 text-white" />
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className=" text-sm font-semibold text-white truncate">
                        {fileData.name}
                      </p>
                      <p className=" text-xs text-slate-400">
                        {(fileData.size / 1024).toFixed(1)} KB • PDF
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5 bg-[#0F8F4F]/20 px-2.5 py-1 rounded-full">
                      <span className="w-1.5 h-1.5 bg-[#0F8F4F] rounded-full"></span>
                      <span className="text-xs font-medium text-[#0F8F4F]">{t('pdfToJpg.ready')}</span>
                    </div>
                  </div>
                </div>

                {/* Content */}
                <div className="p-5">
                  {!converting ? (
                    <>
                      {/* Quality Selection */}
                      <div className="bg-gradient-to-br from-[#F7F5F0] to-slate-100 rounded-xl p-4 border border-slate-200 mb-5">
                        <div className="flex items-center gap-2 mb-3">
                          <Settings className="w-4 h-4 text-slate-600" />
                          <h3 className=" text-sm font-semibold text-[#14130F]">{t('pdfToJpg.outputQuality')}</h3>
                        </div>
                        <div className="grid grid-cols-3 gap-2">
                          {[
                            { id: "standard", label: t('pdfToJpg.qualityStandard'), dpi: t('pdfToJpg.dpi150'), desc: t('pdfToJpg.goodForWeb') },
                            { id: "high", label: t('pdfToJpg.qualityHigh'), dpi: t('pdfToJpg.dpi300'), desc: t('pdfToJpg.printQuality') },
                            { id: "maximum", label: t('pdfToJpg.qualityMaximum'), dpi: t('pdfToJpg.dpi600'), desc: t('pdfToJpg.bestDetail') },
                          ].map((option) => (
                            <button
                              key={option.id}
                              onClick={() => setQuality(option.id)}
                              className={`p-3 rounded-lg border-2 transition-all text-left ${
 quality === option.id
 ? "border-amber-500 bg-amber-50"
 : "border-slate-200 hover:border-slate-300"
 }`}
                            >
                              <div className=" text-xs font-semibold text-[#14130F]">{ui(option.label)}</div>
                              <div className="text-xs text-amber-600 font-medium">{option.dpi}</div>
                              <div className="text-xs text-slate-500 mt-0.5">{ui(option.desc)}</div>
                            </button>
                          ))}
                        </div>
                      </div>

                      {!pages ? (
                        <p className="mb-4 rounded-xl bg-amber-50 p-4" role={invalid ? 'alert' : 'status'}>
                          {invalid ? t('toolErrors.' + invalid, { name: fileData.name }) : t('toolProgress.checking')}
                        </p>
                      ) : (
                      <div className="bg-gradient-to-br from-amber-50 to-yellow-50 rounded-xl p-5 text-center border border-amber-200 mb-5">
                        <div className="inline-flex items-center justify-center w-12 h-12 bg-white rounded-xl shadow-sm mb-3 border border-amber-200">
                          <CheckCircle2 className="w-6 h-6 text-[#0F8F4F]" />
                        </div>
                        <h3 className=" text-base font-bold text-[#14130F] mb-1">
                          {t('pdfToJpg.analyzedSuccess')}
                        </h3>
                        <p className=" text-sm text-slate-600">{t('pdfToJpg.pagesReady')}</p>
                      </div>

                      )}
                      {/* Conversion Error */}
                      {convertError && (
                        <div className="mb-4 bg-[#FFDCDC] border border-[#D6293E]/30 rounded-xl p-4 flex items-start gap-3">
                          <span className="text-[#D6293E] mt-0.5">⚠</span>
                          <div className="flex-1">
                            <p className=" text-sm text-[#D6293E]">{ui(convertError, 'Request failed')}</p>
                            <button
                              onClick={() => setConvertError("")}
                              className="text-xs text-[#D6293E] hover:text-[#D6293E] mt-1 underline"
                            >
                              {t('pdfToJpg.dismiss')}
                            </button>
                          </div>
                        </div>
                      )}

                      {/* Convert Button */}
                      <button
                        disabled={!pages}
                        onClick={handleConvert}
                        className="w-full bg-gradient-to-r from-[#14130F] to-[#14130F] text-white py-3.5 px-6 rounded-full font-semibold text-sm hover:from-[#2B5BFF] hover:to-[#2B5BFF] hover:shadow-lg hover: transition-all flex items-center justify-center gap-2"
                      >
                        <Play className="w-4 h-4" />
                        <span>{t('pdfToJpg.extractButton')}</span>
                      </button>

                      {/* Quick Stats */}
                      <div className="grid grid-cols-3 gap-3 mt-5">
                        <div className="text-center p-3 bg-[#F7F5F0] rounded-lg border border-slate-100">
                          <div className=" text-lg font-bold text-[#14130F]">
                            {(fileData.size / 1024).toFixed(0)}
                          </div>
                          <div className=" text-xs text-slate-500">{t('pdfToJpg.kbSize')}</div>
                        </div>
                        <div className="text-center p-3 bg-[#F7F5F0] rounded-lg border border-slate-100">
                          <div className=" text-lg font-bold text-[#0F8F4F]">{pages ?? '–'}</div>
                          <div className=" text-xs text-slate-500">{t('batchRun.pages')}</div>
                        </div>
                        <div className="text-center p-3 bg-[#F7F5F0] rounded-lg border border-slate-100">
                          <div className=" text-lg font-bold text-amber-600">{{ standard: 150, high: 300, maximum: 600 }[quality]}</div>
                          <div className=" text-xs text-slate-500">{t('pdfToJpg.dpiOutput')}</div>
                        </div>
                      </div>
                    </>
                  ) : (
                    <div className="py-6">
                      <div className="text-center mb-5">
                        <div className="relative w-14 h-14 mx-auto mb-4">
                          <div className="absolute inset-0 border-4 border-slate-200 rounded-full"></div>
                          <div className="absolute inset-0 border-4 border-t-amber-600 border-r-amber-600 rounded-full animate-spin"></div>
                        </div>
                        <ToolProgress progress={progress} />

                      </div>

                      <div className="bg-amber-50 border border-amber-200 rounded-lg p-3">
                        <p className=" text-xs text-amber-800 text-center">
                          {t('pdfToJpg.extractingImages')}
                        </p>
                      </div>

                      <div className="flex justify-center mt-3">
                        <LoadingPromo />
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
  )
}

export async function getStaticProps({ locale }) {
  return {
    props: { messages: getPageMessages(locale, ["pdfToJpg"]) },
    revalidate: 86400,
  }
}

export default withPreviewSelection(PreviewPDFToJPG, 'pdf-to-jpg', pdfToJpgStore)
