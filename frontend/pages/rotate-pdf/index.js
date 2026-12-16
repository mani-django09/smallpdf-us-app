// pages/rotate-pdf/index.js — Rotate PDF landing page + upload.
// Picks a PDF, stores the File in memory, and routes to /rotate-pdf/preview.

import { useState, useCallback } from "react"
import { useLocalizedRouter } from "../../lib/useLocalizedRouter"
import Layout from "../../components/Layout"
import SEOHead from "../../components/SEOHead"
import HeaderAd from "../../components/HeaderAd"
import RelatedTools from "../../components/RelatedTools"
import { useTranslations } from "../../lib/i18n"
import { getPageMessages } from '../../lib/i18nLoader'
import { useFileSizeGuard } from "../../hooks/useFileSizeGuard"
import { useBatchGuard } from "../../hooks/useBatchGuard"
import {
  Upload, RotateCw, AlertCircle, CheckCircle2, Shield, Zap, Clock,
  ChevronDown, Eye, Sparkles, MonitorSmartphone, Gift,
} from "lucide-react"
import PlanLimitsNote from "../../components/PlanLimitsNote"

// In-memory store — the File object survives client-side nav to /preview within
// the same tab (no base64 / sessionStorage bloat for large PDFs).
export const rotatePdfStore = { file: null, files: [], name: "", size: 0 }

const FEATURE_ICONS = [RotateCw, Sparkles, MonitorSmartphone, Shield, Eye, Gift]

