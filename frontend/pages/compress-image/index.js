import { useEffect, useState, useCallback } from "react"
import { useLocalizedRouter } from "../../lib/useLocalizedRouter"
import Layout from "../../components/Layout"
import RelatedTools from '../../components/RelatedTools'
import SEOHead from "../../components/SEOHead"
import { useTranslations } from "@/lib/i18n"
import { localePath } from "@/lib/route-translations"
import { getPageMessages } from '../../lib/i18nLoader'
import { useFileSizeGuard } from "../../hooks/useFileSizeGuard"
import { useBatchGuard } from "../../hooks/useBatchGuard"
import HeaderAd from "../../components/HeaderAd"
import { Upload, AlertCircle, ChevronDown, Trash2, Minimize2 } from "lucide-react"
import PlanLimitsNote from "../../components/PlanLimitsNote"
import PhoneUploadButton from "../../components/PhoneUploadButton"

const ACCEPTED_TYPES = ["image/jpeg", "image/png", "image/webp"]

export default function CompressImage() {
  const router = useLocalizedRouter()
  const { t, locale } = useTranslations()
  const { checkFiles, PremiumGateModal } = useFileSizeGuard('compress-image')
  const { checkBatch, BatchGateModal } = useBatchGuard('compress-image')
  const [files, setFiles] = useState([])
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
    const validTypes = ["image/jpeg", "image/jpg", "image/png", "image/webp"]
    if (!validTypes.includes(file.type)) {
      return { valid: false, error: t("compressImage.errorInvalidType") }
    }
    // Size: checkFiles() applies the real plan limit (Pro allows 100 MB, not 15)
    return { valid: true }
  }

  const processFiles = (newFiles) => {
    const validFiles = []
    let hasError = false
    for (const file of newFiles) {
      const validation = validateFile(file)
      if (validation.valid) {
        validFiles.push({
          file,
          id: `${Date.now()}-${Math.random().toString(36).substr(2, 9)}`,
          name: file.name,
          size: file.size,
          preview: URL.createObjectURL(file),
        })
      } else {
        setError(validation.error)
        hasError = true
        break
      }
    }
    if (!hasError && validFiles.length > 0) {
      setFiles((prev) => [...prev, ...validFiles])
      setError("")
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

  const removeFile = (id) => {
    setFiles((prev) => {
      const file = prev.find((f) => f.id === id)
      if (file?.preview) URL.revokeObjectURL(file.preview)
      return prev.filter((f) => f.id !== id)
    })
  }

  // ✅ FIXED handleContinue — no more base64 in sessionStorage
  const handleContinue = async () => {
    if (files.length === 0) {
      setError(t("compressImage.errorMinFiles"))
      return
    }
    const rawFiles = files.map((f) => f.file)
    if (!checkFiles(rawFiles)) return
    if (!checkBatch(rawFiles)) return
    setIsProcessing(true)
    try {
      // Store only lightweight metadata in sessionStorage (no base64 data)
      const fileMetadata = files.map((f) => ({
        id: f.id,
        name: f.name,
        size: f.size,
        type: f.file.type,
        preview: f.preview, // blob URL - valid within same tab session
      }))

      sessionStorage.setItem("uploadedCompressImages", JSON.stringify(fileMetadata))
      // Clear any stale flag from an earlier /compress-image-to-*kb landing
      // page visit in this tab session, so preview/download don't wrongly
      // stay "branded".
      sessionStorage.removeItem("compressImageLandingBase")

      // ✅ Store actual File objects in window global — survives same-tab navigation
      // This avoids the base64 → sessionStorage overflow that caused the error
      if (typeof window !== "undefined") {
        window.__compressFiles = files.map((f) => ({
          id: f.id,
          file: f.file,
        }))
      }

      setTimeout(() => {
        router.push("/compress-image/preview")
      }, 600)
    } catch (err) {
      console.error("Error processing files:", err)
      setError(t("compressImage.errorProcessFailed"))
      setIsProcessing(false)
    }
  }

  const toggleFaq = (index) => {
    setOpenFaq(openFaq === index ? null : index)
  }

  const faqs = [
    { question: t("compressImage.faq1Q"), answer: t("compressImage.faq1A") },
    { question: t("compressImage.faq2Q"), answer: t("compressImage.faq2A") },
    { question: t("compressImage.faq3Q"), answer: t("compressImage.faq3A") },
    { question: t("compressImage.faq4Q"), answer: t("compressImage.faq4A") },
    { question: t("compressImage.faq5Q"), answer: t("compressImage.faq5A") },
  ]

  const structuredData = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "WebApplication",
        "name": "Image Compressor - SmallPDF.us",
        "url": "https://smallpdf.us/compress-image",
        "description": "Compress images online free - reduce file size with an adjustable quality setting",
        "applicationCategory": "MultimediaApplication",
        "operatingSystem": "Any",
        "offers": { "@type": "Offer", "price": "0", "priceCurrency": "USD" },
        "featureList": [
          "Compress up to 2 images free (10 on Starter)",
          "50-80% file size reduction",
          "Supports JPG, PNG, WEBP",
          "Batch processing",
          "Adjustable quality setting",
          "Free plan available",
        ],
      },
      {
        "@type": "FAQPage",
        "mainEntity": faqs.map((faq) => ({
          "@type": "Question",
          "name": faq.question,
          "acceptedAnswer": { "@type": "Answer", "text": faq.answer },
        })),
      },
      {
        "@type": "HowTo",
        "name": "How to Compress Images",
        "description": "Step-by-step guide to compressing images without losing quality",
        "step": [
          {
            "@type": "HowToStep",
            "name": "Upload Images",
            "text": "Upload your JPG, PNG, or WEBP files. On the free plan, add up to 2 images for batch compression (up to 15MB each).",
            "position": 1,
          },
          {
            "@type": "HowToStep",
            "name": "Smart Compression",
            "text": "Our system automatically optimizes each image to reduce file size by 50-80% while maintaining visual quality.",
            "position": 2,
          },
          {
            "@type": "HowToStep",
            "name": "Download Compressed Images",
            "text": "Download your optimized images individually or get all files in a convenient ZIP archive.",
            "position": 3,
          },
        ],
      },
    ],
  }

  return (
    <>
      <SEOHead
        title={t("compressImage.pageTitle")}
        description={t("compressImage.pageDescription")}
        keywords="compress image, reduce image size, image compressor online, jpg compressor, png compressor, webp compressor, free image optimizer, shrink image"
        ogImage="/og-compress-image.jpg"
        structuredData={structuredData}
      />
      <Layout>
      <div data-homelook-wrap className="min-h-full bg-[#F7F5F0] text-[#14130F]" style={{ fontFamily: "'Sora','Instrument Sans',system-ui,sans-serif" }}>
        {/* Header Ad */}
        <div className="px-4 pt-5">
          <div className="max-w-4xl mx-auto">
            <HeaderAd />
          </div>
        </div>

        {/* Hero Section */}
        <div className="bg-gradient-to-b from-[#F7F5F0] to-white py-10 px-4">
          <div className="max-w-4xl mx-auto text-center">
            <h1 className=" text-4xl md:text-5xl font-extrabold tracking-tight text-[#14130F] mb-3">
              {t("compressImage.heroTitle")}
            </h1>
            <p className=" text-lg text-slate-600 max-w-2xl mx-auto">
              {t("compressImage.heroSubtitle")}
            </p>
          </div>
        </div>

        {/* Upload / File Selection Area */}
        {files.length === 0 ? (
          // ── Empty state: drag & drop zone ──
          <div className="max-w-3xl mx-auto px-4 pb-10">
            <div className="bg-white rounded-2xl shadow-xl p-6 border-2 border-slate-100">
              <div
                className={`relative border-2 border-dashed rounded-xl p-6 sm:p-12 text-center transition-all duration-300 cursor-pointer ${
 dragActive
 ? "border-[#14130F] bg-[#F7F5F0]"
 : "border-slate-300 bg-[#F7F5F0] hover:border-[#14130F] hover:bg-[#F7F5F0]"
 }`}
                onDragEnter={handleDrag}
                onDragLeave={handleDrag}
                onDragOver={handleDrag}
                onDrop={handleDrop}
                onClick={handleButtonClick}
              >
                <div className="w-12 h-12 sm:w-16 sm:h-16 mx-auto bg-gradient-to-br from-[#14130F] to-[#14130F] rounded-xl flex items-center justify-center mb-3 sm:mb-4 shadow-lg">
                  <Minimize2 className="w-8 h-8 text-white" />
                </div>
                <h2 className=" text-xl font-bold text-[#14130F] mb-2">
                  {t("compressImage.dropzoneTitle")}
                </h2>
                <p className=" text-sm text-slate-500 mb-3 sm:mb-5">
                  {t("compressImage.dropzoneSubtitle")}
                </p>
                <button
                  type="button"
                  className="inline-flex items-center gap-2 bg-gradient-to-r from-[#14130F] to-[#14130F] text-white px-6 py-3 rounded-xl font-bold text-sm hover:from-[#2B5BFF] hover:to-[#2B5BFF] transition-all shadow-lg"
                >
                  <Upload className="w-4 h-4" />
                  {t("compressImage.chooseFilesButton")}
                </button>
                <PhoneUploadButton className="mt-3 sm:mt-0 sm:ml-3" accept={ACCEPTED_TYPES} onFiles={processFiles} />
                <input
                  id="file-upload"
                  type="file"
                  multiple
                  accept="image/jpeg,image/jpg,image/png,image/webp"
                  onChange={handleFileChange}
                  className="hidden"
                />
<PlanLimitsNote tool="compress-image" />
              </div>
            </div>

            {error && (
              <div className="mt-4 bg-[#FFDCDC] border-2 border-[#D6293E]/30 rounded-xl p-4 flex items-start gap-3">
                <AlertCircle className="w-5 h-5 text-[#D6293E] flex-shrink-0 mt-0.5" />
                <p className=" text-sm text-[#D6293E] font-medium">{error}</p>
              </div>
            )}
          </div>
        ) : (
          // ── Files selected state ──
          <div className="max-w-3xl mx-auto px-4 pb-10">
            <div className="bg-white rounded-2xl shadow-lg border border-slate-200 p-6">
              {/* Header */}
              <div className="flex items-center justify-between mb-4">
                <h2 className=" text-lg font-bold text-[#14130F]">
                  {t("compressImage.selectedTitle").replace("{count}", files.length)}
                </h2>
                <div className="flex items-center gap-3">
                <PhoneUploadButton className="!px-3 !py-2 !text-xs" accept={ACCEPTED_TYPES} onFiles={processFiles} />
                <button
                  onClick={handleButtonClick}
                  className="text-[#14130F] hover:text-[#14130F] font-medium text-sm flex items-center gap-1"
                >
                  + {t("compressImage.addMoreButton")}
                </button>
                </div>
                <input
                  id="file-upload"
                  type="file"
                  multiple
                  accept="image/jpeg,image/jpg,image/png,image/webp"
                  onChange={handleFileChange}
                  className="hidden"
                />
              </div>

              {/* File Grid */}
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3 mb-5">
                {files.map((f) => (
                  <div key={f.id} className="relative group rounded-xl border border-slate-200 overflow-hidden bg-[#F7F5F0]">
                    <div className="aspect-square overflow-hidden">
                      <img
                        src={f.preview}
                        alt={f.name}
                        className="w-full h-full object-cover"
                      />
                    </div>
                    <div className="p-2">
                      <p className="text-xs font-medium text-slate-800 truncate">{f.name}</p>
                      <p className="text-xs text-slate-500">{(f.size / 1024).toFixed(1)} KB</p>
                    </div>
                    {/* Remove button */}
                    <button
                      onClick={() => removeFile(f.id)}
                      className="absolute top-1.5 right-1.5 p-1 bg-white rounded-full shadow opacity-0 group-hover:opacity-100 transition-opacity hover:bg-[#FFDCDC]"
                    >
                      <Trash2 className="w-3.5 h-3.5 text-[#D6293E]" />
                    </button>
                  </div>
                ))}
              </div>

              {/* Compress Button */}
              <button
                onClick={handleContinue}
                disabled={isProcessing}
                className="w-full bg-[#14130F] text-white py-4 rounded-xl font-bold text-base hover:bg-[#2B5BFF] transition-all duration-300 shadow-lg hover:shadow-xl flex items-center justify-center gap-2 transform hover:scale-105 disabled:opacity-60 disabled:cursor-not-allowed disabled:transform-none"
              >
                {isProcessing ? (
                  <>
                    <div className="w-5 h-5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                    <span>{t("compressImage.processingButton")}</span>
                  </>
                ) : (
                  <>
                    <Minimize2 className="w-5 h-5" />
                    <span>
                      {t("compressImage.compressButton")
                        .replace("{count}", files.length)
                        .replace("{plural}", files.length > 1 ? "s" : "")}
                    </span>
                  </>
                )}
              </button>

              {error && (
                <div className="mt-4 bg-[#FFDCDC] border-2 border-[#D6293E]/30 rounded-xl p-4 flex items-start gap-3">
                  <AlertCircle className="w-5 h-5 text-[#D6293E] flex-shrink-0 mt-0.5" />
                  <p className=" text-sm text-[#D6293E] font-medium">{error}</p>
                </div>
              )}
            </div>
          </div>
        )}

        {/* Features Section */}
        <div className="bg-white py-12 px-4">
          <div className="max-w-6xl mx-auto">
            <div className="text-center mb-10">
              <h2 className=" text-3xl font-bold text-[#14130F] mb-3">
                {t("compressImage.featuresTitle")}
              </h2>
              <p className=" text-slate-600 max-w-3xl mx-auto">
                {t("compressImage.featuresSubtitle")}
              </p>
            </div>

            <div className="grid md:grid-cols-3 gap-6">
              {[
                {
                  icon: "M9 17v-2m3 2v-4m3 4v-6m2 10H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z",
                  title: t("compressImage.feature1Title"),
                  desc: t("compressImage.feature1Desc"),
                },
                {
                  icon: "M13 10V3L4 14h7v7l9-11h-7z",
                  title: t("compressImage.feature2Title"),
                  desc: t("compressImage.feature2Desc"),
                },
                {
                  icon: "M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z",
                  title: t("compressImage.feature3Title"),
                  desc: t("compressImage.feature3Desc"),
                },
                {
                  icon: "M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z",
                  title: t("compressImage.feature4Title"),
                  desc: t("compressImage.feature4Desc"),
                },
                {
                  icon: "M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14m-6-6h.01M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z",
                  title: t("compressImage.feature5Title"),
                  desc: t("compressImage.feature5Desc"),
                },
                {
                  icon: "M21 12a9 9 0 01-9 9m9-9a9 9 0 00-9-9m9 9H3m9 9a9 9 0 01-9-9m9 9c1.657 0 3-4.03 3-9s-1.343-9-3-9m0 18c-1.657 0-3-4.03-3-9s1.343-9 3-9m-9 9a9 9 0 019-9",
                  title: t("compressImage.feature6Title"),
                  desc: t("compressImage.feature6Desc"),
                },
              ].map((feature, index) => (
                <div
                  key={index}
                  className="bg-gradient-to-br from-white to-[#F7F5F0] p-6 rounded-2xl border border-[#14130F]/15 hover:shadow-lg transition-all duration-300"
                >
                  <div className="w-14 h-14 bg-[#14130F] rounded-xl flex items-center justify-center mb-4 shadow-lg">
                    <svg className="w-7 h-7 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d={feature.icon} />
                    </svg>
                  </div>
                  <h3 className=" text-lg font-bold text-[#14130F] mb-2">{feature.title}</h3>
                  <p className=" text-sm text-slate-600 leading-relaxed">{feature.desc}</p>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* How It Works Section */}
        <div className="bg-gradient-to-br from-[#F7F5F0] to-[#F7F5F0] py-12 px-4">
          <div className="max-w-5xl mx-auto">
            <div className="text-center mb-10">
              <h2 className=" text-3xl font-bold text-[#14130F] mb-3">{t("compressImage.stepsTitle")}</h2>
              <p className=" text-slate-600">{t("compressImage.stepsSubtitle")}</p>
            </div>

            <div className="grid md:grid-cols-3 gap-8">
              {[
                { step: "1", title: t("compressImage.step1Title"), desc: t("compressImage.step1Desc"), color: "bg-[#14130F]" },
                { step: "2", title: t("compressImage.step2Title"), desc: t("compressImage.step2Desc"), color: "bg-[#14130F]" },
                { step: "3", title: t("compressImage.step3Title"), desc: t("compressImage.step3Desc"), color: "bg-[#14130F]" },
              ].map((item) => (
                <div key={item.step} className="relative">
                  <div className="bg-white p-6 rounded-2xl border-2 border-[#14130F]/15 hover:border-[#14130F] transition-all duration-300 h-full">
                    <div
                      className={`w-12 h-12 ${item.color} rounded-xl flex items-center justify-center text-white text-2xl font-bold mb-4 shadow-lg`}
                    >
                      {item.step}
                    </div>
                    <h3 className=" text-xl font-bold text-[#14130F] mb-2">{item.title}</h3>
                    <p className=" text-sm text-slate-600 leading-relaxed">{item.desc}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Deep-dive — unique, tool-specific content (not shared boilerplate) */}
        <div className="bg-[#F7F5F0]/40 py-12 px-4 border-t border-[#14130F]/15">
          <div className="max-w-6xl mx-auto">
            <div className="text-center mb-10">
              <h2 className=" text-3xl font-bold text-[#14130F] mb-3">{t("compressImage.diveTitle")}</h2>
              <p className=" text-slate-600">{t("compressImage.diveSubtitle")}</p>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
              {[
                [t("compressImage.dive1Title"), t("compressImage.dive1Desc")],
                [t("compressImage.dive2Title"), t("compressImage.dive2Desc")],
                [t("compressImage.dive3Title"), t("compressImage.dive3Desc")],
                [t("compressImage.dive4Title"), t("compressImage.dive4Desc")],
                [t("compressImage.dive5Title"), t("compressImage.dive5Desc")],
                [t("compressImage.dive6Title"), t("compressImage.dive6Desc")],
              ].map(([title, desc], i) => (
                <div key={i} className="bg-white rounded-2xl p-6 border border-[#14130F]/15 shadow-sm">
                  <h3 className=" text-lg font-bold text-[#14130F] mb-2">{title}</h3>
                  <p className=" text-sm text-slate-600 leading-relaxed">{desc}</p>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* FAQ Section */}
        <div className="bg-white py-12 px-4">
          <div className="max-w-4xl mx-auto">
            <div className="text-center mb-10">
              <h2 className=" text-3xl font-bold text-[#14130F] mb-3">{t("compressImage.faqTitle")}</h2>
              <p className=" text-slate-600">{t("compressImage.faqSubtitle")}</p>
            </div>

            <div className="space-y-4">
              {faqs.map((faq, index) => (
                <div
                  key={index}
                  className="bg-gradient-to-r from-white to-[#F7F5F0] border border-[#14130F]/15 rounded-xl overflow-hidden"
                >
                  <button
                    onClick={() => toggleFaq(index)}
                    className="w-full px-6 py-4 text-left flex items-center justify-between hover:bg-[#F7F5F0] transition-colors"
                  >
                    <h3 className=" text-base font-semibold text-[#14130F] pr-4">{faq.question}</h3>
                    <ChevronDown
                      className={`w-5 h-5 text-[#14130F] flex-shrink-0 transition-transform duration-300 ${
 openFaq === index ? "rotate-180" : ""
 }`}
                    />
                  </button>
                  {openFaq === index && (
                    <div className="px-6 pb-4">
                      <p className=" text-sm text-slate-600 leading-relaxed">{faq.answer}</p>
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* SEO Content Section */}
        <div className="bg-[#F7F5F0] py-12 px-4 border-t border-[#14130F]/15">
          <div className="max-w-4xl mx-auto">
            <div className="prose prose-slate max-w-none">
              <h2 className=" text-2xl font-bold text-[#14130F] mb-4">
                {t("compressImage.seo1Title")}
              </h2>
              <p className=" text-slate-700 mb-4">{t("compressImage.seo1P1")}</p>
              <p className=" text-slate-700 mb-4">{t("compressImage.seo1P2")}</p>
              <h3 className=" text-xl font-bold text-[#14130F] mb-3 mt-6">
                {t("compressImage.seo2Title")}
              </h3>
              <p className=" text-slate-700 mb-4">{t("compressImage.seo2P")}</p>
              <h3 className=" text-xl font-bold text-[#14130F] mb-3 mt-6">
                {t("compressImage.seo3Title")}
              </h3>
              <p className=" text-slate-700">{t("compressImage.seo3P")}</p>
              <p className=" text-slate-700 mt-4">
                {t("compressImage.related50kbLead")}{" "}
                <a href={localePath("/compress-image-to-50kb", locale).replace(/\/?$/, "/")} className="text-[#14130F] font-semibold hover:underline">
                  {t("compressImage.related50kbLink")}
                </a>{" "}
                {t("compressImage.related50kbTail")}
              </p>
              {/* Rendered only for locales that define these strings (currently id) */}
              {t("compressImage.nextStepLead") !== "compressImage.nextStepLead" && (
                <>
                  <h3 className=" text-xl font-bold text-[#14130F] mb-3 mt-6">
                    {t("compressImage.nextStepTitle")}
                  </h3>
                  <p className=" text-slate-700">
                    {t("compressImage.nextStepLead")}{" "}
                    <a href={localePath("/jpg-to-pdf", locale).replace(/\/?$/, "/")} className="text-[#14130F] font-semibold hover:underline">
                      {t("compressImage.nextStepJpgLink")}
                    </a>{" "}
                    {t("compressImage.nextStepMiddle")}{" "}
                    <a href={localePath("/compress-pdf", locale).replace(/\/?$/, "/")} className="text-[#14130F] font-semibold hover:underline">
                      {t("compressImage.nextStepPdfLink")}
                    </a>{" "}
                    {t("compressImage.nextStepTail")}
                  </p>
                </>
              )}
            </div>
          </div>
        </div>

        {/* CTA Section */}
        <div className="bg-gradient-to-br from-[#14130F] to-[#14130F] py-12 px-4">
          <div className="max-w-4xl mx-auto text-center">
            <h2 className=" text-3xl md:text-4xl font-bold text-white mb-4">
              {t("compressImage.ctaTitle")}
            </h2>
            <p className=" text-lg text-white/75 mb-8 max-w-2xl mx-auto">
              {t("compressImage.ctaSubtitle")}
            </p>
            <button
              onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })}
              className="inline-flex items-center gap-2 bg-white text-[#14130F] px-8 py-4 rounded-xl font-bold text-lg hover:bg-[#F7F5F0] transition-all duration-300 shadow-xl hover:shadow-2xl transform hover:scale-105"
            >
              <Minimize2 className="w-5 h-5" />
              <span>{t("compressImage.ctaButton")}</span>
            </button>
          </div>
        </div>
        {/* Bottom Ad */}
        <div className="bg-white px-4 py-6">
          <div className="hidden lg:block max-w-4xl mx-auto">
          </div>
        </div>
        <RelatedTools look="home" current="compress-image" />
            </div>
    </Layout>
      {PremiumGateModal}
      {BatchGateModal}
    </>
  )
}

export async function getStaticProps({ locale }) {
  return {
    props: { messages: getPageMessages(locale, ["compressImage"]) },
    revalidate: 86400,
  }
}
