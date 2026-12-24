import { useKoreanCopy } from '../../lib/i18n'
import { useFileBatch } from '../../components/FileBatch'
import ToolProgress from '../../components/ToolProgress'
import { postWithProgress } from '../../lib/postWithProgress'
import { useState, useCallback } from "react"
import { useLocalizedRouter } from "../../lib/useLocalizedRouter"
import { getApiUrl } from "../../lib/getApiUrl"
import Layout from "../../components/Layout"
import RelatedTools from '../../components/RelatedTools'
import HeaderAd from "../../components/HeaderAd"
import SEOHead from "../../components/SEOHead"
import { localePath } from "../../lib/route-translations"
import { useTranslations } from "../../lib/i18n"
import { getPageMessages } from '../../lib/i18nLoader'
import { useFileSizeGuard } from "../../hooks/useFileSizeGuard"
import { useBatchGuard } from "../../hooks/useBatchGuard"
import useDailyLimit from '../../hooks/useDailyLimit'
import {
  Upload,
  FileText,
  AlertCircle,
  CheckCircle2,
  Zap,
  Shield,
  ChevronDown,
  ImageIcon,
  Sparkles,
  Monitor,
} from "lucide-react"

export default function PDFtoPNG() {
  const ui = useKoreanCopy()
const router = useLocalizedRouter()
  const { t, locale } = useTranslations()
  const { checkFiles, PremiumGateModal } = useFileSizeGuard('pdf-to-png')
  const { handleDailyLimitError, DailyLimitGate } = useDailyLimit()
  const { checkBatch, BatchGateModal } = useBatchGuard('pdf-to-png')
  const { selectBatch, batchDialog } = useFileBatch('pdf-to-png', checkFiles, checkBatch)
  const [dragActive, setDragActive] = useState(false)
  const [error, setError] = useState("")
  const [openFaq, setOpenFaq] = useState(null)
  const [isProcessing, setIsProcessing] = useState(false)
  const [progress, setProgress] = useState(0)

  const handleDrag = useCallback((e) => {
    e.preventDefault()
    e.stopPropagation()
    if (e.type === "dragenter" || e.type === "dragover") {
      setDragActive(true)
    } else if (e.type === "dragleave") {
      setDragActive(false)
    }
  }, [])

  const validateFile = (file) => {
    const validTypes = ["application/pdf"]

    if (!validTypes.includes(file.type) && !file.name.toLowerCase().endsWith('.pdf')) {
      return { valid: false, error: t('pdfToPng.errorInvalidType') }
    }

    // Size is enforced by useFileSizeGuard (plan-aware); a fixed free-plan cap here blocked paid users.

    return { valid: true }
  }

  const processFile = async (newFile, rewarded = false) => {
    if (!checkFiles([newFile])) return
    if (!checkBatch([newFile])) return
    const validation = validateFile(newFile)

    if (!validation.valid) {
      setError(validation.error)
      return
    }

    setProgress(0)
    setIsProcessing(true)
    setError("")

    try {
      const formData = new FormData()
      formData.append("pdf", newFile)

      const API_URL = getApiUrl()
      const response = await postWithProgress(`${API_URL}/api/pdf-to-png`, {
        method: "POST",
        body: formData,
      }, setProgress)

      const result = await response.json()

      if (handleDailyLimitError(response.status, result, () => processFile(newFile, true))) { setIsProcessing(false); return }  // daily-limit upgrade modal

      if (response.ok) {
        setProgress(100)
        sessionStorage.setItem(
          "pdfToPngResult",
          JSON.stringify({
            ...result,
            originalName: newFile.name,
            originalSize: newFile.size,
          }),
        )

        setTimeout(() => {
          if (rewarded) window.location.assign(router.href("/pdf-to-png/preview") + "/")
          else router.push("/pdf-to-png/preview")
        }, 600)
      } else {
        setError(result.error === 'PASSWORD_PROTECTED' ? t('toolErrors.passwordProtected', { name: newFile.name }) : result.error === 'CORRUPT_PDF' ? t('toolErrors.corrupt', { name: newFile.name }) : result.error === 'FILE_TOO_LARGE' ? t('toolErrors.fileTooLarge', { name: newFile.name }) : t('pdfToPng.errorConversionFailed'))
        setIsProcessing(false)
      }
    } catch (err) {
      console.error("Error converting file:", err)
      setError(t('pdfToPng.errorGeneric'))
      setIsProcessing(false)
    }
  }

  const handleDrop = (e) => {
    e.preventDefault()
    e.stopPropagation()
    setDragActive(false)
    setError("")

    const files = e.dataTransfer.files
    if (!files || files.length === 0) return
    // Check batch limit on ALL dropped files before processing
    if (selectBatch(files) || !checkBatch(files)) return
    processFile(files[0])
  }

  const handleFileChange = (e) => {
    setError("")
    const files = Array.from(e.target.files || [])
    e.target.value = ""
    if (!files || files.length === 0) return
    // Check batch limit on ALL selected files before processing
    if (selectBatch(files) || !checkBatch(files)) return
    processFile(files[0])
    e.target.value = ""
  }

  const handleButtonClick = () => {
    document.getElementById("file-upload").click()
  }

  const toggleFaq = (index) => {
    setOpenFaq(openFaq === index ? null : index)
  }

  const faqs = [
    { question: t('pdfToPng.faq1Question'), answer: t('pdfToPng.faq1Answer') },
    { question: t('pdfToPng.faq2Question'), answer: t('pdfToPng.faq2Answer') },
    { question: t('pdfToPng.faq3Question'), answer: t('pdfToPng.faq3Answer') },
    { question: t('pdfToPng.faq4Question'), answer: t('pdfToPng.faq4Answer') },
    { question: t('pdfToPng.faq5Question'), answer: t('pdfToPng.faq5Answer') },
  ]

  // Custom structured data for pdf-to-png page
  const structuredData = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "WebApplication",
        "name": "PDF to PNG Converter - SmallPDF.us",
        "url": "https://smallpdf.us/pdf-to-png",
        "description": "Convert PDF pages to high-quality PNG images online for free with transparency support",
        "applicationCategory": "BusinessApplication",
        "operatingSystem": "Any",
        "offers": {
          "@type": "Offer",
          "price": "0",
          "priceCurrency": "USD",
        },
        // No aggregateRating — fabricated ratings risk a Google manual action penalty
        "featureList": [
          "Convert up to 200 PDF pages",
          "150 DPI high quality output",
          "Transparency support",
          "Batch ZIP download",
          "Individual page selection",
          "Free plan available"
        ]
      },
      {
        "@type": "FAQPage",
        "mainEntity": faqs.map(faq => ({
          "@type": "Question",
          "name": faq.question,
          "acceptedAnswer": {
            "@type": "Answer",
            "text": faq.answer
          }
        }))
      },
      {
        "@type": "HowTo",
        "name": "How to Convert PDF to PNG",
        "description": "Step-by-step guide to extracting PNG images from PDF documents",
        "step": [
          {
            "@type": "HowToStep",
            "name": "Upload PDF File",
            "text": "Select a PDF document from your device. Files up to 5MB are supported on the free plan (100MB on Starter).",
            "position": 1
          },
          {
            "@type": "HowToStep",
            "name": "Preview Pages",
            "text": "View all converted PNG images with transparency support. Each page becomes a separate high-quality PNG file.",
            "position": 2
          },
          {
            "@type": "HowToStep",
            "name": "Download Images",
            "text": "Download individual PNG files or get all pages in one ZIP archive. Your images are ready to use anywhere.",
            "position": 3
          }
        ]
      }
    ]
  }

  return (
    <>
      <SEOHead
        title={t('pdfToPng.pageTitle')}
        description={t('pdfToPng.pageDescription')}
        keywords="pdf to png, convert pdf to png, pdf to image png, pdf page to png, free pdf converter, pdf to png online, high quality pdf to png"
        ogImage="/og-pdf-to-png.jpg"
        structuredData={structuredData}
      />

      <Layout
        title={ui("PDF to PNG - Convert PDF to Images Online")}
        description={ui("Convert PDF pages to high-quality PNG images instantly.")}
      >
      <div data-homelook-wrap className="min-h-full bg-[#F7F5F0] text-[#14130F]" style={{ fontFamily: "'Sora','Instrument Sans',system-ui,sans-serif" }}>
        {/* Header Ad */}
        <div className="px-4 pt-5">
          <div className="max-w-4xl mx-auto">
            <HeaderAd />
          </div>
        </div>

        <style jsx global>{`
                    .font-display {
            font-family: 'Plus Jakarta Sans', sans-serif;
          }
          .font-body {
            font-family: 'DM Sans', sans-serif;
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
              {t('pdfToPng.heroTitle')} <span className="text-[#2B5BFF]">{t('pdfToPng.heroOnlineFree')}</span>
            </h1>

            <p className=" text-base text-slate-600 max-w-2xl mx-auto mb-2">
              {t('pdfToPng.heroSubtitle')}
            </p>
          </div>
        </div>

        {/* Upload Section */}
        <div className="bg-gradient-to-br from-[#F7F5F0] via-[#F7F5F0] to-[#F7F5F0] py-8 px-4">
          <div className="absolute top-0 left-0 w-64 h-64 bg-[#ECE8DD] rounded-full mix-blend-multiply filter blur-3xl opacity-30 animate-blob"></div>
          <div className="absolute top-0 right-0 w-64 h-64 bg-[#ECE8DD] rounded-full mix-blend-multiply filter blur-3xl opacity-30 animate-blob animation-delay-2000"></div>

          <div className="max-w-2xl mx-auto">
            <div className="bg-white rounded-2xl shadow-xl border border-[#14130F]/15 p-6">
              {isProcessing ? (
                <div className="py-10 text-center">
                  <div className="relative w-16 h-16 mx-auto mb-5">
                    <div className="absolute inset-0 border-4 border-[#14130F]/15 rounded-full"></div>
                    <div className="absolute inset-0 border-4 border-t-blue-600 border-r-blue-600 rounded-full animate-spin"></div>
                    <ImageIcon className="absolute inset-0 m-auto w-6 h-6 text-[#14130F]" />
                  </div>
                  <h3 className=" text-xl font-bold text-[#14130F] mb-2">{t('pdfToPng.loadingTitle')}</h3>
                  <ToolProgress progress={progress} />
                </div>
              ) : (
                <>
                  <div
                    onDragEnter={handleDrag}
                    onDragLeave={handleDrag}
                    onDragOver={handleDrag}
                    onDrop={handleDrop}
                    className={`relative rounded-xl transition-all duration-300 ${
 dragActive
 ? "border-4 border-[#14130F] bg-[#F7F5F0] scale-102 shadow-lg"
 : "border-3 border-dashed border-[#14130F]/15 hover:border-[#14130F] hover:bg-[#F7F5F0] hover:shadow-md"
 }`}
                    style={{ borderWidth: dragActive ? "4px" : "3px" }}
                  >
                    <input
                      type="file"
                      id="file-upload"
                      className="hidden"
                      accept=".pdf,application/pdf"
                      multiple
                      onChange={handleFileChange}
                    />

                    <div className="p-6 sm:p-10 text-center">
                      <div className="mb-3">
                        <div className="inline-flex items-center justify-center w-12 h-12 sm:w-16 sm:h-16 bg-[#14130F] rounded-2xl mb-2 sm:mb-3 shadow-xl transform hover:scale-110 transition-transform duration-300">
                          <ImageIcon className="w-8 h-8 text-white animate-bounce-slow" />
                        </div>
                      </div>

                      <h3 className=" text-xl font-bold text-[#14130F] mb-2">
                        {dragActive ? t('pdfToPng.dragActive') : t('pdfToPng.selectPdf')}
                      </h3>
                      <p className=" text-sm text-slate-500 mb-3 sm:mb-4">
                        {t('pdfToPng.dragSubtitle')}
                      </p>

                      <button
                        type="button"
                        onClick={handleButtonClick}
                        className="inline-flex items-center gap-2 bg-[#14130F] text-white px-6 sm:px-8 py-3 sm:py-4 rounded-full font-bold text-base hover:bg-[#2B5BFF] transition-all duration-300 hover: transform hover:scale-105"
                      >
                        <Upload className="w-5 h-5" />
                        <span>{t('pdfToPng.chooseButton')}</span>
                      </button>

                      <div className="mt-4 flex items-center justify-center gap-4 text-xs text-slate-500">
                        <div className="flex items-center gap-1">
                          <CheckCircle2 className="w-3.5 h-3.5 text-[#0F8F4F]" />
                          <span>{t('pdfToPng.badgePdfOnly')}</span>
                        </div>
                        <div className="w-1 h-1 bg-slate-400 rounded-full"></div>
                        <div className="flex items-center gap-1">
                          <Shield className="w-3.5 h-3.5 text-[#14130F]" />
                          <span>{t('pdfToPng.badgeSecure')}</span>
                        </div>
                        <div className="w-1 h-1 bg-slate-400 rounded-full"></div>
                        <div className="flex items-center gap-1">
                          <Zap className="w-3.5 h-3.5 text-amber-600" />
                          <span>{t('pdfToPng.badgeFast')}</span>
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

            </div>
          </div>
        </div>

        {/* Features Section */}
        <div className="bg-white py-12 px-4">
          <div className="max-w-6xl mx-auto">
            <div className="text-center mb-10">
              <h2 className=" text-3xl font-bold text-[#14130F] mb-3">
                {t('pdfToPng.featuresTitle')}
              </h2>
              <p className=" text-slate-600 max-w-3xl mx-auto">
                {t('pdfToPng.featuresSubtitle')}
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
              {[
                {
                  icon: Sparkles,
                  title: t('pdfToPng.feature1Title'),
                  description: t('pdfToPng.feature1Desc'),
                  color: "from-[#14130F] to-[#14130F]",
                },
                {
                  icon: ImageIcon,
                  title: t('pdfToPng.feature2Title'),
                  description: t('pdfToPng.feature2Desc'),
                  color: "from-[#14130F] to-[#14130F]",
                },
                {
                  icon: Shield,
                  title: t('pdfToPng.feature3Title'),
                  description: t('pdfToPng.feature3Desc'),
                  color: "from-[#14130F] to-[#14130F]",
                },
                {
                  icon: Monitor,
                  title: t('pdfToPng.feature4Title'),
                  description: t('pdfToPng.feature4Desc'),
                  color: "from-[#14130F] to-[#14130F]",
                },
              ].map((feature, index) => (
                <div
                  key={index}
                  className="bg-gradient-to-br from-white to-[#F7F5F0] border border-[#14130F]/15 rounded-2xl p-6 hover:shadow-lg transition-all duration-300"
                >
                  <div
                    className={`w-12 h-12 bg-gradient-to-br ${feature.color} rounded-xl flex items-center justify-center mb-4 shadow-lg`}
                  >
                    <feature.icon className="w-6 h-6 text-white" />
                  </div>
                  <h3 className=" text-lg font-bold text-[#14130F] mb-2">{ui(feature.title)}</h3>
                  <p className=" text-sm text-slate-600 leading-relaxed">{ui(feature.description)}</p>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* How It Works */}
        <div className="bg-gradient-to-br from-[#F7F5F0] to-[#F7F5F0] py-12 px-4">
          <div className="max-w-4xl mx-auto">
            <div className="text-center mb-10">
              <h2 className=" text-3xl font-bold text-[#14130F] mb-3">{t('pdfToPng.stepsTitle')}</h2>
              <p className=" text-slate-600">{t('pdfToPng.stepsSubtitle')}</p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-8">
              {[
                {
                  step: "1",
                  title: t('pdfToPng.step1Title'),
                  description: t('pdfToPng.step1Desc'),
                  color: "bg-[#14130F]",
                },
                {
                  step: "2",
                  title: t('pdfToPng.step2Title'),
                  description: t('pdfToPng.step2Desc'),
                  color: "bg-[#14130F]",
                },
                {
                  step: "3",
                  title: t('pdfToPng.step3Title'),
                  description: t('pdfToPng.step3Desc'),
                  color: "bg-[#14130F]",
                },
              ].map((item, index) => (
                <div key={index} className="text-center">
                  <div
                    className={`w-14 h-14 ${item.color} text-white rounded-full flex items-center justify-center text-2xl font-bold mx-auto mb-4 shadow-lg`}
                  >
                    {item.step}
                  </div>
                  <h3 className=" text-lg font-bold text-[#14130F] mb-2">{ui(item.title)}</h3>
                  <p className=" text-sm text-slate-600">{ui(item.description)}</p>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* SEO Content Section */}
        <div className="bg-white py-12 px-4">
          <div className="max-w-4xl mx-auto">
            <h2 className=" text-2xl font-bold text-[#14130F] mb-6">
              {t('pdfToPng.seoTitle')}
            </h2>
            <div className="prose prose-slate max-w-none space-y-4 text-slate-700">
              <p>{t('pdfToPng.seoPara1')}</p>
              <p>{t('pdfToPng.seoPara2')}</p>
              <p>{t('pdfToPng.seoPara3')}</p>
              <h3 className=" text-xl font-bold text-[#14130F] mt-6 mb-3">{t('pdfToPng.seoSubtitle')}</h3>
              <p>{t('pdfToPng.seoPara4')}</p>
            </div>
          </div>
        </div>

        {/* Deep-dive — unique, tool-specific content (not shared boilerplate) */}
        <div className="bg-white py-12 px-4 border-t border-slate-100">
          <div className="max-w-6xl mx-auto">
            <div className="text-center mb-10">
              <h2 className=" text-3xl font-bold text-[#14130F] mb-3">{t('pdfToPng.diveTitle')}</h2>
              <p className=" text-slate-600">{t('pdfToPng.diveSubtitle')}</p>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
              {[
                [t('pdfToPng.dive1Title'), t('pdfToPng.dive1Desc')],
                [t('pdfToPng.dive2Title'), t('pdfToPng.dive2Desc')],
                [t('pdfToPng.dive3Title'), t('pdfToPng.dive3Desc')],
                [t('pdfToPng.dive4Title'), t('pdfToPng.dive4Desc')],
                [t('pdfToPng.dive5Title'), t('pdfToPng.dive5Desc')],
                [t('pdfToPng.dive6Title'), t('pdfToPng.dive6Desc')],
              ].map(([title, desc], i) => (
                <div key={i} className="bg-[#F7F5F0] rounded-2xl p-6 border border-slate-200">
                  <h3 className=" text-lg font-bold text-[#14130F] mb-2">{ui(title)}</h3>
                  <p className=" text-sm text-slate-600 leading-relaxed">{ui(desc)}</p>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* FAQ Section */}
        <div className="bg-gradient-to-br from-[#F7F5F0] to-[#F7F5F0] py-12 px-4">
          <div className="max-w-3xl mx-auto">
            <div className="text-center mb-10">
              <h2 className=" text-3xl font-bold text-[#14130F] mb-3">{t('pdfToPng.faqTitle')}</h2>
              <p className=" text-slate-600">{t('pdfToPng.faqSubtitle')}</p>
            </div>

            <div className="space-y-3">
              {faqs.map((faq, index) => (
                <div
                  key={index}
                  className="bg-white border border-[#14130F]/15 rounded-xl overflow-hidden shadow-sm hover:shadow-md transition-shadow"
                >
                  <button
                    onClick={() => toggleFaq(index)}
                    className="w-full px-6 py-4 flex items-center justify-between text-left hover:bg-[#F7F5F0] transition-colors"
                  >
                    <span className=" font-semibold text-[#14130F] pr-4">{ui(faq.question)}</span>
                    <ChevronDown
                      className={`w-5 h-5 text-[#14130F] flex-shrink-0 transition-transform duration-300 ${
 openFaq === index ? "rotate-180" : ""
 }`}
                    />
                  </button>
                  {openFaq === index && (
                    <div className="px-6 pb-4">
                      <p className=" text-slate-600 leading-relaxed">{ui(faq.answer)}</p>
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Related Tools */}
        <div className="bg-white py-12 px-4 border-t border-slate-200">
          <div className="max-w-4xl mx-auto text-center">
            <h2 className=" text-2xl font-bold text-[#14130F] mb-6">{t('pdfToPng.relatedTitle')}</h2>
            <div className="flex flex-wrap justify-center gap-3">
              {[
                { name: t('pdfToPng.relatedPngToPdf'), href: "/png-to-pdf" },
                { name: t('pdfToPng.relatedJpgToPdf'), href: "/jpg-to-pdf" },
                { name: t('pdfToPng.relatedMergePdf'), href: "/merge-pdf" },
                { name: t('pdfToPng.relatedCompressPdf'), href: "/compress-pdf" },
                { name: t('pdfToPng.relatedSplitPdf'), href: "/split-pdf" },
              ].map((tool) => (
                <a
                  key={tool.name}
                  href={localePath(tool.href, locale) + "/"}
                  className="px-5 py-2.5 bg-[#F7F5F0] text-[#14130F] rounded-full hover:bg-[#F7F5F0] hover:text-[#14130F] transition-colors font-medium text-sm"
                >
                  {ui(tool.name)}
                </a>
              ))}
            </div>
          </div>
        </div>

        {/* Rating badge removed: it advertised "4.7 out of 5 by over 19,000
            users" with no review system behind it. Same reason the fake
            aggregateRating was stripped from the schema in SEOHead. */}
        <RelatedTools look="home" current="pdf-to-png" />
      {DailyLimitGate}
            </div>
    </Layout>
      {PremiumGateModal}
      {batchDialog}
      {BatchGateModal}
    </>
  )
}

export async function getStaticProps({ locale }) {
  return {
    props: { messages: getPageMessages(locale, ["pdfToPng"]) },
    revalidate: 86400,
  }
}
