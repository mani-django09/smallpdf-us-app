import { useKoreanCopy } from '../../lib/i18n'
import { openToolPreview } from '../../lib/previewSelection'
// pages/redact-pdf/index.js — Redact PDF landing page + upload.
// Picks a PDF, stores the File in memory, and routes to /redact-pdf/preview.

import { useState, useCallback } from "react"
import { useLocalizedRouter } from "../../lib/useLocalizedRouter"
import Layout from "../../components/Layout"
import SEOHead from "../../components/SEOHead"
import HeaderAd from "../../components/HeaderAd"
import RelatedTools from "../../components/RelatedTools"
import { useTranslations } from "../../lib/i18n"
import { getPageMessages } from '../../lib/i18nLoader'
import { useFileSizeGuard } from "../../hooks/useFileSizeGuard"
import {
  Upload, EyeOff, AlertCircle, CheckCircle2, Shield, Zap, Clock,
  ChevronDown, Lock, Sparkles, Gift,
} from "lucide-react"
import PlanLimitsNote from "../../components/PlanLimitsNote"

// In-memory store — the File object survives client-side nav to /preview within
// the same tab (no base64 / sessionStorage bloat for large PDFs).
export const redactPdfStore = { file: null, name: "", size: 0 }

const FEATURE_ICONS = [EyeOff, Shield, Sparkles, Lock, Zap, Gift]

