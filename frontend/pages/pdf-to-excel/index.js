import { useKoreanCopy } from '../../lib/i18n'
import { openToolPreview } from '../../lib/previewSelection'
import { useState, useRef, useCallback } from "react"
import { useLocalizedRouter } from "../../lib/useLocalizedRouter"
import Layout from "../../components/Layout"
import { useNamespaceMessages } from "../../lib/i18n"
import { getPageMessages } from "../../lib/i18nLoader"
import RelatedTools from '../../components/RelatedTools'
import HeaderAd from "../../components/HeaderAd"
import SEOHead from "../../components/SEOHead"
import { useFileSizeGuard } from "../../hooks/useFileSizeGuard"
import { useBatchGuard } from "../../hooks/useBatchGuard"
import {
  FileSpreadsheet,
  Upload,
  CheckCircle,
  Shield,
  Zap,
  Clock,
  Star,
  ArrowRight,
  FileText,
  Table,
  ChevronDown,
  ChevronUp,
  Grid3X3,
  BarChart3,
  FileCheck,
  Lock,
  Sparkles,
  AlertCircle,
  Trash2,
} from "lucide-react"
import PlanLimitsNote from "../../components/PlanLimitsNote"

// In-memory hand-off of the selected File objects to the preview page.
export const pdfToExcelStore = { files: [] }

