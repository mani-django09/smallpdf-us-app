import { useState, useCallback } from "react"
import { useLocalizedRouter } from "../../lib/useLocalizedRouter"
import Layout from "../../components/Layout"
import RelatedTools from '../../components/RelatedTools'
import HeaderAd from "../../components/HeaderAd"
import ToolGuide from "../../components/ToolGuide"
import SEOHead from "../../components/SEOHead"
import { Upload, FileText, AlertCircle, CheckCircle2, Zap, Shield, ChevronDown, Minimize2 } from "lucide-react"
import { useTranslations } from "../../lib/i18n"
import { getPageMessages } from '../../lib/i18nLoader'
import { useFileSizeGuard } from "../../hooks/useFileSizeGuard"
import { useBatchGuard } from "../../hooks/useBatchGuard"
import PlanLimitsNote from "../../components/PlanLimitsNote"

// Store raw File objects in memory — no base64 conversion, no sessionStorage size limit
// File objects survive Next.js client-side navigation within the same tab
export const compressPdfStore = { files: [] }

export default function CompressPdf() {
  const router = useLocalizedRouter()
  const { t, locale } = useTranslations()
  const { checkFiles, handleApiError, PremiumGateModal } = useFileSizeGuard('compress-pdf')
  const { checkBatch, BatchGateModal } = useBatchGuard('compress-pdf')
  const [dragActive, setDragActive] = useState(false)
  const [error, setError] = useState("")
  const [openFaq, setOpenFaq] = useState(null)
  const [isProcessing, setIsProcessing] = useState(false)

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

    if (!validTypes.includes(file.type) && !file.name.toLowerCase().endsWith(".pdf")) {
      return { valid: false, error: t('compressPdf.errorInvalidType') }
    }

    // Size is enforced by useFileSizeGuard (plan-aware); a fixed free-plan cap here blocked paid users.

    return { valid: true }
  }

  const processFiles = async (newFiles) => {
    if (newFiles.length === 0) {
      setError(t('compressPdf.errorNoFiles'))
      return
    }

    if (!checkFiles(newFiles)) return
    if (!checkBatch(newFiles)) return

    const validFiles = []
    let hasError = false

    for (const file of newFiles) {
      const validation = validateFile(file)
      if (validation.valid) {
        validFiles.push({
          file,                   // raw File object - no base64 needed
          id: `${Date.now()}-${Math.random().toString(36).substr(2, 9)}`,
          name: file.name,
          size: file.size,
          type: file.type,
        })
      } else {
        setError(validation.error)
        hasError = true
        break
      }
    }

    if (!hasError && validFiles.length > 0) {
      setIsProcessing(true)
      setError("")

      // Store raw File objects in memory — zero size limit, no base64 conversion
      compressPdfStore.files = validFiles

      setTimeout(() => {
        router.push("/compress-pdf/preview")
      }, 600)
    }
  }

  const handleDrop = useCallback((e) => {
    e.preventDefault()
    e.stopPropagation()
    setDragActive(false)
    setError("")

    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      processFiles(Array.from(e.dataTransfer.files))
    }
  }, [])

  const handleFileChange = (e) => {
    setError("")
    if (e.target.files && e.target.files.length > 0) {
      processFiles(Array.from(e.target.files))
    }
    e.target.value = ""
  }

  const handleButtonClick = () => {
    document.getElementById("file-upload").click()
  }

  const toggleFaq = (index) => {
    setOpenFaq(openFaq === index ? null : index)
  }

  const faqs = [
    { question: t('compressPdf.faq1Question'), answer: t('compressPdf.faq1Answer') },
    { question: t('compressPdf.faq2Question'), answer: t('compressPdf.faq2Answer') },
    { question: t('compressPdf.faq3Question'), answer: t('compressPdf.faq3Answer') },
    { question: t('compressPdf.faq4Question'), answer: t('compressPdf.faq4Answer') },
    { question: t('compressPdf.faq5Question'), answer: t('compressPdf.faq5Answer') },
  ]

  // Custom structured data for compress-pdf page
  const structuredData = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "WebApplication",
        "name": "PDF Compressor - SmallPDF.us",
        "url": "https://smallpdf.us/compress-pdf",
        "description": "Compress PDF files online for free with intelligent compression up to 90% size reduction",
        "applicationCategory": "BusinessApplication",
        "operatingSystem": "Any",
        "offers": {
          "@type": "Offer",
          "price": "0",
          "priceCurrency": "USD",
        },
        "featureList": [
          "Compress 2 PDFs at once on the free plan (10 on Starter)",
          "Up to 90% size reduction",
          "Smart image optimization",
          "Batch processing",
          "Compress to an exact size: 20, 50, 100, 200, 500 KB or custom",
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
        "name": "How to Compress PDF Files",
        "description": "Step-by-step guide to reducing PDF file size online",
        "step": [
          {
            "@type": "HowToStep",
            "name": "Upload PDF Files",
            "text": "Select one or more PDF files from your device. On the free plan you can compress up to 2 files at once, each up to 20MB (100MB on Starter).",
            "position": 1
          },
          {
            "@type": "HowToStep",
            "name": "Pick a Target Size",
            "text": "Choose 20, 50, 100, 200 or 500 KB, or enter a custom size. The PDF is compressed to just under that size at the best image quality that fits.",
            "position": 2
          },
          {
            "@type": "HowToStep",
            "name": "Download Compressed Files",
            "text": "Wait a few seconds for compression to complete. Download your smaller PDF files instantly.",
            "position": 3
          }
        ]
      }
    ]
  }

  return (
    <>
      <SEOHead
        title={t("compressPdf.metaTitle")}
        description={t("compressPdf.metaDescription")}
        keywords="compress pdf, reduce pdf size, shrink pdf, pdf compressor online, compress pdf free, reduce pdf file size, optimize pdf"
        ogImage="/og-compress-pdf.jpg"
        structuredData={structuredData}
      />

      <Layout
        title="Compress PDF - Reduce PDF File Size"
        description="Compress PDF files online for free with up to 90% size reduction."
      >
        {/* Homepage look (cream / ink / lime). Pilot page for the site-wide restyle, 2026-12-15. */}
        <div className="bg-[#F7F5F0] text-[#14130F]" style={{ fontFamily: "'Sora','Instrument Sans',system-ui,sans-serif" }}>
        {/* Header Ad */}
        <div className="px-4 pt-3 sm:px-6">
          <div className="max-w-4xl mx-auto">
            <HeaderAd />
          </div>
        </div>

        <style jsx global>{`
          @keyframes loading-bar {
            0% { width: 0%; }
            50% { width: 70%; }
            100% { width: 100%; }
          }
          .animate-loading-bar {
            animation: loading-bar 2s ease-in-out infinite;
          }
          @keyframes bounce-slow {
            0%, 100% { transform: translateY(0); }
            50% { transform: translateY(-4px); }
          }
          .animate-bounce-slow {
            animation: bounce-slow 2s ease-in-out infinite;
          }
          @media (prefers-reduced-motion: reduce) {
            .animate-bounce-slow, .animate-loading-bar { animation: none; }
          }
        `}</style>

        {/* Hero Section */}
        <section className="px-4 pt-8 pb-6 text-center sm:px-6 md:pt-12">
          <div className="max-w-3xl mx-auto">
            <span className="mb-4 inline-flex items-center gap-1.5 rounded-full border border-[#14130F]/15 bg-white px-3 py-1.5 text-xs font-semibold">
              <span className="flex h-5 w-5 items-center justify-center rounded-full bg-[#14130F] text-white"><Minimize2 aria-hidden="true" className="h-3 w-3" /></span>
              {t('compressPdf.badgeSmallerFiles')}
            </span>
            <h1 className="mb-4 text-[2rem] font-extrabold leading-[1.08] tracking-[-0.03em] sm:text-5xl">
              {t('compressPdf.heroTitle')} <span className="text-[#2B5BFF]">{t('compressPdf.heroTitleHighlight')}</span>
            </h1>
            <p className="mx-auto max-w-2xl text-base leading-relaxed text-[#14130F]/70 sm:text-lg">
              {t('compressPdf.heroSubtitle')}
            </p>
          </div>
        </section>

        {/* Upload Section */}
        <section className="px-4 pb-14 sm:px-6">
          <div className="max-w-2xl mx-auto">
            <div className="rounded-[28px] border-2 border-[#14130F] bg-white p-4 sm:p-5 shadow-[0_28px_60px_-24px_rgba(20,19,15,0.5)]">
              {isProcessing ? (
                <div className="py-10 text-center">
                  <div className="relative w-16 h-16 mx-auto mb-5">
                    <div className="absolute inset-0 border-4 border-[#14130F]/10 rounded-full"></div>
                    <div className="absolute inset-0 border-4 border-t-[#14130F] border-r-[#14130F] rounded-full animate-spin"></div>
                    <Minimize2 className="absolute inset-0 m-auto w-6 h-6 text-[#0F8F4F]" />
                  </div>
                  <h3 className="text-xl font-bold mb-2">{t('compressPdf.gettingReady')}</h3>
                  <p className="text-sm text-[#14130F]/65">{t('compressPdf.preparingFiles')}</p>
                  <div className="mt-5 max-w-xs mx-auto">
                    <div className="bg-[#F7F5F0] rounded-full h-2 overflow-hidden">
                      <div className="bg-[#C6F432] h-full rounded-full animate-loading-bar"></div>
                    </div>
                  </div>
                </div>
              ) : (
                <>
                  {/* Upload Area */}
                  <div
                    onDragEnter={handleDrag}
                    onDragLeave={handleDrag}
                    onDragOver={handleDrag}
                    onDrop={handleDrop}
                    className={`relative rounded-[22px] border-2 border-dashed transition-all duration-300 ${
                      dragActive
                        ? "border-[#14130F] bg-[#D5F1DE]"
                        : "border-[#14130F]/25 bg-[#F7F5F0] hover:border-[#14130F]/60"
                    }`}
                  >
                    <input
                      type="file"
                      id="file-upload"
                      className="hidden"
                      accept=".pdf,application/pdf"
                      multiple
                      onChange={handleFileChange}
                    />
                    <PlanLimitsNote tool="compress-pdf" className="pt-3 px-3 !text-[#14130F]/60" />

                    <div className="px-6 pb-8 pt-4 sm:px-10 sm:pb-10 text-center">
                      <div className="mb-3 inline-flex items-center justify-center w-14 h-14 sm:w-16 sm:h-16 rounded-2xl bg-[#D5F1DE]">
                        <Minimize2 className="w-7 h-7 sm:w-8 sm:h-8 text-[#0F8F4F] animate-bounce-slow" />
                      </div>

                      <h3 className="text-xl font-bold mb-1.5">
                        {dragActive ? t('compressPdf.dropActive') : t('compressPdf.uploadPrompt')}
                      </h3>
                      <p className="text-sm text-[#14130F]/60 mb-5">
                        {t('compressPdf.dragHint')}
                      </p>

                      <button
                        type="button"
                        onClick={handleButtonClick}
                        className="group inline-flex items-center gap-2 rounded-full bg-[#14130F] px-7 sm:px-9 py-3.5 sm:py-4 text-base font-bold text-white transition hover:bg-[#2B5BFF] focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-[#14130F] focus-visible:ring-offset-2"
                      >
                        <Upload className="w-5 h-5" />
                        <span>{t('compressPdf.chooseButton')}</span>
                      </button>

                      <ul className="mt-5 flex flex-wrap items-center justify-center gap-2 text-xs font-semibold">
                        <li className="flex items-center gap-1.5 rounded-full border border-[#14130F]/15 bg-white px-3 py-1.5">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>{t('compressPdf.badgePdfOnly')}</span>
                        </li>
                        <li className="flex items-center gap-1.5 rounded-full border border-[#14130F]/15 bg-white px-3 py-1.5">
                          <Shield className="w-3.5 h-3.5" />
                          <span>{t('compressPdf.badgeSecure')}</span>
                        </li>
                        <li className="flex items-center gap-1.5 rounded-full border border-[#14130F]/15 bg-white px-3 py-1.5">
                          <Zap className="w-3.5 h-3.5" />
                          <span>{t('compressPdf.badgeSmallerFiles')}</span>
                        </li>
                      </ul>
                    </div>
                  </div>
                </>
              )}

              {error && (
                <div role="alert" className="mt-4 bg-[#FFDCDC] rounded-2xl p-4 flex items-start gap-3">
                  <AlertCircle className="w-5 h-5 text-[#D6293E] flex-shrink-0 mt-0.5" />
                  <p className="text-sm text-[#14130F] font-medium">{error}</p>
                </div>
              )}

            </div>
          </div>
        </section>

        <ToolGuide tool="compress-pdf" look="home" />

        {/* Features Section */}
        <section className="px-4 py-14 sm:px-6">
          <div className="max-w-5xl mx-auto">
            <div className="text-center mb-8">
              <h2 className="mb-2 text-2xl font-extrabold tracking-tight sm:text-4xl">
                {t('compressPdf.featuresTitle')}
              </h2>
              <p className="max-w-3xl mx-auto text-[#14130F]/65">
                {t('compressPdf.featuresSubtitle')}
              </p>
            </div>

            <ul className="grid gap-4 md:grid-cols-3">
              {[
                { Icon: FileText, title: t('compressPdf.feature1Title'), desc: t('compressPdf.feature1Desc') },
                { Icon: Zap, title: t('compressPdf.feature2Title'), desc: t('compressPdf.feature2Desc') },
                { Icon: Shield, title: t('compressPdf.feature3Title'), desc: t('compressPdf.feature3Desc') },
              ].map(({ Icon, title, desc }, i) => (
                <li key={i} className="rounded-[28px] border-2 border-[#14130F]/10 bg-white p-6">
                  <span className="mb-4 flex h-12 w-12 items-center justify-center rounded-2xl bg-[#D5F1DE] text-[#0F8F4F]"><Icon aria-hidden="true" className="h-6 w-6" /></span>
                  <h3 className="mb-2 text-lg font-bold">{title}</h3>
                  <p className="text-sm leading-relaxed text-[#14130F]/70">{desc}</p>
                </li>
              ))}
            </ul>
          </div>
        </section>

        {/* How It Works */}
        <section className="bg-[#14130F] px-4 py-14 text-white sm:px-6">
          <div className="max-w-5xl mx-auto">
            <div className="text-center mb-8">
              <h2 className="mb-2 text-2xl font-extrabold tracking-tight sm:text-4xl">{t('compressPdf.stepsTitle')}</h2>
              <p className="text-white/65">{t('compressPdf.stepsSubtitle')}</p>
            </div>

            <ol className="grid gap-4 md:grid-cols-3">
              {[
                [t('compressPdf.step1Title'), t('compressPdf.step1Desc')],
                [t('compressPdf.step2Title'), t('compressPdf.step2Desc')],
                [t('compressPdf.step3Title'), t('compressPdf.step3Desc')],
              ].map(([title, desc], i) => (
                <li key={i} className="rounded-[28px] bg-white p-6 text-[#14130F]">
                  <span className="mb-4 flex h-11 w-11 items-center justify-center rounded-full bg-[#C6F432] text-lg font-extrabold">{i + 1}</span>
                  <h3 className="mb-2 text-lg font-bold">{title}</h3>
                  <p className="text-sm leading-relaxed text-[#14130F]/65">{desc}</p>
                </li>
              ))}
            </ol>
          </div>
        </section>

        {/* Deep-dive — unique, tool-specific content (not shared boilerplate) */}
        <section className="px-4 py-14 sm:px-6">
          <div className="max-w-6xl mx-auto">
            <div className="text-center mb-8">
              <h2 className="mb-2 text-2xl font-extrabold tracking-tight sm:text-4xl">{t('compressPdf.diveTitle')}</h2>
              <p className="text-[#14130F]/65">{t('compressPdf.diveSubtitle')}</p>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {[
                [t('compressPdf.dive1Title'), t('compressPdf.dive1Desc')],
                [t('compressPdf.dive2Title'), t('compressPdf.dive2Desc')],
                [t('compressPdf.dive3Title'), t('compressPdf.dive3Desc')],
                [t('compressPdf.dive4Title'), t('compressPdf.dive4Desc')],
                [t('compressPdf.dive5Title'), t('compressPdf.dive5Desc')],
                [t('compressPdf.dive6Title'), t('compressPdf.dive6Desc')],
              ].map(([title, desc], i) => (
                <div key={i} className="rounded-[24px] border-2 border-[#14130F]/10 bg-white p-6 transition hover:border-[#14130F]">
                  <h3 className="mb-2 text-lg font-bold">{title}</h3>
                  <p className="text-sm leading-relaxed text-[#14130F]/70">{desc}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* FAQ Section */}
        <section className="bg-white px-4 py-14 sm:px-6">
          <div className="max-w-3xl mx-auto">
            <div className="text-center mb-8">
              <h2 className="mb-2 text-2xl font-extrabold tracking-tight sm:text-4xl">{t('compressPdf.faqTitle')}</h2>
              <p className="text-[#14130F]/65">{t('compressPdf.faqSubtitle')}</p>
            </div>

            <div className="divide-y divide-[#14130F]/15 border-y border-[#14130F]/15">
              {faqs.map((faq, index) => (
                <div key={index}>
                  <button
                    onClick={() => toggleFaq(index)}
                    aria-expanded={openFaq === index}
                    className="group flex w-full items-center justify-between gap-4 py-5 text-left text-base font-bold focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-[#14130F]"
                  >
                    <span>{faq.question}</span>
                    <span aria-hidden="true" className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-[#14130F]/25 transition ${openFaq === index ? "rotate-180 bg-[#14130F] text-white" : ""}`}>
                      <ChevronDown className="h-4 w-4" />
                    </span>
                  </button>
                  <div className={`overflow-hidden transition-all duration-300 ${openFaq === index ? "max-h-96" : "max-h-0"}`}>
                    <p className="pb-5 pr-10 text-sm leading-relaxed text-[#14130F]/70">{faq.answer}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* SEO Content */}
        <section className="px-4 py-14 sm:px-6">
          <div className="max-w-3xl mx-auto">
            <h2 className="mb-4 text-2xl font-extrabold tracking-tight">
              {t('compressPdf.seoTitle')}
            </h2>
            <p className="mb-4 leading-relaxed text-[#14130F]/75">
              {t('compressPdf.seoP1')}
            </p>
            <p className="mb-4 leading-relaxed text-[#14130F]/75">
              {t('compressPdf.seoP2')}
            </p>
            <h3 className="mb-3 mt-6 text-xl font-bold">{t('compressPdf.seoSubtitle')}</h3>
            <p className="leading-relaxed text-[#14130F]/75">
              {t('compressPdf.seoP3')}
            </p>
          </div>
        </section>

        {/* CTA Section */}
        <section className="px-4 pb-14 sm:px-6">
          <div className="relative mx-auto max-w-4xl overflow-hidden rounded-[36px] bg-[#14130F] p-8 text-center text-white md:p-12">
            <div aria-hidden="true" className="absolute -right-16 -top-16 h-64 w-64 rounded-full bg-[#C6F432]/25 blur-3xl" />
            <div className="relative">
              <h2 className="mb-4 text-2xl font-extrabold leading-tight tracking-tight md:text-4xl">
                {t('compressPdf.ctaTitle')}
              </h2>
              <p className="mx-auto mb-8 max-w-2xl text-white/75">
                {t('compressPdf.ctaSubtitle')}
              </p>
              <button
                onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })}
                className="group inline-flex items-center gap-2 rounded-full bg-[#C6F432] px-7 py-3.5 text-base font-bold text-[#14130F] transition hover:bg-white focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-[#14130F]"
              >
                <Minimize2 className="w-5 h-5" />
                <span>{t('compressPdf.ctaButton')}</span>
              </button>
            </div>
          </div>
        </section>
        <RelatedTools current="compress-pdf" look="home" />
        </div>
      </Layout>
      {PremiumGateModal}
      {BatchGateModal}
    </>
  )
}

export async function getStaticProps({ locale }) {
  return {
    props: { messages: getPageMessages(locale, ["compressPdf"]) },
    revalidate: 86400,
  }
}
