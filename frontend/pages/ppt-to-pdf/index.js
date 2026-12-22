import { useKoreanCopy } from '../../lib/i18n'
import { openToolPreview } from '../../lib/previewSelection'
import { useState, useRef, useCallback } from "react"
import { useLocalizedRouter } from "../../lib/useLocalizedRouter"
import Layout from "../../components/Layout"
import RelatedTools from '../../components/RelatedTools'
import HeaderAd from "../../components/HeaderAd"
import SEOHead from "../../components/SEOHead"
import { useTranslations } from "../../lib/i18n"
import { getPageMessages } from '../../lib/i18nLoader'
import { useFileSizeGuard } from "../../hooks/useFileSizeGuard"
import { useBatchGuard } from "../../hooks/useBatchGuard"
import {
  Presentation,
  Upload,
  CheckCircle,
  Shield,
  Zap,
  Clock,
  Star,
  ArrowRight,
  FileText,
  ChevronDown,
  ChevronUp,
  Layers,
  Monitor,
  FileCheck,
  Lock,
  Sparkles,
  Image,
  Type,
  AlertCircle,
  Trash2,
} from "lucide-react"
import PlanLimitsNote from "../../components/PlanLimitsNote"

// In-memory hand-off of the selected File objects to the preview page.
export const pptToPdfStore = { files: [] }

