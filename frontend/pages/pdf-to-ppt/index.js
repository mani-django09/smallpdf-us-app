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
  Edit3,
  AlertCircle,
  Trash2,
} from "lucide-react"
import PlanLimitsNote from "../../components/PlanLimitsNote"

// In-memory hand-off of the selected File objects to the preview page.
export const pdfToPptStore = { files: [] }

export default function PdfToPpt() {
  const ui = useKoreanCopy()
  const router = useLocalizedRouter()
  const { t } = useTranslations()
  const { checkFiles, PremiumGateModal } = useFileSizeGuard('pdf-to-ppt')
  const { checkBatch, BatchGateModal } = useBatchGuard('pdf-to-ppt')
  const fileInputRef = useRef(null)
  const [isDragging, setIsDragging] = useState(false)
  const [files, setFiles] = useState([])
  const [error, setError] = useState("")
  const [openFaq, setOpenFaq] = useState(null)

  const MAX_FILES = 10
  const processFiles = useCallback(
    (newFiles) => {
      const ACCEPTED_EXTENSIONS = [".pdf"]
      const ACCEPTED_TYPES = ["application/pdf"]

      const validateFile = (file) => {
        const ext = "." + file.name.split(".").pop().toLowerCase()

        if (!ACCEPTED_EXTENSIONS.includes(ext) && !ACCEPTED_TYPES.includes(file.type)) {
          return { valid: false, error: `${file.name}: ${t('pdfToPpt.errorInvalidType')}` }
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
        setError(t('pdfToPpt.errorMaxFiles'))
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
        pdfToPptStore.files = filesWithIds
        openToolPreview(router, 'pdf-to-ppt', pdfToPptStore)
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
    pdfToPptStore.files = files.map((f) => ({ id: f.id, name: f.name, size: f.size, type: f.type, file: f.file }))
    openToolPreview(router, 'pdf-to-ppt', pdfToPptStore)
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

  const faqs = [
    {
      q: t('pdfToPpt.faq1Question'),
      a: t('pdfToPpt.faq1Answer'),
    },
    {
      q: t('pdfToPpt.faq2Question'),
      a: t('pdfToPpt.faq2Answer'),
    },
    {
      q: t('pdfToPpt.faq3Question'),
      a: t('pdfToPpt.faq3Answer'),
    },
    {
      q: t('pdfToPpt.faq4Question'),
      a: t('pdfToPpt.faq4Answer'),
    },
    {
      q: t('pdfToPpt.faq5Question'),
      a: t('pdfToPpt.faq5Answer'),
    },
    {
      q: t('pdfToPpt.faq6Question'),
      a: t('pdfToPpt.faq6Answer'),
    },
  ]

  // Tool-specific structured data — SEOHead handles site-level graph, canonical, and all hreflang
  const baseUrl = process.env.NEXT_PUBLIC_SITE_URL || 'https://smallpdf.us'
  const structuredData = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "WebApplication",
        // Use t() so schema language matches page content for every locale
        name: t('pdfToPpt.heroTitle'),
        description: t('pdfToPpt.pageDescription'),
        // Dynamic URL — correct for every locale, not hardcoded to EN
        url: `${baseUrl}${router.locale === 'en' ? '' : '/' + router.locale}/pdf-to-ppt/`,
        applicationCategory: "UtilityApplication",
        operatingSystem: "Any",
        offers: {
          "@type": "Offer",
          price: "0",
          priceCurrency: "USD",
        },
        // No aggregateRating — fake ratings risk a Google manual action penalty
        featureList: [
          t('pdfToPpt.feature1Title'),
          t('pdfToPpt.feature2Title'),
          t('pdfToPpt.feature3Title'),
          t('pdfToPpt.feature4Title'),
          t('pdfToPpt.feature5Title'),
          t('pdfToPpt.feature6Title'),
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
        // HowTo fully localized via t() — schema language now matches page language
        "@type": "HowTo",
        name: t('pdfToPpt.stepsTitle'),
        description: t('pdfToPpt.stepsSubtitle'),
        step: [
          {
            "@type": "HowToStep",
            position: 1,
            name: t('pdfToPpt.step1Title'),
            text: t('pdfToPpt.step1Desc'),
          },
          {
            "@type": "HowToStep",
            position: 2,
            name: t('pdfToPpt.step2Title'),
            text: t('pdfToPpt.step2Desc'),
          },
          {
            "@type": "HowToStep",
            position: 3,
            name: t('pdfToPpt.step3Title'),
            text: t('pdfToPpt.step3Desc'),
          },
        ],
      },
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

      {/*
        SEOHead is inside Layout so Next.js <Head> merging works correctly.
        It auto-builds: self-referencing canonical per locale, all 8 hreflang
        tags (de/fr/es/it/id/pt/ja/en + x-default), localized OG/Twitter meta,
        and robots directives. Never pass a hardcoded `canonical` prop here -
        SEOHead derives it dynamically from router.pathname so every localized
        page gets its own correct canonical URL.
      */}
      <SEOHead
        title={t('pdfToPpt.pageTitle')}
        description={t('pdfToPpt.pageDescription')}
        keywords="pdf to ppt, pdf to pptx, pdf to powerpoint, convert pdf to ppt, pdf to presentation, pdf converter, powerpoint converter, free pdf to ppt, online pdf to powerpoint, editable ppt from pdf"
        ogImage="/og-pdf-to-ppt.jpg"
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
            {t('pdfToPpt.heroTitle')} <span className="text-[#2B5BFF]">{t('pdfToPpt.heroOnlineFree')}</span>
          </h1>

          <p className=" text-base text-slate-600 max-w-2xl mx-auto mb-2">
            {t('pdfToPpt.heroSubtitle')}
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
                      <FileText className="w-7 h-7 text-[#14130F]" />
                    </div>
                    <div>
                      <p className=" text-lg font-semibold text-[#14130F]">
                        {files.length} {files.length > 1 ? t('pdfToPpt.filesSelected') : t('pdfToPpt.fileSelected')}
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
                        <div className="w-10 h-10 bg-[#14130F] rounded-lg flex items-center justify-center flex-shrink-0">
                          <FileText className="w-5 h-5 text-white" />
                        </div>
                        <div className="min-w-0">
                          <p className=" text-sm font-medium text-slate-800 truncate">{file.name}</p>
                          <p className=" text-xs text-slate-500">{formatFileSize(file.size)}</p>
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
                  <Presentation className="w-5 h-5" />
                  <span>{t('pdfToPpt.convertButton')}</span>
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
                    accept=".pdf,application/pdf"
                    multiple
                    onChange={handleFileSelect}
                  />
<PlanLimitsNote tool="pdf-to-ppt" />

                  <div className="p-6 sm:p-10 text-center">
                    <div className="mb-3">
                      <div className="inline-flex items-center justify-center w-12 h-12 sm:w-16 sm:h-16 bg-[#14130F] rounded-2xl mb-2 sm:mb-3 shadow-xl transform hover:scale-110 transition-transform duration-300">
                        <Presentation className="w-8 h-8 text-white animate-bounce-slow" />
                      </div>
                    </div>

                    <h3 className=" text-xl font-bold text-[#14130F] mb-2">
                      {isDragging ? t('pdfToPpt.dropHere') : t('pdfToPpt.uploadDropTitle')}
                    </h3>
                    <p className=" text-sm text-slate-500 mb-3 sm:mb-4">
                      {t('pdfToPpt.uploadDropSubtitle')}
                    </p>

                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="inline-flex items-center gap-2 bg-[#14130F] text-white px-6 sm:px-8 py-3 sm:py-4 rounded-full font-bold text-base hover:bg-[#2B5BFF] transition-all duration-300 hover: transform hover:scale-105"
                    >
                      <Upload className="w-5 h-5" />
                      <span>{t('pdfToPpt.chooseButton')}</span>
                    </button>

                    <div className="mt-4 flex items-center justify-center gap-4 text-xs text-slate-500">
                      <div className="flex items-center gap-1">
                        <CheckCircle className="w-3.5 h-3.5 text-[#14130F]" />
                        <span>{t('pdfToPpt.badgePdfFormat')}</span>
                      </div>
                      <div className="w-1 h-1 bg-slate-400 rounded-full"></div>
                      <div className="flex items-center gap-1">
                        <Shield className="w-3.5 h-3.5 text-slate-600" />
                        <span>{t('pdfToPpt.badgeSecure')}</span>
                      </div>
                      <div className="w-1 h-1 bg-slate-400 rounded-full"></div>
                      <div className="flex items-center gap-1">
                        <Zap className="w-3.5 h-3.5 text-[#14130F]" />
                        <span>{t('pdfToPpt.badgeInstant')}</span>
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
                {t('pdfToPpt.uploadSupport')}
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
              {t('pdfToPpt.stepsTitle')}
            </h2>
            <p className=" text-lg text-slate-600 max-w-2xl mx-auto">
              {t('pdfToPpt.stepsSubtitle')}
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-8">
            {[
              {
                step: "01",
                icon: Upload,
                title: t('pdfToPpt.step1Title'),
                description: t('pdfToPpt.step1Desc'),
                color: "from-[#14130F] to-[#14130F]",
              },
              {
                step: "02",
                icon: Layers,
                title: t('pdfToPpt.step2Title'),
                description: t('pdfToPpt.step2Desc'),
                color: "from-[#14130F] to-[#14130F]",
              },
              {
                step: "03",
                icon: Edit3,
                title: t('pdfToPpt.step3Title'),
                description: t('pdfToPpt.step3Desc'),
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
              {t('pdfToPpt.featuresTitle')}
            </h2>
            <p className=" text-lg text-slate-600 max-w-2xl mx-auto">
              {t('pdfToPpt.featuresSubtitle')}
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
            {[
              {
                icon: Edit3,
                title: t('pdfToPpt.feature1Title'),
                description: t('pdfToPpt.feature1Desc'),
                color: "bg-[#14130F]",
              },
              {
                icon: Layers,
                title: t('pdfToPpt.feature2Title'),
                description: t('pdfToPpt.feature2Desc'),
                color: "bg-[#14130F]",
              },
              {
                icon: Image,
                title: t('pdfToPpt.feature3Title'),
                description: t('pdfToPpt.feature3Desc'),
                color: "bg-[#14130F]",
              },
              {
                icon: Zap,
                title: t('pdfToPpt.feature4Title'),
                description: t('pdfToPpt.feature4Desc'),
                color: "bg-amber-500",
              },
              {
                icon: Shield,
                title: t('pdfToPpt.feature5Title'),
                description: t('pdfToPpt.feature5Desc'),
                color: "bg-[#14130F]",
              },
              {
                icon: Monitor,
                title: t('pdfToPpt.feature6Title'),
                description: t('pdfToPpt.feature6Desc'),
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

      {/* Conversion Flow */}
      <section className="py-16 sm:py-20 bg-white">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-12 items-center">
            <div>
              <h2 className=" text-3xl sm:text-4xl font-bold text-[#14130F] mb-6">
                {t('pdfToPpt.whyConvertTitle')}
              </h2>
              <p className=" text-lg text-slate-600 mb-8">
                {t('pdfToPpt.whyConvertSubtitle')}
              </p>

              <div className="space-y-4">
                {[
                  t('pdfToPpt.whyReason1'),
                  t('pdfToPpt.whyReason2'),
                  t('pdfToPpt.whyReason3'),
                  t('pdfToPpt.whyReason4'),
                  t('pdfToPpt.whyReason5'),
                  t('pdfToPpt.whyReason6'),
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
                <h3 className=" text-xl font-bold text-[#14130F] mb-2">{t('pdfToPpt.conversionFlowTitle')}</h3>
                <p className=" text-slate-600 text-sm">{t('pdfToPpt.conversionFlowSubtitle')}</p>
              </div>

              <div className="flex items-center justify-center gap-4">
                <div className="bg-white p-6 rounded-2xl shadow-sm text-center flex-1">
                  <div className="w-16 h-16 bg-[#14130F] rounded-2xl flex items-center justify-center mx-auto mb-4 shadow-lg">
                    <FileText className="w-8 h-8 text-white" />
                  </div>
                  <span className=" font-bold text-[#14130F]">PDF</span>
                  <p className=" text-xs text-slate-500 mt-1">{t('pdfToPpt.inputLabel')}</p>
                </div>

                <ArrowRight className="w-8 h-8 text-[#14130F] flex-shrink-0" />

                <div className="bg-white p-6 rounded-2xl shadow-sm text-center flex-1">
                  <div className="w-16 h-16 bg-[#14130F] rounded-2xl flex items-center justify-center mx-auto mb-4 shadow-lg">
                    <Presentation className="w-8 h-8 text-white" />
                  </div>
                  <span className=" font-bold text-[#14130F]">PPTX</span>
                  <p className=" text-xs text-slate-500 mt-1">{t('pdfToPpt.outputLabel')}</p>
                </div>
              </div>

              <div className="mt-6 text-center">
                <p className=" text-sm text-slate-600">
                  {t('pdfToPpt.conversionFlowCompat')}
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
            <h2 className=" text-3xl sm:text-4xl font-bold text-[#14130F] mb-4">{t('pdfToPpt.diveTitle')}</h2>
            <p className=" text-lg text-slate-600">{t('pdfToPpt.diveSubtitle')}</p>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {[
              [t('pdfToPpt.dive1Title'), t('pdfToPpt.dive1Desc')],
              [t('pdfToPpt.dive2Title'), t('pdfToPpt.dive2Desc')],
              [t('pdfToPpt.dive3Title'), t('pdfToPpt.dive3Desc')],
              [t('pdfToPpt.dive4Title'), t('pdfToPpt.dive4Desc')],
              [t('pdfToPpt.dive5Title'), t('pdfToPpt.dive5Desc')],
              [t('pdfToPpt.dive6Title'), t('pdfToPpt.dive6Desc')],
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
              {t('pdfToPpt.faqTitle')}
            </h2>
            <p className=" text-lg text-slate-600">{t('pdfToPpt.faqSubtitle')}</p>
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
            {t('pdfToPpt.ctaTitle')}
          </h2>
          <p className=" text-lg text-white/75 mb-8 max-w-2xl mx-auto">
            {t('pdfToPpt.ctaSubtitle')}
          </p>

          <button
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-3 bg-white text-[#14130F] px-8 py-4 rounded-xl font-semibold text-lg shadow-xl hover:shadow-2xl transition-all duration-300 hover:-translate-y-1"
          >
            <Upload className="w-6 h-6" />
            <span>{t('pdfToPpt.ctaButton')}</span>
          </button>

          <p className=" text-sm text-white/75 mt-6">
            {t('pdfToPpt.ctaNote')}
          </p>
        </div>
      </section>

      {/* Related Tools */}
      <section className="py-16 sm:py-20 bg-white">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="text-center mb-12">
            <h2 className=" text-3xl font-bold text-[#14130F] mb-4">{t('pdfToPpt.relatedToolsTitle')}</h2>
            <p className=" text-slate-600">{t('pdfToPpt.relatedToolsSubtitle')}</p>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-4">
            {[
              { name: t('pdfToPpt.relatedTool1'), href: "/ppt-to-pdf", icon: Presentation, color: "bg-[#14130F]" },
              { name: t('pdfToPpt.relatedTool2'), href: "/pdf-to-word", icon: FileText, color: "bg-[#14130F]" },
              { name: t('pdfToPpt.relatedTool3'), href: "/pdf-to-excel", icon: FileCheck, color: "bg-[#14130F]" },
              { name: t('pdfToPpt.relatedTool4'), href: "/merge-pdf", icon: Layers, color: "bg-[#14130F]" },
              { name: t('pdfToPpt.relatedTool5'), href: "/compress-pdf", icon: Zap, color: "bg-amber-500" },
              { name: t('pdfToPpt.relatedTool6'), href: "/pdf-to-jpg", icon: Image, color: "bg-[#14130F]" },
            ].map((tool) => (
              // router.href() translates the EN path to the correct localized URL
              // e.g. /ppt-to-pdf → /de/ppt-in-pdf for German users
              <a
                key={tool.name}
                href={router.href(tool.href)}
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
      <RelatedTools look="home" current="pdf-to-ppt" />
      {PremiumGateModal}
      {BatchGateModal}
          </div>
    </Layout>
  )
}

export async function getStaticProps({ locale }) {
  return {
    props: { messages: getPageMessages(locale, ["pdfToPpt"]) },
    revalidate: 86400,
  }
}