export default function RotatePdf() {
  const router = useLocalizedRouter()
  const { t } = useTranslations()
  const { checkFiles, PremiumGateModal } = useFileSizeGuard("rotate-pdf")
  const { checkBatch, BatchGateModal } = useBatchGuard("rotate-pdf")
  const [dragActive, setDragActive] = useState(false)
  const [error, setError] = useState("")
  const [isProcessing, setIsProcessing] = useState(false)
  const [openFaq, setOpenFaq] = useState(null)

  const validateFile = (f) => {
    if (!f.name.toLowerCase().endsWith(".pdf") && f.type !== "application/pdf") {
      return t("rotatePdf.errorInvalidType")
    }
    if (f.size > 100 * 1024 * 1024) return t("rotatePdf.errorMaxSize")
    return null
  }

  // Several PDFs = a batch (paid plans; useBatchGuard shows the upgrade modal).
  const handleFiles = (list) => {
    setError("")
    const arr = Array.from(list || [])
    if (!arr.length) return
    for (const f of arr) { const v = validateFile(f); if (v) { setError(v); return } }
    if (!checkBatch(arr)) return
    if (!checkFiles(arr)) return

    setIsProcessing(true)
    rotatePdfStore.files = arr
    rotatePdfStore.file = arr[0]
    rotatePdfStore.name = arr[0].name
    rotatePdfStore.size = arr.reduce((n, f) => n + f.size, 0)
    sessionStorage.setItem("rotatePdfReady", "1")
    setTimeout(() => router.push("/rotate-pdf/preview"), 500)
  }


  const handleDrag = useCallback((e) => {
    e.preventDefault(); e.stopPropagation()
    if (e.type === "dragenter" || e.type === "dragover") setDragActive(true)
    else if (e.type === "dragleave") setDragActive(false)
  }, [])

  const handleDrop = useCallback((e) => {
    e.preventDefault(); e.stopPropagation(); setDragActive(false)
    if (e.dataTransfer.files?.length) handleFiles(e.dataTransfer.files)
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  const features = [1, 2, 3, 4, 5, 6].map((n, i) => ({
    Icon: FEATURE_ICONS[i],
    title: t(`rotatePdf.feature${n}Title`),
    desc: t(`rotatePdf.feature${n}Desc`),
  }))
  const steps = [1, 2, 3].map((n) => ({ n, title: t(`rotatePdf.step${n}Title`), desc: t(`rotatePdf.step${n}Desc`) }))
  const faqs = [1, 2, 3, 4, 5].map((n) => ({ q: t(`rotatePdf.faq${n}Q`), a: t(`rotatePdf.faq${n}A`) }))
  const work = [1, 2, 3, 4].map((n) => t(`rotatePdf.work${n}`))
  const personal = [1, 2, 3, 4].map((n) => t(`rotatePdf.personal${n}`))

  const structuredData = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "WebApplication",
        "name": t("rotatePdf.seoTitle"),
        "description": t("rotatePdf.seoDescription"),
        "applicationCategory": "BusinessApplication",
        "operatingSystem": "Any",
        "offers": { "@type": "Offer", "price": "0", "priceCurrency": "USD" },
      },
      {
        "@type": "FAQPage",
        "mainEntity": faqs.map((f) => ({ "@type": "Question", "name": f.q, "acceptedAnswer": { "@type": "Answer", "text": f.a } })),
      },
      {
        "@type": "HowTo",
        "name": t("rotatePdf.stepsTitle"),
        "step": steps.map((s) => ({ "@type": "HowToStep", "position": s.n, "name": s.title, "text": s.desc })),
      },
    ],
  }

  return (
    <Layout title={t("rotatePdf.heroTitle")} description={t("rotatePdf.heroSubtitle")}>
      <div data-homelook-wrap className="min-h-full bg-[#F7F5F0] text-[#14130F]" style={{ fontFamily: "'Sora','Instrument Sans',system-ui,sans-serif" }}>
      <SEOHead
        title={t("rotatePdf.seoTitle")}
        description={t("rotatePdf.seoDescription")}
        keywords={t("rotatePdf.seoKeywords")}
        ogImage="/og-rotate-pdf.jpg"
        structuredData={structuredData}
      />

      {/* Header Ad */}
      <div className="px-4 pt-5">
        <div className="max-w-4xl mx-auto"><HeaderAd /></div>
      </div>

      {/* Hero + Upload */}
      <div className="bg-gradient-to-br from-[#F7F5F0] via-[#F7F5F0] to-[#F7F5F0] py-10 px-4">
        <div className="max-w-4xl mx-auto">
          <div className="text-center mb-6">
            <h1 className="text-3xl md:text-4xl font-extrabold tracking-tight text-[#14130F] mb-3">{t("rotatePdf.heroTitle")}</h1>
            <p className="text-base text-slate-600 max-w-2xl mx-auto">{t("rotatePdf.heroSubtitle")}</p>
          </div>

          <div className="bg-white rounded-2xl shadow-xl p-6 border-2 border-slate-100">
            <div
              className={`relative border-2 border-dashed rounded-xl p-6 sm:p-10 text-center transition-all ${
 dragActive ? "border-[#14130F] bg-[#F7F5F0]" : "border-slate-300 bg-[#F7F5F0] hover:border-[#14130F] hover:bg-[#F7F5F0]"
 } ${isProcessing ? "opacity-60 pointer-events-none" : ""}`}
              onDragEnter={handleDrag} onDragLeave={handleDrag} onDragOver={handleDrag} onDrop={handleDrop}
            >
              <input
                type="file" id="rotate-upload" accept=".pdf,application/pdf" className="hidden" disabled={isProcessing}
                multiple onChange={(e) => { if (e.target.files?.length) handleFiles(e.target.files); e.target.value = "" }}
              />
<PlanLimitsNote tool="rotate-pdf" />
              {isProcessing ? (
                <div className="space-y-3 py-2">
                  <div className="w-16 h-16 mx-auto bg-gradient-to-br from-[#14130F] to-[#14130F] rounded-xl flex items-center justify-center shadow-lg animate-pulse">
                    <RotateCw className="w-8 h-8 text-white animate-spin" />
                  </div>
                  <p className="text-lg font-bold text-[#14130F]">{t("rotatePdf.uploadLoading")}</p>
                </div>
              ) : (
                <>
                  <div className="w-12 h-12 sm:w-16 sm:h-16 mx-auto bg-gradient-to-br from-[#14130F] to-[#14130F] rounded-xl flex items-center justify-center mb-3 sm:mb-4 shadow-lg">
                    <RotateCw className="w-8 h-8 text-white" />
                  </div>
                  <h2 className="text-xl font-bold text-[#14130F] mb-2">{t("rotatePdf.dropTitle")}</h2>
                  <p className="text-sm text-slate-600 mb-4">{t("rotatePdf.dropSubtitle")}</p>
                  <button
                    onClick={() => document.getElementById("rotate-upload").click()}
                    className="inline-flex items-center gap-2 bg-gradient-to-r from-[#14130F] to-[#14130F] text-white px-6 py-3 rounded-lg font-bold hover:from-[#2B5BFF] hover:to-[#2B5BFF] transition-all shadow-lg"
                  >
                    <Upload className="w-5 h-5" /><span>{t("rotatePdf.chooseButton")}</span>
                  </button>
                  <div className="mt-4 flex items-center justify-center gap-4 text-xs text-slate-500">
                    <span className="flex items-center gap-1"><Shield className="w-3.5 h-3.5 text-[#0F8F4F]" /> {t("rotatePdf.secure")}</span>
                    <span className="flex items-center gap-1"><Zap className="w-3.5 h-3.5 text-[#14130F]" /> {t("rotatePdf.instant")}</span>
                    <span className="flex items-center gap-1"><Clock className="w-3.5 h-3.5 text-[#14130F]" /> {t("rotatePdf.autoDeleted")}</span>
                  </div>
                </>
              )}
            </div>
            {error && (
              <div className="mt-4 bg-[#FFDCDC] border-2 border-[#D6293E]/30 rounded-lg p-3 flex items-start gap-2">
                <AlertCircle className="w-5 h-5 text-[#D6293E] flex-shrink-0 mt-0.5" />
                <p className="text-sm text-[#D6293E] font-medium">{error}</p>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Features */}
      <div className="bg-white py-12 px-4">
        <div className="max-w-6xl mx-auto">
          <div className="text-center mb-10">
            <h2 className="text-2xl font-bold text-[#14130F] mb-2">{t("rotatePdf.featuresTitle")}</h2>
            <p className="text-slate-600 max-w-2xl mx-auto">{t("rotatePdf.featuresSubtitle")}</p>
          </div>
          <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-6">
            {features.map((f, i) => (
              <div key={i} className="bg-gradient-to-br from-white to-[#F7F5F0] rounded-xl p-5 border border-[#14130F]/15 hover:shadow-md transition-all">
                <div className="w-11 h-11 bg-[#14130F] rounded-lg flex items-center justify-center mb-3 shadow">
                  <f.Icon className="w-6 h-6 text-white" />
                </div>
                <h3 className="font-bold text-[#14130F] mb-2">{f.title}</h3>
                <p className="text-sm text-slate-600 leading-relaxed">{f.desc}</p>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* How it works */}
      <div className="bg-gradient-to-b from-[#F7F5F0] to-white py-12 px-4">
        <div className="max-w-5xl mx-auto">
          <div className="text-center mb-8">
            <h2 className="text-2xl font-bold text-[#14130F] mb-2">{t("rotatePdf.stepsTitle")}</h2>
            <p className="text-slate-600">{t("rotatePdf.stepsSubtitle")}</p>
          </div>
          <div className="grid md:grid-cols-3 gap-6">
            {steps.map((s) => (
              <div key={s.n} className="bg-white rounded-xl p-5 border-2 border-slate-200">
                <div className="w-12 h-12 bg-[#14130F] rounded-lg flex items-center justify-center mb-3 shadow-lg">
                  <span className="text-2xl font-bold text-white">{s.n}</span>
                </div>
                <h3 className="text-lg font-bold text-[#14130F] mb-1">{s.title}</h3>
                <p className="text-sm text-slate-600">{s.desc}</p>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Use cases */}
      <div className="bg-white py-12 px-4">
        <div className="max-w-6xl mx-auto">
          <div className="text-center mb-10">
            <h2 className="text-2xl font-bold text-[#14130F] mb-2">{t("rotatePdf.useCasesTitle")}</h2>
            <p className="text-slate-600 max-w-2xl mx-auto">{t("rotatePdf.useCasesSubtitle")}</p>
          </div>
          <div className="grid md:grid-cols-2 gap-6">
            <div className="bg-gradient-to-br from-[#F7F5F0] to-[#F7F5F0] rounded-xl p-6 border border-[#14130F]/15">
              <h3 className="text-xl font-bold text-[#14130F] mb-4">{t("rotatePdf.useCaseWorkTitle")}</h3>
              <ul className="space-y-3">
                {work.map((w, i) => (
                  <li key={i} className="flex items-start gap-2 text-slate-700">
                    <CheckCircle2 className="w-5 h-5 text-[#14130F] flex-shrink-0 mt-0.5" /><span className="text-sm">{w}</span>
                  </li>
                ))}
              </ul>
            </div>
            <div className="bg-gradient-to-br from-[#F7F5F0] to-[#F7F5F0] rounded-xl p-6 border border-[#14130F]/15">
              <h3 className="text-xl font-bold text-[#14130F] mb-4">{t("rotatePdf.useCasePersonalTitle")}</h3>
              <ul className="space-y-3">
                {personal.map((p, i) => (
                  <li key={i} className="flex items-start gap-2 text-slate-700">
                    <CheckCircle2 className="w-5 h-5 text-[#14130F] flex-shrink-0 mt-0.5" /><span className="text-sm">{p}</span>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </div>
      </div>

      {/* Deep-dive — unique, tool-specific content (not shared boilerplate) */}
      <div className="bg-white py-12 px-4 border-t border-slate-100">
        <div className="max-w-6xl mx-auto">
          <div className="text-center mb-10">
            <h2 className=" text-3xl font-bold text-[#14130F] mb-3">{t("rotatePdf.diveTitle")}</h2>
            <p className=" text-slate-600">{t("rotatePdf.diveSubtitle")}</p>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {[
              [t("rotatePdf.dive1Title"), t("rotatePdf.dive1Desc")],
              [t("rotatePdf.dive2Title"), t("rotatePdf.dive2Desc")],
              [t("rotatePdf.dive3Title"), t("rotatePdf.dive3Desc")],
              [t("rotatePdf.dive4Title"), t("rotatePdf.dive4Desc")],
              [t("rotatePdf.dive5Title"), t("rotatePdf.dive5Desc")],
              [t("rotatePdf.dive6Title"), t("rotatePdf.dive6Desc")],
            ].map(([title, desc], i) => (
              <div key={i} className="bg-[#F7F5F0] rounded-2xl p-6 border border-slate-200">
                <h3 className=" text-lg font-bold text-[#14130F] mb-2">{title}</h3>
                <p className=" text-sm text-slate-600 leading-relaxed">{desc}</p>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* FAQ */}
      <div className="bg-[#F7F5F0] py-12 px-4">
        <div className="max-w-3xl mx-auto">
          <h2 className="text-2xl font-bold text-[#14130F] text-center mb-8">{t("rotatePdf.faqTitle")}</h2>
          <div className="space-y-3">
            {faqs.map((faq, i) => (
              <div key={i} className="bg-white border-2 border-slate-200 rounded-lg overflow-hidden">
                <button onClick={() => setOpenFaq(openFaq === i ? null : i)} className="w-full px-5 py-4 flex items-center justify-between text-left hover:bg-slate-50">
                  <span className="font-semibold text-[#14130F] pr-4">{faq.q}</span>
                  <ChevronDown className={`w-5 h-5 text-[#14130F] flex-shrink-0 transition-transform ${openFaq === i ? "rotate-180" : ""}`} />
                </button>
                {openFaq === i && <div className="px-5 pb-4 pt-1"><p className="text-slate-600 leading-relaxed">{faq.a}</p></div>}
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* SEO content */}
      <div className="bg-white py-12 px-4 border-t border-slate-200">
        <div className="max-w-4xl mx-auto prose prose-slate max-w-none">
          <h2 className="text-2xl font-bold text-[#14130F] mb-4">{t("rotatePdf.seoSectionTitle")}</h2>
          <p className="text-slate-700 mb-4">{t("rotatePdf.seoP1")}</p>
          <p className="text-slate-700 mb-4">{t("rotatePdf.seoP2")}</p>
          <h3 className="text-xl font-bold text-[#14130F] mb-3 mt-6">{t("rotatePdf.seoSubtitle")}</h3>
          <p className="text-slate-700">{t("rotatePdf.seoP3")}</p>
        </div>
      </div>

      {/* CTA */}
      <div className="bg-gradient-to-br from-[#14130F] to-[#14130F] py-12 px-4">
        <div className="max-w-3xl mx-auto text-center">
          <h2 className="text-3xl font-bold text-white mb-3">{t("rotatePdf.ctaTitle")}</h2>
          <p className="text-lg text-white/75 mb-6 max-w-2xl mx-auto">{t("rotatePdf.ctaSubtitle")}</p>
          <button
            onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })}
            className="inline-flex items-center gap-2 bg-white text-[#14130F] px-7 py-3 rounded-lg font-bold hover:bg-[#F7F5F0] transition-all shadow-xl"
          >
            <RotateCw className="w-5 h-5" /><span>{t("rotatePdf.ctaButton")}</span>
          </button>
        </div>
      </div>

      <RelatedTools look="home" current="rotate-pdf" />
      {PremiumGateModal}
      {BatchGateModal}
          </div>
    </Layout>
  )
}

export async function getStaticProps({ locale }) {
  return {
    props: { messages: getPageMessages(locale, ["rotatePdf"]) },
    revalidate: 86400,
  }
}