export default function RedactPdf() {
  const ui = useKoreanCopy()
  const router = useLocalizedRouter()
  const { t } = useTranslations()
  const { checkFiles, PremiumGateModal } = useFileSizeGuard("redact-pdf")
  const [dragActive, setDragActive] = useState(false)
  const [error, setError] = useState("")
  const [isProcessing, setIsProcessing] = useState(false)
  const [openFaq, setOpenFaq] = useState(null)

  const validateFile = (f) => {
    if (!f.name.toLowerCase().endsWith(".pdf") && f.type !== "application/pdf") {
      return t("redactPdf.errorInvalidType")
    }
    if (f.size > 100 * 1024 * 1024) return t("redactPdf.errorMaxSize")
    return null
  }

  const handleFile = (f) => {
    setError("")
    const v = validateFile(f)
    if (v) { setError(v); return }
    if (!checkFiles([f])) return

    setIsProcessing(true)
    redactPdfStore.file = f
    redactPdfStore.name = f.name
    redactPdfStore.size = f.size
    openToolPreview(router, 'redact-pdf', redactPdfStore)
  }

  const handleDrag = useCallback((e) => {
    e.preventDefault(); e.stopPropagation()
    if (e.type === "dragenter" || e.type === "dragover") setDragActive(true)
    else if (e.type === "dragleave") setDragActive(false)
  }, [])

  const handleDrop = (e) => {
    e.preventDefault(); e.stopPropagation(); setDragActive(false)
    if (e.dataTransfer.files?.[0]) handleFile(e.dataTransfer.files[0])
  } // eslint-disable-line react-hooks/exhaustive-deps

  const features = [1, 2, 3, 4, 5, 6].map((n, i) => ({
    Icon: FEATURE_ICONS[i],
    title: t(`redactPdf.feature${n}Title`),
    desc: t(`redactPdf.feature${n}Desc`),
  }))
  const steps = [1, 2, 3].map((n) => ({ n, title: t(`redactPdf.step${n}Title`), desc: t(`redactPdf.step${n}Desc`) }))
  const faqs = [1, 2, 3, 4, 5].map((n) => ({ q: t(`redactPdf.faq${n}Q`), a: t(`redactPdf.faq${n}A`) }))
  const work = [1, 2, 3, 4].map((n) => t(`redactPdf.work${n}`))
  const personal = [1, 2, 3, 4].map((n) => t(`redactPdf.personal${n}`))

  const structuredData = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "WebApplication",
        "name": t("redactPdf.seoTitle"),
        "description": t("redactPdf.seoDescription"),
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
        "name": t("redactPdf.stepsTitle"),
        "step": steps.map((s) => ({ "@type": "HowToStep", "position": s.n, "name": s.title, "text": s.desc })),
      },
    ],
  }

  return (
    <Layout title={t("redactPdf.heroTitle")} description={t("redactPdf.heroSubtitle")}>
      <div data-homelook-wrap className="min-h-full bg-[#F7F5F0] text-[#14130F]" style={{ fontFamily: "'Sora','Instrument Sans',system-ui,sans-serif" }}>
      <SEOHead
        title={t("redactPdf.seoTitle")}
        description={t("redactPdf.seoDescription")}
        keywords={t("redactPdf.seoKeywords")}
        ogImage="/og-redact-pdf.jpg"
        structuredData={structuredData}
      />

      {/* Header Ad */}
      <div className="px-4 pt-5">
        <div className="max-w-4xl mx-auto"><HeaderAd /></div>
      </div>

      {/* Hero + Upload */}
      <div className="bg-gradient-to-br from-slate-100 via-[#F7F5F0] to-[#F7F5F0] py-10 px-4">
        <div className="max-w-4xl mx-auto">
          <div className="text-center mb-6">
            <h1 className="text-3xl md:text-4xl font-extrabold tracking-tight text-[#14130F] mb-3">{t("redactPdf.heroTitle")}</h1>
            <p className="text-base text-slate-600 max-w-2xl mx-auto">{t("redactPdf.heroSubtitle")}</p>
          </div>

          <div className="bg-white rounded-2xl shadow-xl p-6 border-2 border-slate-100">
            <div
              className={`relative border-2 border-dashed rounded-xl p-6 sm:p-10 text-center transition-all ${
 dragActive ? "border-slate-500 bg-[#F7F5F0]" : "border-slate-300 bg-[#F7F5F0] hover:border-slate-400 hover:bg-slate-100/60"
 } ${isProcessing ? "opacity-60 pointer-events-none" : ""}`}
              onDragEnter={handleDrag} onDragLeave={handleDrag} onDragOver={handleDrag} onDrop={handleDrop}
            >
              <input
                type="file" id="redact-upload" accept=".pdf,application/pdf" className="hidden" disabled={isProcessing}
                onChange={(e) => { if (e.target.files?.[0]) handleFile(e.target.files[0]); e.target.value = "" }}
              />
<PlanLimitsNote tool="redact-pdf" />
              {isProcessing ? (
                <div className="space-y-3 py-2">
                  <div className="w-16 h-16 mx-auto bg-gradient-to-br from-slate-700 to-[#14130F] rounded-xl flex items-center justify-center shadow-lg animate-pulse">
                    <EyeOff className="w-8 h-8 text-white" />
                  </div>
                  <p className="text-lg font-bold text-[#14130F]">{t("redactPdf.uploadLoading")}</p>
                </div>
              ) : (
                <>
                  <div className="w-12 h-12 sm:w-16 sm:h-16 mx-auto bg-gradient-to-br from-slate-700 to-[#14130F] rounded-xl flex items-center justify-center mb-3 sm:mb-4 shadow-lg">
                    <EyeOff className="w-8 h-8 text-white" />
                  </div>
                  <h2 className="text-xl font-bold text-[#14130F] mb-2">{t("redactPdf.dropTitle")}</h2>
                  <p className="text-sm text-slate-600 mb-4">{t("redactPdf.dropSubtitle")}</p>
                  <button
                    onClick={() => document.getElementById("redact-upload").click()}
                    className="inline-flex items-center gap-2 bg-gradient-to-r from-[#14130F] to-[#14130F] text-white px-6 py-3 rounded-lg font-bold hover:from-[#14130F] hover:to-black transition-all shadow-lg"
                  >
                    <Upload className="w-5 h-5" /><span>{t("redactPdf.chooseButton")}</span>
                  </button>
                  <div className="mt-4 flex items-center justify-center gap-4 text-xs text-slate-500">
                    <span className="flex items-center gap-1"><Shield className="w-3.5 h-3.5 text-[#0F8F4F]" /> {t("redactPdf.secure")}</span>
                    <span className="flex items-center gap-1"><Zap className="w-3.5 h-3.5 text-slate-600" /> {t("redactPdf.instant")}</span>
                    <span className="flex items-center gap-1"><Clock className="w-3.5 h-3.5 text-[#14130F]" /> {t("redactPdf.autoDeleted")}</span>
                  </div>
                </>
              )}
            </div>
            {error && (
              <div className="mt-4 bg-[#FFDCDC] border-2 border-[#D6293E]/30 rounded-lg p-3 flex items-start gap-2">
                <AlertCircle className="w-5 h-5 text-[#D6293E] flex-shrink-0 mt-0.5" />
                <p className="text-sm text-[#D6293E] font-medium">{ui(error, 'Request failed')}</p>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Features */}
      <div className="bg-white py-12 px-4">
        <div className="max-w-6xl mx-auto">
          <div className="text-center mb-10">
            <h2 className="text-2xl font-bold text-[#14130F] mb-2">{t("redactPdf.featuresTitle")}</h2>
            <p className="text-slate-600 max-w-2xl mx-auto">{t("redactPdf.featuresSubtitle")}</p>
          </div>
          <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-6">
            {features.map((f, i) => (
              <div key={i} className="bg-gradient-to-br from-white to-[#F7F5F0] rounded-xl p-5 border border-slate-200 hover:shadow-md transition-all">
                <div className="w-11 h-11 bg-[#14130F] rounded-lg flex items-center justify-center mb-3 shadow">
                  <f.Icon className="w-6 h-6 text-white" />
                </div>
                <h3 className="font-bold text-[#14130F] mb-2">{ui(f.title)}</h3>
                <p className="text-sm text-slate-600 leading-relaxed">{ui(f.desc)}</p>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* How it works */}
      <div className="bg-gradient-to-b from-[#F7F5F0] to-white py-12 px-4">
        <div className="max-w-5xl mx-auto">
          <div className="text-center mb-8">
            <h2 className="text-2xl font-bold text-[#14130F] mb-2">{t("redactPdf.stepsTitle")}</h2>
            <p className="text-slate-600">{t("redactPdf.stepsSubtitle")}</p>
          </div>
          <div className="grid md:grid-cols-3 gap-6">
            {steps.map((s) => (
              <div key={s.n} className="bg-white rounded-xl p-5 border-2 border-slate-200">
                <div className="w-12 h-12 bg-[#14130F] rounded-lg flex items-center justify-center mb-3 shadow-lg">
                  <span className="text-2xl font-bold text-white">{s.n}</span>
                </div>
                <h3 className="text-lg font-bold text-[#14130F] mb-1">{ui(s.title)}</h3>
                <p className="text-sm text-slate-600">{ui(s.desc)}</p>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Use cases */}
      <div className="bg-white py-12 px-4">
        <div className="max-w-6xl mx-auto">
          <div className="text-center mb-10">
            <h2 className="text-2xl font-bold text-[#14130F] mb-2">{t("redactPdf.useCasesTitle")}</h2>
            <p className="text-slate-600 max-w-2xl mx-auto">{t("redactPdf.useCasesSubtitle")}</p>
          </div>
          <div className="grid md:grid-cols-2 gap-6">
            <div className="bg-gradient-to-br from-[#F7F5F0] to-[#F7F5F0] rounded-xl p-6 border border-slate-200">
              <h3 className="text-xl font-bold text-[#14130F] mb-4">{t("redactPdf.useCaseWorkTitle")}</h3>
              <ul className="space-y-3">
                {work.map((w, i) => (
                  <li key={i} className="flex items-start gap-2 text-slate-700">
                    <CheckCircle2 className="w-5 h-5 text-slate-700 flex-shrink-0 mt-0.5" /><span className="text-sm">{w}</span>
                  </li>
                ))}
              </ul>
            </div>
            <div className="bg-gradient-to-br from-[#F7F5F0] to-[#F7F5F0] rounded-xl p-6 border border-slate-200">
              <h3 className="text-xl font-bold text-[#14130F] mb-4">{t("redactPdf.useCasePersonalTitle")}</h3>
              <ul className="space-y-3">
                {personal.map((p, i) => (
                  <li key={i} className="flex items-start gap-2 text-slate-700">
                    <CheckCircle2 className="w-5 h-5 text-slate-700 flex-shrink-0 mt-0.5" /><span className="text-sm">{p}</span>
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
            <h2 className=" text-3xl font-bold text-[#14130F] mb-3">{t("redactPdf.diveTitle")}</h2>
            <p className=" text-slate-600">{t("redactPdf.diveSubtitle")}</p>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {[
              [t("redactPdf.dive1Title"), t("redactPdf.dive1Desc")],
              [t("redactPdf.dive2Title"), t("redactPdf.dive2Desc")],
              [t("redactPdf.dive3Title"), t("redactPdf.dive3Desc")],
              [t("redactPdf.dive4Title"), t("redactPdf.dive4Desc")],
              [t("redactPdf.dive5Title"), t("redactPdf.dive5Desc")],
              [t("redactPdf.dive6Title"), t("redactPdf.dive6Desc")],
            ].map(([title, desc], i) => (
              <div key={i} className="bg-[#F7F5F0] rounded-2xl p-6 border border-slate-200">
                <h3 className=" text-lg font-bold text-[#14130F] mb-2">{ui(title)}</h3>
                <p className=" text-sm text-slate-600 leading-relaxed">{ui(desc)}</p>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* FAQ */}
      <div className="bg-[#F7F5F0] py-12 px-4">
        <div className="max-w-3xl mx-auto">
          <h2 className="text-2xl font-bold text-[#14130F] text-center mb-8">{t("redactPdf.faqTitle")}</h2>
          <div className="space-y-3">
            {faqs.map((faq, i) => (
              <div key={i} className="bg-white border-2 border-slate-200 rounded-lg overflow-hidden">
                <button onClick={() => setOpenFaq(openFaq === i ? null : i)} className="w-full px-5 py-4 flex items-center justify-between text-left hover:bg-slate-50">
                  <span className="font-semibold text-[#14130F] pr-4">{ui(faq.q)}</span>
                  <ChevronDown className={`w-5 h-5 text-slate-700 flex-shrink-0 transition-transform ${openFaq === i ? "rotate-180" : ""}`} />
                </button>
                {openFaq === i && <div className="px-5 pb-4 pt-1"><p className="text-slate-600 leading-relaxed">{ui(faq.a)}</p></div>}
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* SEO content */}
      <div className="bg-white py-12 px-4 border-t border-slate-200">
        <div className="max-w-4xl mx-auto prose prose-slate max-w-none">
          <h2 className="text-2xl font-bold text-[#14130F] mb-4">{t("redactPdf.seoSectionTitle")}</h2>
          <p className="text-slate-700 mb-4">{t("redactPdf.seoP1")}</p>
          <p className="text-slate-700 mb-4">{t("redactPdf.seoP2")}</p>
          <h3 className="text-xl font-bold text-[#14130F] mb-3 mt-6">{t("redactPdf.seoSubtitle")}</h3>
          <p className="text-slate-700">{t("redactPdf.seoP3")}</p>
        </div>
      </div>

      {/* CTA */}
      <div className="bg-gradient-to-br from-[#14130F] to-[#14130F] py-12 px-4">
        <div className="max-w-3xl mx-auto text-center">
          <h2 className="text-3xl font-bold text-white mb-3">{t("redactPdf.ctaTitle")}</h2>
          <p className="text-lg text-slate-300 mb-6 max-w-2xl mx-auto">{t("redactPdf.ctaSubtitle")}</p>
          <button
            onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })}
            className="inline-flex items-center gap-2 bg-white text-[#14130F] px-7 py-3 rounded-lg font-bold hover:bg-slate-100 transition-all shadow-xl"
          >
            <EyeOff className="w-5 h-5" /><span>{t("redactPdf.ctaButton")}</span>
          </button>
        </div>
      </div>

      <RelatedTools look="home" current="redact-pdf" />
      {PremiumGateModal}
          </div>
    </Layout>
  )
}

export async function getStaticProps({ locale }) {
  return {
    props: { messages: getPageMessages(locale, ["redactPdf"]) },
    revalidate: 86400,
  }
}