export default function PdfToExcel() {
  const ui = useKoreanCopy()
  const router = useLocalizedRouter()
  const { locale } = router
  const t = useNamespaceMessages("pdfToExcel")

  const fileInputRef = useRef(null)
  const [isDragging, setIsDragging] = useState(false)
  const [files, setFiles] = useState([])
  const [error, setError] = useState("")
  const [openFaq, setOpenFaq] = useState(null)

  const { checkFiles, PremiumGateModal } = useFileSizeGuard('pdf-to-excel')
  const { checkBatch, BatchGateModal } = useBatchGuard('pdf-to-excel')

  const MAX_FILES = 10
  const processFiles = useCallback(
    (newFiles) => {
      const ACCEPTED_TYPES = ["application/pdf"]
      const ACCEPTED_EXTENSIONS = [".pdf"]

      const validateFile = (file) => {
        const ext = "." + file.name.split(".").pop().toLowerCase()
        if (!ACCEPTED_EXTENSIONS.includes(ext) && !ACCEPTED_TYPES.includes(file.type)) {
          return { valid: false, error: `${file.name}: ${t.errorInvalidType}` }
        }
        // Size is checked by checkFiles() against the user's actual plan (the
        // fixed 5 MB check here blocked Starter/Pro users too).
        return { valid: true }
      }

      setError("")
      const fileArray = Array.from(newFiles)

      if (!checkFiles(fileArray)) return
      if (!checkBatch(fileArray)) return
      if (files.length + fileArray.length > MAX_FILES) {
        setError(t.errorMaxFiles.replace("{maxFiles}", MAX_FILES))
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
        pdfToExcelStore.files = filesWithIds
        openToolPreview(router, 'pdf-to-excel', pdfToExcelStore)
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

  const handleConvert = () => {
    if (files.length === 0) return
    // Keep the File objects in memory. Base64 copies in sessionStorage hit the
    // ~5 MB quota for any PDF over ~3.7 MB, setItem threw, and the button
    // silently did nothing.
    pdfToExcelStore.files = files.map((f) => ({ id: f.id, name: f.name, size: f.size, type: f.type, file: f.file }))
    openToolPreview(router, 'pdf-to-excel', pdfToExcelStore)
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
    { q: t.faq1Question, a: t.faq1Answer },
    { q: t.faq2Question, a: t.faq2Answer },
    { q: t.faq3Question, a: t.faq3Answer },
    { q: t.faq4Question, a: t.faq4Answer },
    { q: t.faq5Question, a: t.faq5Answer },
    { q: t.faq6Question, a: t.faq6Answer },
  ]

  // ── Structured Data (tool-specific; SEOHead adds the site-level graph) ──────
  const baseUrl = process.env.NEXT_PUBLIC_SITE_URL || 'https://smallpdf.us'
  const toolStructuredData = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "WebApplication",
        name: t.heroTitle + " " + t.heroTitleHighlight,
        description: t.pageDescription,
        // Dynamic URL — correct for every locale
        url: locale === 'en'
          ? `${baseUrl}/pdf-to-excel/`
          : `${baseUrl}/${locale}/pdf-ke-excel/`,
        applicationCategory: "UtilityApplication",
        operatingSystem: "Any",
        offers: {
          "@type": "Offer",
          price: "0",
          priceCurrency: "USD",
        },
        // No aggregateRating — only add back when you have real verified reviews
        featureList: [
          t.feature1Title,
          t.feature2Title,
          t.feature3Title,
          t.feature4Title,
          t.feature5Title,
          t.feature6Title,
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
        // HowTo is now fully localized via the t object
        "@type": "HowTo",
        name: t.howItWorksTitle,
        description: t.howItWorksSubtitle,
        step: [
          {
            "@type": "HowToStep",
            position: 1,
            name: t.step1Title,
            text: t.step1Desc,
          },
          {
            "@type": "HowToStep",
            position: 2,
            name: t.step2Title,
            text: t.step2Desc,
          },
          {
            "@type": "HowToStep",
            position: 3,
            name: t.step3Title,
            text: t.step3Desc,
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
        SEOHead handles: self-referencing canonical, all 8 hreflang tags,
        localized OG/Twitter meta, robots, site-level structured data.
        We pass the tool-specific structured data via the structuredData prop,
        which SEOHead merges into its @graph.
      */}
      <SEOHead
        title={t.pageTitle}
        description={t.pageDescription}
        keywords="pdf to excel, pdf to xlsx, convert pdf to excel, pdf to spreadsheet, extract tables from pdf, pdf table extractor, free pdf converter, online pdf to excel, pdf data extraction, ocr pdf to excel"
        ogImage="/og-pdf-to-excel.jpg"
        structuredData={toolStructuredData}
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
            {t.heroTitle} <span className="text-[#2B5BFF]">{t.heroTitleHighlight}</span>
          </h1>
          <p className=" text-base text-slate-600 max-w-2xl mx-auto mb-2">
            {t.heroSubtitle.replace("SmallPDF.us", "")}
            <strong>SmallPDF.us</strong>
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
                        {t.filesSelected
                          .replace("{count}", files.length)
                          .replace("{plural}", files.length > 1 ? "s" : "")}
                      </p>
                      <p className="text-sm text-slate-500">
                        {formatFileSize(files.reduce((acc, f) => acc + f.size, 0))} {t.totalLabel}
                      </p>
                    </div>
                  </div>
                  <button
                    onClick={() => setFiles([])}
                    className="p-2.5 hover:bg-[#FFDCDC] rounded-lg transition-colors"
                    title={t.removeAllFiles}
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
                  <FileSpreadsheet className="w-5 h-5" />
                  <span>{t.convertButton}</span>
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
<PlanLimitsNote tool="pdf-to-excel" />

                  <div className="p-6 sm:p-10 text-center">
                    <div className="mb-3">
                      <div className="inline-flex items-center justify-center w-12 h-12 sm:w-16 sm:h-16 bg-[#14130F] rounded-2xl mb-2 sm:mb-3 shadow-xl transform hover:scale-110 transition-transform duration-300">
                        <FileSpreadsheet className="w-8 h-8 text-white animate-bounce-slow" />
                      </div>
                    </div>

                    <h3 className=" text-xl font-bold text-[#14130F] mb-2">
                      {isDragging ? t.uploadDragActive : t.uploadDragText}
                    </h3>
                    <p className=" text-sm text-slate-500 mb-3 sm:mb-4">{t.uploadSubtext}</p>

                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="inline-flex items-center gap-2 bg-[#14130F] text-white px-6 sm:px-8 py-3 sm:py-4 rounded-full font-bold text-base hover:bg-[#2B5BFF] transition-all duration-300 hover: transform hover:scale-105"
                    >
                      <Upload className="w-5 h-5" />
                      <span>{t.uploadButton}</span>
                    </button>

                    <div className="mt-4 flex items-center justify-center gap-4 text-xs text-slate-500">
                      <div className="flex items-center gap-1">
                        <CheckCircle className="w-3.5 h-3.5 text-[#14130F]" />
                        <span>{t.pdfFormatLabel}</span>
                      </div>
                      <div className="w-1 h-1 bg-slate-400 rounded-full"></div>
                      <div className="flex items-center gap-1">
                        <Shield className="w-3.5 h-3.5 text-slate-600" />
                        <span>{t.secureLabel}</span>
                      </div>
                      <div className="w-1 h-1 bg-slate-400 rounded-full"></div>
                      <div className="flex items-center gap-1">
                        <Zap className="w-3.5 h-3.5 text-[#14130F]" />
                        <span>{t.instantLabel}</span>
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
                {t.uploadLimit
                  .replace("{maxSize}", "5MB")
                  .replace("{maxFiles}", "1")}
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
              {t.howItWorksTitle}
            </h2>
            <p className=" text-lg text-slate-600 max-w-2xl mx-auto">
              {t.howItWorksSubtitle}
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-8">
            {[
              {
                step: "01",
                icon: Upload,
                title: t.step1Title,
                description: t.step1Desc,
                color: "from-[#14130F] to-[#14130F]",
              },
              {
                step: "02",
                icon: Grid3X3,
                title: t.step2Title,
                description: t.step2Desc,
                color: "from-[#14130F] to-[#14130F]",
              },
              {
                step: "03",
                icon: FileSpreadsheet,
                title: t.step3Title,
                description: t.step3Desc,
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
              {t.featuresTitle}
            </h2>
            <p className=" text-lg text-slate-600 max-w-2xl mx-auto">
              {t.featuresSubtitle}
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
            {[
              { icon: Grid3X3,    title: t.feature1Title, description: t.feature1Desc, color: "bg-[#14130F]" },
              { icon: BarChart3,  title: t.feature2Title, description: t.feature2Desc, color: "bg-[#14130F]" },
              { icon: FileCheck,  title: t.feature3Title, description: t.feature3Desc, color: "bg-[#14130F]" },
              { icon: Zap,        title: t.feature4Title, description: t.feature4Desc, color: "bg-amber-500" },
              { icon: Shield,     title: t.feature5Title, description: t.feature5Desc, color: "bg-[#14130F]" },
              { icon: Table,      title: t.feature6Title, description: t.feature6Desc, color: "bg-[#14130F]" },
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
                {t.convertAnyTitle}
              </h2>
              <p className=" text-lg text-slate-600 mb-8">{t.convertAnySubtitle}</p>

              <div className="space-y-4">
                {[
                  t.convertAnyList1,
                  t.convertAnyList2,
                  t.convertAnyList3,
                  t.convertAnyList4,
                  t.convertAnyList5,
                  t.convertAnyList6,
                ].map((item, i) => (
                  <div key={i} className="flex items-start gap-3">
                    <CheckCircle className="w-6 h-6 text-[#0F8F4F] flex-shrink-0 mt-0.5" />
                    <span className=" text-slate-700">{item}</span>
                  </div>
                ))}
              </div>
            </div>

            <div className="bg-gradient-to-br from-[#F7F5F0] to-[#F7F5F0] rounded-3xl p-8">
              <div className="text-center mb-6">
                <h3 className=" text-xl font-bold text-[#14130F] mb-2">{t.outputFormatsTitle}</h3>
                <p className=" text-slate-600 text-sm">{t.outputFormatsSubtitle}</p>
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div className="bg-white p-6 rounded-2xl shadow-sm text-center">
                  <div className="w-16 h-16 bg-[#14130F] rounded-2xl flex items-center justify-center mx-auto mb-4 shadow-lg">
                    <FileText className="w-8 h-8 text-white" />
                  </div>
                  <span className=" font-bold text-[#14130F]">PDF</span>
                  <p className=" text-xs text-slate-500 mt-1">{t.inputFormatLabel}</p>
                </div>

                <div className="bg-white p-6 rounded-2xl shadow-sm text-center">
                  <div className="w-16 h-16 bg-[#14130F] rounded-2xl flex items-center justify-center mx-auto mb-4 shadow-lg">
                    <FileSpreadsheet className="w-8 h-8 text-white" />
                  </div>
                  <span className=" font-bold text-[#14130F]">XLSX</span>
                  <p className=" text-xs text-slate-500 mt-1">{t.outputFormatLabel}</p>
                </div>
              </div>

              <div className="mt-6 text-center">
                <p className=" text-sm text-slate-600">{t.compatNote}</p>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Deep-dive Section — unique, tool-specific content (not shared boilerplate) */}
      <section className="py-16 sm:py-20 bg-white border-t border-slate-100">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="text-center mb-12">
            <h2 className=" text-3xl sm:text-4xl font-bold text-[#14130F] mb-3">
              {t.diveTitle}
            </h2>
            <p className=" text-lg text-slate-600">{t.diveSubtitle}</p>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {[
              [t.dive1Title, t.dive1Desc],
              [t.dive2Title, t.dive2Desc],
              [t.dive3Title, t.dive3Desc],
              [t.dive4Title, t.dive4Desc],
              [t.dive5Title, t.dive5Desc],
              [t.dive6Title, t.dive6Desc],
            ].map(([title, desc], i) => (
              <div key={i} className="bg-[#F7F5F0] rounded-2xl p-6 border border-slate-100">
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
              {t.faqTitle}
            </h2>
            <p className=" text-lg text-slate-600">{t.faqSubtitle}</p>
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
            {t.ctaTitle}
          </h2>
          <p className=" text-lg text-white/75 mb-8 max-w-2xl mx-auto">
            {t.ctaSubtitle}
          </p>

          <button
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-3 bg-white text-[#14130F] px-8 py-4 rounded-xl font-semibold text-lg shadow-xl hover:shadow-2xl transition-all duration-300 hover:-translate-y-1"
          >
            <Upload className="w-6 h-6" />
            <span>{t.ctaButton}</span>
          </button>

          <p className=" text-sm text-white/75 mt-6">{t.ctaNote}</p>
        </div>
      </section>

      {/* Related Tools */}
      <section className="py-16 sm:py-20 bg-white">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="text-center mb-12">
            <h2 className=" text-3xl font-bold text-[#14130F] mb-4">{t.relatedToolsTitle}</h2>
            <p className=" text-slate-600">{t.relatedToolsSubtitle}</p>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-4">
            {[
              { name: t.tool1, href: "/excel-to-pdf",   icon: FileSpreadsheet, color: "bg-[#14130F]" },
              { name: t.tool2, href: "/pdf-to-word",    icon: FileText,        color: "bg-[#14130F]" },
              { name: t.tool3, href: "/word-to-pdf",    icon: FileText,        color: "bg-[#14130F]" },
              { name: t.tool4, href: "/merge-pdf",      icon: FileCheck,       color: "bg-[#14130F]" },
              { name: t.tool5, href: "/compress-pdf",   icon: Zap,             color: "bg-amber-500" },
              { name: t.tool6, href: "/split-pdf",      icon: Grid3X3,         color: "bg-[#14130F]" },
            ].map((tool) => (
              // router.href() translates EN paths to the correct localized URL
              // e.g. /merge-pdf → /de/pdf-zusammenfuegen for German users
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
      <RelatedTools look="home" current="pdf-to-excel" />
      {PremiumGateModal}
      {BatchGateModal}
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