export default function PptToPdf() {
  const ui = useKoreanCopy()
const router = useLocalizedRouter()
  const { t } = useTranslations()
  const { checkFiles, PremiumGateModal } = useFileSizeGuard('ppt-to-pdf')
  const { checkBatch, BatchGateModal } = useBatchGuard('ppt-to-pdf')
  const fileInputRef = useRef(null)
  const [isDragging, setIsDragging] = useState(false)
  const [files, setFiles] = useState([])
  const [error, setError] = useState("")
  const [openFaq, setOpenFaq] = useState(null)

  const MAX_FILES = 10
  const processFiles = useCallback(
    (newFiles) => {
      const ACCEPTED_EXTENSIONS = [".ppt", ".pptx", ".odp"]
      const ACCEPTED_TYPES = [
        "application/vnd.ms-powerpoint",
        "application/vnd.openxmlformats-officedocument.presentationml.presentation",
        "application/vnd.oasis.opendocument.presentation",
      ]

      const validateFile = (file) => {
        const ext = "." + file.name.split(".").pop().toLowerCase()

        if (!ACCEPTED_EXTENSIONS.includes(ext) && !ACCEPTED_TYPES.includes(file.type)) {
          return { valid: false, error: `${file.name}: ${t('pptToPdf.errorInvalidType')}` }
        }

        // Size is checked by checkFiles() against the user's real plan — this
        // fixed 5 MB check also blocked Starter/Pro users.

        return { valid: true }
      }

      setError("")
      const fileArray = Array.from(newFiles)

      if (!checkFiles(fileArray)) return
      if (!checkBatch(fileArray)) return
      if (files.length + fileArray.length > MAX_FILES) {
        setError(t('pptToPdf.errorMaxFiles'))
        return
      }

      const validFiles = []
      const errors = []

      fileArray.forEach((file) => {
        const validation = validateFile(file)
        if (validation.valid) {
          validFiles.push(file)
        } else {
          errors.push(validation.error)
        }
      })

      if (errors.length > 0) {
        setError(errors.join(". "))
      }

      if (validFiles.length > 0) {
        const filesWithIds = validFiles.map((file) => ({
          id: Math.random().toString(36).substr(2, 9),
          file,
          name: file.name,
          size: file.size,
          type: file.type,
        }))

        if (errors.length) return
        setFiles(filesWithIds)
        pptToPdfStore.files = filesWithIds
        openToolPreview(router, 'ppt-to-pdf', pptToPdfStore)
      }
    },
    [files.length, checkFiles, checkBatch, t, router],
  )

  const handleDragOver = useCallback((e) => {
    e.preventDefault()
    setIsDragging(true)
  }, [])

  const handleDragLeave = useCallback((e) => {
    e.preventDefault()
    setIsDragging(false)
  }, [])

  const handleDrop = useCallback(
    (e) => {
      e.preventDefault()
      setIsDragging(false)
      processFiles(e.dataTransfer.files)
    },
    [processFiles],
  )

  const handleFileSelect = useCallback(
    (e) => {
      if (e.target.files) {
        processFiles(e.target.files)
      }
    },
    [processFiles],
  )

  const handleConvert = async () => {
    if (files.length === 0) return

    // Hand the File objects over in memory. Base64 copies in sessionStorage hit
    // the ~5 MB quota for anything over ~3.7 MB (most presentations), setItem
    // threw and "Convert" silently did nothing.
    pptToPdfStore.files = files.map((f) => ({ id: f.id, name: f.name, size: f.size, type: f.type, file: f.file }))
    openToolPreview(router, 'ppt-to-pdf', pptToPdfStore)
  }

  const formatFileSize = (bytes) => {
    if (bytes >= 1024 * 1024) {
      return (bytes / (1024 * 1024)).toFixed(1) + " MB"
    }
    return (bytes / 1024).toFixed(1) + " KB"
  }

  const removeFile = (id) => {
    setFiles((prev) => prev.filter((f) => f.id !== id))
  }

  const getFileExtension = (filename) => {
    return filename.split(".").pop().toUpperCase()
  }

  const getExtensionColor = (filename) => {
    const ext = filename.split(".").pop().toLowerCase()
    switch (ext) {
      case "pptx":
        return "bg-[#14130F]"
      case "ppt":
        return "bg-[#14130F]"
      case "odp":
        return "bg-[#14130F]"
      default:
        return "bg-slate-600"
    }
  }

  const faqs = [
    { q: t('pptToPdf.faq1Question'), a: t('pptToPdf.faq1Answer') },
    { q: t('pptToPdf.faq2Question'), a: t('pptToPdf.faq2Answer') },
    { q: t('pptToPdf.faq3Question'), a: t('pptToPdf.faq3Answer') },
    { q: t('pptToPdf.faq4Question'), a: t('pptToPdf.faq4Answer') },
    { q: t('pptToPdf.faq5Question'), a: t('pptToPdf.faq5Answer') },
    { q: t('pptToPdf.faq6Question'), a: t('pptToPdf.faq6Answer') },
  ]

  const structuredData = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "WebApplication",
        name: "PPT to PDF Converter",
        description:
          ui("Transform your PowerPoint presentations into polished PDF documents at no cost. Works with PPT and PPTX files while maintaining flawless visual quality."),
        // url omitted — SEOHead generates the correct localized URL dynamically
        applicationCategory: "UtilityApplication",
        operatingSystem: "Any",
        offers: {
          "@type": "Offer",
          price: "0",
          priceCurrency: "USD",
        },
        // aggregateRating removed — add back only when real verified user reviews exist
        featureList: [
          "Transform PPT files to PDF",
          "Process PPTX presentations",
          "Maintain slide aesthetics",
          "Retain visual elements and graphics",
          "Handle multiple files at once",
          "Browser-based - no downloads required",
        ],
      },
      {
        "@type": "FAQPage",
        mainEntity: faqs.map((faq) => ({
          "@type": "Question",
          name: faq.q,
          acceptedAnswer: {
            "@type": "Answer",
            text: faq.a,
          },
        })),
      },
      {
        "@type": "HowTo",
        name: "Steps to Transform PowerPoint into PDF",
        description: ui("Turn your presentation slides into a PDF document with this simple three-step process"),
        step: [
          {
            "@type": "HowToStep",
            position: 1,
            name: "Add Your Presentation",
            text: ui("Drop your PPT or PPTX file into the upload area or use the file browser. Batch uploads of up to 10 files are supported."),
          },
          {
            "@type": "HowToStep",
            position: 2,
            name: "Let Us Handle the Rest",
            text: ui("Our engine processes your slides automatically, carefully preserving your layouts, embedded media, and visual styling."),
          },
          {
            "@type": "HowToStep",
            position: 3,
            name: "Grab Your PDF",
            text: ui("Your finished PDF is ready almost immediately. Download it for printing, emailing, or long-term storage."),
          },
        ],
      },
      // BreadcrumbList omitted from per-page schema — SEOHead's defaultStructuredData
      // already emits a correct localized BreadcrumbList for every page.
    ],
  }

  return (
    <Layout>
      <div data-homelook-wrap className="min-h-full bg-[#F7F5F0] text-[#14130F]" style={{ fontFamily: "'Sora','Instrument Sans',system-ui,sans-serif" }}>
      {/* Header Ad */}
      <div className="px-4 pt-5">
        <div className="max-w-4xl mx-auto">
          <HeaderAd />
        </div>
      </div>

      <SEOHead
        title={t('pptToPdf.pageTitle')}
        description={t('pptToPdf.pageDescription')}
        keywords="ppt to pdf, pptx to pdf, powerpoint to pdf, convert ppt to pdf, presentation to pdf, ppt converter, powerpoint converter, free ppt to pdf, online ppt to pdf, pptx converter"
        ogImage="/og-ppt-to-pdf.jpg"
        structuredData={structuredData}
      />

      <style jsx global>{`
        @import url("https://fonts.googleapis.com/css2?family=DM+Sans:wght@400;500;600;700&family=Plus+Jakarta+Sans:wght@500;600;700;800&display=swap");
        .font-display {
          font-family: "Plus Jakarta Sans", sans-serif;
        }
        .font-body {
          font-family: "DM Sans", sans-serif;
        }
        

        @keyframes bounce-slow {
          0%,
          100% {
            transform: translateY(0);
          }
          50% {
            transform: translateY(-4px);
          }
        }
        .animate-bounce-slow {
          animation: bounce-slow 2s ease-in-out infinite;
        }
      `}</style>

      {/* Hero Section */}
      <div className="bg-gradient-to-br from-white via-[#F7F5F0] to-[#F7F5F0] border-b border-[#14130F]/15">
        <div className="max-w-4xl mx-auto px-4 pt-4 pb-4 text-center">
          <h1 className=" text-3xl md:text-4xl font-extrabold tracking-tight text-[#14130F] mb-3">
            {t('pptToPdf.heroTitle')} <span className="text-[#2B5BFF]">{t('pptToPdf.heroOnlineFree')}</span>
          </h1>

          <p className=" text-base text-slate-600 max-w-2xl mx-auto mb-2">
            {t('pptToPdf.heroSubtitle')}
          </p>
        </div>
      </div>

      {/* Upload Section */}
      <div className="bg-gradient-to-br from-[#F7F5F0] via-[#F7F5F0] to-[#F7F5F0] py-8 px-4">
        <div className="absolute top-0 left-0 w-64 h-64 bg-[#ECE8DD] rounded-full mix-blend-multiply filter blur-3xl opacity-30 animate-blob"></div>
        <div className="absolute -bottom-8 right-20 w-64 h-64 bg-[#ECE8DD] rounded-full mix-blend-multiply filter blur-3xl opacity-30 animate-blob animation-delay-2000"></div>

        <div className="max-w-2xl mx-auto">
          <div className="bg-white rounded-2xl shadow-xl border border-[#14130F]/15 p-6">
            {files.length > 0 ? (
              <>
                {/* File Info */}
                <div className="flex items-center justify-between mb-6 pb-6 border-b border-[#14130F]/15">
                  <div className="flex items-center gap-4">
                    <div className="w-14 h-14 bg-[#F7F5F0] rounded-xl flex items-center justify-center">
                      <Presentation className="w-7 h-7 text-[#14130F]" />
                    </div>
                    <div>
                      <p className=" text-lg font-semibold text-[#14130F]">
                        {files.length} {files.length > 1 ? t('pptToPdf.filesSelected') : t('pptToPdf.fileSelected')}
                      </p>
                      <p className="text-sm text-slate-500">
                        {formatFileSize(files.reduce((acc, f) => acc + f.size, 0))} {ui("total")}
                      </p>
                    </div>
                  </div>
                  <button
                    onClick={() => setFiles([])}
                    className="p-2.5 hover:bg-[#FFDCDC] rounded-lg transition-colors"
                    title={ui("Remove all files")}
                  >
                    <Trash2 className="w-5 h-5 text-[#D6293E]" />
                  </button>
                </div>

                {/* Selected Files List */}
                <div className="max-h-64 overflow-y-auto space-y-2 mb-6">
                  {files.map((file) => (
                    <div
                      key={file.id}
                      className="flex items-center justify-between p-3 bg-[#F7F5F0] rounded-xl group"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div className={`w-10 h-10 ${getExtensionColor(file.name)} rounded-lg flex items-center justify-center flex-shrink-0`}>
                          <Presentation className="w-5 h-5 text-white" />
                        </div>
                        <div className="min-w-0">
                          <p className=" text-sm font-medium text-slate-800 truncate">{file.name}</p>
                          <div className="flex items-center gap-2">
                            <span className=" text-xs text-slate-500">{formatFileSize(file.size)}</span>
                            <span className={`text-xs px-1.5 py-0.5 rounded font-medium ${getExtensionColor(file.name)} text-white`}>
                              {getFileExtension(file.name)}
                            </span>
                          </div>
                        </div>
                      </div>
                      <button
                        onClick={(e) => {
                          e.stopPropagation()
                          removeFile(file.id)
                        }}
                        className="opacity-0 group-hover:opacity-100 text-slate-400 hover:text-[#D6293E] transition-all p-1"
                      >
                        <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                        </svg>
                      </button>
                    </div>
                  ))}
                </div>

                {/* Convert Button */}
                <button
                  onClick={handleConvert}
                  className="w-full bg-[#14130F] text-white py-4 rounded-xl font-bold text-base hover:bg-[#2B5BFF] transition-all duration-300 shadow-lg hover:shadow-xl flex items-center justify-center gap-2 transform hover:scale-105"
                >
                  <FileText className="w-5 h-5" />
                  <span>{t('pptToPdf.convertButton')}</span>
                </button>
              </>
            ) : (
              <>
                <div
                  onDragOver={handleDragOver}
                  onDragLeave={handleDragLeave}
                  onDrop={handleDrop}
                  className={`relative rounded-xl transition-all duration-300 ${
 isDragging
 ? "border-4 border-[#14130F] bg-[#F7F5F0] scale-102 shadow-lg"
 : "border-3 border-dashed border-[#14130F]/15 hover:border-[#14130F] hover:bg-[#F7F5F0] hover:shadow-md"
 }`}
                  style={{ borderWidth: isDragging ? "4px" : "3px" }}
                >
                  <input
                    type="file"
                    ref={fileInputRef}
                    className="hidden"
                    accept=".ppt,.pptx,.odp,application/vnd.ms-powerpoint,application/vnd.openxmlformats-officedocument.presentationml.presentation"
                    multiple
                    onChange={handleFileSelect}
                  />
<PlanLimitsNote tool="ppt-to-pdf" />

                  <div className="p-6 sm:p-10 text-center">
                    <div className="mb-3">
                      <div className="inline-flex items-center justify-center w-12 h-12 sm:w-16 sm:h-16 bg-[#14130F] rounded-2xl mb-2 sm:mb-3 shadow-xl transform hover:scale-110 transition-transform duration-300">
                        <Presentation className="w-8 h-8 text-white animate-bounce-slow" />
                      </div>
                    </div>

                    <h3 className=" text-xl font-bold text-[#14130F] mb-2">
                      {isDragging ? t('pptToPdf.dropHere') : t('pptToPdf.uploadDropTitle')}
                    </h3>
                    <p className=" text-sm text-slate-500 mb-3 sm:mb-4">
                      {t('pptToPdf.uploadDropSubtitle')}
                    </p>

                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="inline-flex items-center gap-2 bg-[#14130F] text-white px-6 sm:px-8 py-3 sm:py-4 rounded-full font-bold text-base hover:bg-[#2B5BFF] transition-all duration-300 hover: transform hover:scale-105"
                    >
                      <Upload className="w-5 h-5" />
                      <span>{t('pptToPdf.chooseButton')}</span>
                    </button>

                    <div className="mt-4 flex items-center justify-center gap-4 text-xs text-slate-500">
                      <div className="flex items-center gap-1">
                        <CheckCircle className="w-3.5 h-3.5 text-[#14130F]" />
                        <span>{t('pptToPdf.badgeFormat')}</span>
                      </div>
                      <div className="w-1 h-1 bg-slate-400 rounded-full"></div>
                      <div className="flex items-center gap-1">
                        <Shield className="w-3.5 h-3.5 text-slate-600" />
                        <span>{t('pptToPdf.badgeSecure')}</span>
                      </div>
                      <div className="w-1 h-1 bg-slate-400 rounded-full"></div>
                      <div className="flex items-center gap-1">
                        <Zap className="w-3.5 h-3.5 text-[#14130F]" />
                        <span>{t('pptToPdf.badgeInstant')}</span>
                      </div>
                    </div>
                  </div>
                </div>
              </>
            )}

            {error && (
              <div className="mt-4 bg-[#FFDCDC] border-2 border-[#D6293E]/30 rounded-xl p-4 flex items-start gap-3">
                <AlertCircle className="w-5 h-5 text-[#D6293E] flex-shrink-0 mt-0.5" />
                <p className=" text-sm text-[#D6293E] font-medium">{ui(error, 'Request failed')}</p>
              </div>
            )}

            {files.length === 0 && (
              <p className="text-center text-sm text-slate-600 mt-5">
                {t('pptToPdf.uploadSupport')}
              </p>
            )}
          </div>
        </div>
      </div>

      {/* How It Works Section */}
      <section className="py-16 sm:py-20 bg-white">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="text-center mb-12">
            <h2 className=" text-3xl sm:text-4xl font-bold text-[#14130F] mb-4">
              {t('pptToPdf.stepsTitle')}
            </h2>
            <p className=" text-lg text-slate-600 max-w-2xl mx-auto">
              {t('pptToPdf.stepsSubtitle')}
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-8">
            {[
              {
                step: "01",
                icon: Upload,
                title: t('pptToPdf.step1Title'),
                description: t('pptToPdf.step1Desc'),
                color: "from-[#14130F] to-[#14130F]",
              },
              {
                step: "02",
                icon: Layers,
                title: t('pptToPdf.step2Title'),
                description: t('pptToPdf.step2Desc'),
                color: "from-[#14130F] to-[#14130F]",
              },
              {
                step: "03",
                icon: FileText,
                title: t('pptToPdf.step3Title'),
                description: t('pptToPdf.step3Desc'),
                color: "from-[#14130F] to-[#14130F]",
              },
            ].map((item, i) => (
              <div key={i} className="relative group">
                <div className="bg-[#F7F5F0] rounded-2xl p-8 h-full transition-all duration-300 hover:shadow-xl hover:-translate-y-1">
                  <div className="absolute -top-4 left-8">
                    <span className=" text-6xl font-bold text-[#14130F]/15 group-hover:text-[#14130F] transition-colors">
                      {item.step}
                    </span>
                  </div>

                  <div
                    className={`relative w-16 h-16 bg-gradient-to-br ${item.color} rounded-2xl flex items-center justify-center mb-6 shadow-lg`}
                  >
                    <item.icon className="w-8 h-8 text-white" />
                  </div>

                  <h3 className=" text-xl font-bold text-[#14130F] mb-3">{ui(item.title)}</h3>
                  <p className=" text-slate-600">{ui(item.description)}</p>
                </div>

                {/* Connector Arrow */}
                {i < 2 && (
                  <div className="hidden md:block absolute top-1/2 -right-4 transform -translate-y-1/2 z-10">
                    <ArrowRight className="w-8 h-8 text-slate-300" />
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Features Section */}
      <section className="py-16 sm:py-20 bg-[#F7F5F0]">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="text-center mb-12">
            <h2 className=" text-3xl sm:text-4xl font-bold text-[#14130F] mb-4">
              {t('pptToPdf.featuresTitle')}
            </h2>
            <p className=" text-lg text-slate-600 max-w-2xl mx-auto">
              {t('pptToPdf.featuresSubtitle')}
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
            {[
              {
                icon: Layers,
                title: t('pptToPdf.feature1Title'),
                description: t('pptToPdf.feature1Desc'),
                color: "bg-[#14130F]",
              },
              {
                icon: Image,
                title: t('pptToPdf.feature2Title'),
                description: t('pptToPdf.feature2Desc'),
                color: "bg-[#14130F]",
              },
              {
                icon: Type,
                title: t('pptToPdf.feature3Title'),
                description: t('pptToPdf.feature3Desc'),
                color: "bg-[#14130F]",
              },
              {
                icon: Zap,
                title: t('pptToPdf.feature4Title'),
                description: t('pptToPdf.feature4Desc'),
                color: "bg-amber-500",
              },
              {
                icon: Shield,
                title: t('pptToPdf.feature5Title'),
                description: t('pptToPdf.feature5Desc'),
                color: "bg-[#14130F]",
              },
              {
                icon: Monitor,
                title: t('pptToPdf.feature6Title'),
                description: t('pptToPdf.feature6Desc'),
                color: "bg-[#14130F]",
              },
            ].map((feature, i) => (
              <div
                key={i}
                className="bg-white p-6 rounded-2xl shadow-sm hover:shadow-lg transition-all duration-300 border border-slate-100"
              >
                <div className={`w-12 h-12 ${feature.color} rounded-xl flex items-center justify-center mb-4 shadow-lg`}>
                  <feature.icon className="w-6 h-6 text-white" />
                </div>
                <h3 className=" text-lg font-bold text-[#14130F] mb-2">{ui(feature.title)}</h3>
                <p className=" text-slate-600 text-sm">{ui(feature.description)}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Supported Formats */}
      <section className="py-16 sm:py-20 bg-white">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-12 items-center">
            <div>
              <h2 className=" text-3xl sm:text-4xl font-bold text-[#14130F] mb-6">
                {t('pptToPdf.formatsTitle')}
              </h2>
              <p className=" text-lg text-slate-600 mb-8">
                {t('pptToPdf.formatsSubtitle')}
              </p>

              <div className="space-y-4">
                {[
                  t('pptToPdf.formatItem1'),
                  t('pptToPdf.formatItem2'),
                  t('pptToPdf.formatItem3'),
                  t('pptToPdf.formatItem4'),
                  t('pptToPdf.formatItem5'),
                  t('pptToPdf.formatItem6'),
                ].map((item, i) => (
                  <div key={i} className="flex items-start gap-3">
                    <CheckCircle className="w-6 h-6 text-[#14130F] flex-shrink-0 mt-0.5" />
                    <span className=" text-slate-700">{item}</span>
                  </div>
                ))}
              </div>
            </div>

            <div className="bg-gradient-to-br from-[#F7F5F0] to-[#F7F5F0] rounded-3xl p-8">
              <div className="text-center mb-6">
                <h3 className=" text-xl font-bold text-[#14130F] mb-2">{t('pptToPdf.pipelineTitle')}</h3>
                <p className=" text-slate-600 text-sm">{t('pptToPdf.pipelineSubtitle')}</p>
              </div>

              <div className="flex items-center justify-center gap-4">
                <div className="bg-white p-6 rounded-2xl shadow-sm text-center flex-1">
                  <div className="w-16 h-16 bg-[#14130F] rounded-2xl flex items-center justify-center mx-auto mb-4 shadow-lg">
                    <Presentation className="w-8 h-8 text-white" />
                  </div>
                  <span className=" font-bold text-[#14130F]">PPT/PPTX</span>
                  <p className=" text-xs text-slate-500 mt-1">{t('pptToPdf.sourceLabel')}</p>
                </div>

                <ArrowRight className="w-8 h-8 text-[#14130F] flex-shrink-0" />

                <div className="bg-white p-6 rounded-2xl shadow-sm text-center flex-1">
                  <div className="w-16 h-16 bg-[#14130F] rounded-2xl flex items-center justify-center mx-auto mb-4 shadow-lg">
                    <FileText className="w-8 h-8 text-white" />
                  </div>
                  <span className=" font-bold text-[#14130F]">PDF</span>
                  <p className=" text-xs text-slate-500 mt-1">{t('pptToPdf.resultLabel')}</p>
                </div>
              </div>

              <div className="mt-6 text-center">
                <p className=" text-sm text-slate-600">
                  {t('pptToPdf.pipelineCompat')}
                </p>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Deep-dive — unique, tool-specific content (not shared boilerplate) */}
      <section className="py-16 sm:py-20 bg-white border-t border-slate-100">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="text-center mb-12">
            <h2 className=" text-3xl sm:text-4xl font-bold text-[#14130F] mb-4">{t('pptToPdf.diveTitle')}</h2>
            <p className=" text-lg text-slate-600">{t('pptToPdf.diveSubtitle')}</p>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {[
              [t('pptToPdf.dive1Title'), t('pptToPdf.dive1Desc')],
              [t('pptToPdf.dive2Title'), t('pptToPdf.dive2Desc')],
              [t('pptToPdf.dive3Title'), t('pptToPdf.dive3Desc')],
              [t('pptToPdf.dive4Title'), t('pptToPdf.dive4Desc')],
              [t('pptToPdf.dive5Title'), t('pptToPdf.dive5Desc')],
              [t('pptToPdf.dive6Title'), t('pptToPdf.dive6Desc')],
            ].map(([title, desc], i) => (
              <div key={i} className="bg-[#F7F5F0] rounded-2xl p-6 border border-slate-200">
                <h3 className=" text-lg font-bold text-[#14130F] mb-2">{ui(title)}</h3>
                <p className=" text-sm text-slate-600 leading-relaxed">{ui(desc)}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* FAQ Section */}
      <section className="py-16 sm:py-20 bg-[#F7F5F0]">
        <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="text-center mb-12">
            <h2 className=" text-3xl sm:text-4xl font-bold text-[#14130F] mb-4">
              {t('pptToPdf.faqTitle')}
            </h2>
            <p className=" text-lg text-slate-600">{t('pptToPdf.faqSubtitle')}</p>
          </div>

          <div className="space-y-4">
            {faqs.map((faq, i) => (
              <div key={i} className="bg-white rounded-2xl shadow-sm border border-slate-100 overflow-hidden">
                <button
                  onClick={() => setOpenFaq(openFaq === i ? null : i)}
                  className="w-full flex items-center justify-between p-6 text-left hover:bg-slate-50 transition-colors"
                >
                  <span className=" font-semibold text-[#14130F] pr-4">{ui(faq.q)}</span>
                  {openFaq === i ? (
                    <ChevronUp className="w-5 h-5 text-[#14130F] flex-shrink-0" />
                  ) : (
                    <ChevronDown className="w-5 h-5 text-slate-400 flex-shrink-0" />
                  )}
                </button>
                {openFaq === i && (
                  <div className="px-6 pb-6">
                    <p className=" text-slate-600">{ui(faq.a)}</p>
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* CTA Section */}
      <section className="py-16 sm:py-20 bg-gradient-to-br from-[#14130F] via-[#14130F] to-[#14130F]">
        <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 text-center">
          <h2 className=" text-3xl sm:text-4xl font-bold text-white mb-4">
            {t('pptToPdf.ctaTitle')}
          </h2>
          <p className=" text-lg text-white/75 mb-8 max-w-2xl mx-auto">
            {t('pptToPdf.ctaSubtitle')}
          </p>

          <button
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-3 bg-white text-[#14130F] px-8 py-4 rounded-xl font-semibold text-lg shadow-xl hover:shadow-2xl transition-all duration-300 hover:-translate-y-1"
          >
            <Upload className="w-6 h-6" />
            <span>{t('pptToPdf.ctaButton')}</span>
          </button>

          <p className=" text-sm text-white/75 mt-6">
            {t('pptToPdf.ctaNote')}
          </p>
        </div>
      </section>

      {/* Related Tools */}
      <section className="py-16 sm:py-20 bg-white">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="text-center mb-12">
            <h2 className=" text-3xl font-bold text-[#14130F] mb-4">{t('pptToPdf.relatedToolsTitle')}</h2>
            <p className=" text-slate-600">{t('pptToPdf.relatedToolsSubtitle')}</p>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-4">
            {[
              { name: t('pptToPdf.relatedTool1'), href: "/pdf-to-ppt", icon: Presentation, color: "bg-[#14130F]" },
              { name: t('pptToPdf.relatedTool2'), href: "/word-to-pdf", icon: FileText, color: "bg-[#14130F]" },
              { name: t('pptToPdf.relatedTool3'), href: "/excel-to-pdf", icon: FileCheck, color: "bg-[#14130F]" },
              { name: t('pptToPdf.relatedTool4'), href: "/merge-pdf", icon: Layers, color: "bg-[#14130F]" },
              { name: t('pptToPdf.relatedTool5'), href: "/compress-pdf", icon: Zap, color: "bg-amber-500" },
              { name: t('pptToPdf.relatedTool6'), href: "/pdf-to-jpg", icon: Image, color: "bg-[#14130F]" },
            ].map((tool) => (
              <a
                key={tool.name}
                href={tool.href}
                className="group p-4 bg-[#F7F5F0] rounded-xl hover:bg-white hover:shadow-lg transition-all duration-300 text-center"
              >
                <div
                  className={`w-12 h-12 ${tool.color} rounded-xl flex items-center justify-center mx-auto mb-3 shadow-md group-hover:scale-110 transition-transform`}
                >
                  <tool.icon className="w-6 h-6 text-white" />
                </div>
                <span className=" text-sm font-semibold text-[#14130F]">{ui(tool.name)}</span>
              </a>
            ))}
          </div>
        </div>
      </section>
      <RelatedTools look="home" current="ppt-to-pdf" />
      {PremiumGateModal}
      {BatchGateModal}
          </div>
    </Layout>
  )
}

export async function getStaticProps({ locale }) {
  return {
    props: { messages: getPageMessages(locale, ["pptToPdf"]) },
    revalidate: 86400,
  }
}
