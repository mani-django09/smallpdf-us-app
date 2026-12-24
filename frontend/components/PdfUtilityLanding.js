import { useKoreanCopy } from '../lib/i18n'
import { openToolPreview } from '../lib/previewSelection'
import { pdfUtilities } from '../lib/pdfUtility'
import { useState, useCallback } from "react"
import { useLocalizedRouter } from "../lib/useLocalizedRouter"
import Layout from "./Layout"
import SEOHead from "./SEOHead"
import HeaderAd from "./HeaderAd"
import RelatedTools from "./RelatedTools"
import { useTranslations } from "../lib/i18n"
import { useFileSizeGuard } from "../hooks/useFileSizeGuard"
import { useBatchGuard } from "../hooks/useBatchGuard"
import {
  Upload, RotateCw, AlertCircle, CheckCircle2, Shield, Zap, Clock,
  ChevronDown, Eye, Sparkles, MonitorSmartphone, Gift,
} from "lucide-react"


export default function PdfUtilityLanding({ tool }) {
  const ui = useKoreanCopy()
  const { ns, store, Icon } = pdfUtilities[tool]
  const router = useLocalizedRouter()
  const { t } = useTranslations()
  const tr = (key, params) => t(ns + "." + key, params)
  const { checkFiles, PremiumGateModal } = useFileSizeGuard(tool)
  const { checkBatch, BatchGateModal } = useBatchGuard(tool)
  const [dragActive, setDragActive] = useState(false)
  const [error, setError] = useState("")
  const [isProcessing, setIsProcessing] = useState(false)
  const [openFaq, setOpenFaq] = useState(null)

  const validateFile = (f) => {
    if (!f.name.toLowerCase().endsWith(".pdf") && f.type !== "application/pdf") {
      return tr("errorInvalidType")
    }
    if (f.size > 100 * 1024 * 1024) return tr("errorMaxSize")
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
    store.files = arr
    store.file = arr[0]
    store.name = arr[0].name
    store.size = arr.reduce((n, f) => n + f.size, 0)
    openToolPreview(router, tool, store)
  }


  const handleDrag = useCallback((e) => {
    e.preventDefault(); e.stopPropagation()
    if (e.type === "dragenter" || e.type === "dragover") setDragActive(true)
    else if (e.type === "dragleave") setDragActive(false)
  }, [])

  const handleDrop = (e) => {
    e.preventDefault(); e.stopPropagation(); setDragActive(false)
    if (e.dataTransfer.files?.length) handleFiles(e.dataTransfer.files)
  }

  const FEATURE_ICONS = [Icon, Sparkles, MonitorSmartphone, Shield, Eye, Gift]
  const features = [1, 2, 3, 4, 5, 6].map((n, i) => ({
    Icon: FEATURE_ICONS[i],
    title: tr(`feature${n}Title`),
    desc: tr(`feature${n}Desc`),
  }))
  const steps = [1, 2, 3].map((n) => ({ n, title: tr(`step${n}Title`), desc: tr(`step${n}Desc`) }))
  const faqs = [1, 2, 3, 4, 5].map((n) => ({ q: tr(`faq${n}Q`), a: tr(`faq${n}A`) }))
  const work = [1, 2, 3, 4].map((n) => tr(`work${n}`))
  const personal = [1, 2, 3, 4].map((n) => tr(`personal${n}`))

  const structuredData = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "WebApplication",
        "name": tr("seoTitle"),
        "description": tr("seoDescription"),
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
        "name": tr("stepsTitle"),
        "step": steps.map((s) => ({ "@type": "HowToStep", "position": s.n, "name": s.title, "text": s.desc })),
      },
    ],
  }

  return (
    <Layout title={tr("heroTitle")} description={tr("heroSubtitle")}>
      <div data-homelook-wrap className="min-h-full bg-[#F7F5F0] text-[#14130F]" style={{ fontFamily: "'Sora','Instrument Sans',system-ui,sans-serif" }}>
      <SEOHead
        title={tr("seoTitle")}
        description={tr("seoDescription")}
        keywords={tr("seoKeywords")}
        ogImage={tool === "rotate-pdf" ? "/og-rotate-pdf.jpg" : undefined}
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
            <h1 className="text-3xl md:text-4xl font-extrabold tracking-tight text-[#14130F] mb-3">{tr("heroTitle")}{tool === "organize-pdf" && <span className="text-[#2B5BFF]"> {tr("heroOnlineFree")}</span>}</h1>
            <p className="text-base text-slate-600 max-w-2xl mx-auto">{tr("heroSubtitle")}</p>
          </div>

          <div className="bg-white rounded-2xl shadow-xl p-6 border-2 border-slate-100">
            <div
              className={`relative border-2 border-dashed rounded-xl p-6 sm:p-10 text-center transition-all ${
 dragActive ? "border-[#14130F] bg-[#F7F5F0]" : "border-slate-300 bg-[#F7F5F0] hover:border-[#14130F] hover:bg-[#F7F5F0]"
 } ${isProcessing ? "opacity-60 pointer-events-none" : ""}`}
              onDragEnter={handleDrag} onDragLeave={handleDrag} onDragOver={handleDrag} onDrop={handleDrop}
            >
              <input
                type="file" id="pdf-utility-upload" accept=".pdf,application/pdf" className="hidden" disabled={isProcessing}
                multiple onChange={(e) => { if (e.target.files?.length) handleFiles(e.target.files); e.target.value = "" }}
              />
              {isProcessing ? (
                <div className="space-y-3 py-2">
                  <div className="w-16 h-16 mx-auto bg-gradient-to-br from-[#14130F] to-[#14130F] rounded-xl flex items-center justify-center shadow-lg animate-pulse">
                    <RotateCw className="w-8 h-8 text-white animate-spin" />
                  </div>
                  <p className="text-lg font-bold text-[#14130F]">{tr("uploadLoading")}</p>
                </div>
              ) : (
                <>
                  <div className="w-12 h-12 sm:w-16 sm:h-16 mx-auto bg-gradient-to-br from-[#14130F] to-[#14130F] rounded-xl flex items-center justify-center mb-3 sm:mb-4 shadow-lg">
                    <Icon className="w-8 h-8 text-white" />
                  </div>
                  <h2 className="text-xl font-bold text-[#14130F] mb-2">{tr("dropTitle")}</h2>
                  <p className="text-sm text-slate-600 mb-4">{tr("dropSubtitle")}</p>
                  <button
                    onClick={() => document.getElementById("pdf-utility-upload").click()}
                    className="inline-flex items-center gap-2 bg-gradient-to-r from-[#14130F] to-[#14130F] text-white px-6 py-3 rounded-lg font-bold hover:from-[#2B5BFF] hover:to-[#2B5BFF] transition-all shadow-lg"
                  >
                    <Upload className="w-5 h-5" /><span>{tr("chooseButton")}</span>
                  </button>
                  <div className="mt-4 flex items-center justify-center gap-4 text-xs text-slate-500">
                    <span className="flex items-center gap-1"><Shield className="w-3.5 h-3.5 text-[#0F8F4F]" /> {tr("secure")}</span>
                    <span className="flex items-center gap-1"><Zap className="w-3.5 h-3.5 text-[#14130F]" /> {tr("instant")}</span>
                    <span className="flex items-center gap-1"><Clock className="w-3.5 h-3.5 text-[#14130F]" /> {tr("autoDeleted")}</span>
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
            <h2 className="text-2xl font-bold text-[#14130F] mb-2">{tr("featuresTitle")}</h2>
            <p className="text-slate-600 max-w-2xl mx-auto">{tr("featuresSubtitle")}</p>
          </div>
          <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-6">
            {features.map((f, i) => (
              <div key={i} className="bg-gradient-to-br from-white to-[#F7F5F0] rounded-xl p-5 border border-[#14130F]/15 hover:shadow-md transition-all">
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
            <h2 className="text-2xl font-bold text-[#14130F] mb-2">{tr("stepsTitle")}</h2>
            <p className="text-slate-600">{tr("stepsSubtitle")}</p>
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
            <h2 className="text-2xl font-bold text-[#14130F] mb-2">{tr("useCasesTitle")}</h2>
            <p className="text-slate-600 max-w-2xl mx-auto">{tr("useCasesSubtitle")}</p>
          </div>
          <div className="grid md:grid-cols-2 gap-6">
            <div className="bg-gradient-to-br from-[#F7F5F0] to-[#F7F5F0] rounded-xl p-6 border border-[#14130F]/15">
              <h3 className="text-xl font-bold text-[#14130F] mb-4">{tr("useCaseWorkTitle")}</h3>
              <ul className="space-y-3">
                {work.map((w, i) => (
                  <li key={i} className="flex items-start gap-2 text-slate-700">
                    <CheckCircle2 className="w-5 h-5 text-[#14130F] flex-shrink-0 mt-0.5" /><span className="text-sm">{w}</span>
                  </li>
                ))}
              </ul>
            </div>
            <div className="bg-gradient-to-br from-[#F7F5F0] to-[#F7F5F0] rounded-xl p-6 border border-[#14130F]/15">
              <h3 className="text-xl font-bold text-[#14130F] mb-4">{tr("useCasePersonalTitle")}</h3>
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
            <h2 className=" text-3xl font-bold text-[#14130F] mb-3">{tr("diveTitle")}</h2>
            <p className=" text-slate-600">{tr("diveSubtitle")}</p>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {[
              [tr("dive1Title"), tr("dive1Desc")],
              [tr("dive2Title"), tr("dive2Desc")],
              [tr("dive3Title"), tr("dive3Desc")],
              [tr("dive4Title"), tr("dive4Desc")],
              [tr("dive5Title"), tr("dive5Desc")],
              [tr("dive6Title"), tr("dive6Desc")],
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
          <h2 className="text-2xl font-bold text-[#14130F] text-center mb-8">{tr("faqTitle")}</h2>
          <div className="space-y-3">
            {faqs.map((faq, i) => (
              <div key={i} className="bg-white border-2 border-slate-200 rounded-lg overflow-hidden">
                <button aria-expanded={openFaq === i} onClick={() => setOpenFaq(openFaq === i ? null : i)} className="w-full px-5 py-4 flex items-center justify-between text-left hover:bg-slate-50">
                  <span className="font-semibold text-[#14130F] pr-4">{ui(faq.q)}</span>
                  <ChevronDown className={`w-5 h-5 text-[#14130F] flex-shrink-0 transition-transform ${openFaq === i ? "rotate-180" : ""}`} />
                </button>
                <div hidden={openFaq !== i} className="px-5 pb-4 pt-1"><p className="text-slate-600 leading-relaxed">{ui(faq.a)}</p></div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* SEO content */}
      <div className="bg-white py-12 px-4 border-t border-slate-200">
        <div className="max-w-4xl mx-auto prose prose-slate max-w-none">
          <h2 className="text-2xl font-bold text-[#14130F] mb-4">{tr("seoSectionTitle")}</h2>
          <p className="text-slate-700 mb-4">{tr("seoP1")}</p>
          {tool === "organize-pdf" && (
            <div aria-hidden="true" dir="ltr" className="my-6 flex items-center justify-center gap-1 sm:gap-3 rounded-2xl bg-[#F7F5F0] py-6">
              {[1, 2, 3, 4, null, 4, 1, 3].map((n, i) => n === null
                ? <span key={i} className="text-xl">→</span>
                : <span key={i} className={`grid h-10 w-7 sm:h-16 sm:w-12 place-items-center rounded-md border font-bold shadow-sm ${
                    n === 2 ? "border-red-200 bg-red-50 text-red-700 line-through" :
                    n === 4 ? "border-blue-600 bg-[#2B5BFF] text-white" : "border-slate-200 bg-white"
                  }`}><span className={i === 2 ? "-rotate-90" : ""}>{n}</span></span>)}
            </div>
          )}
          <p className="text-slate-700 mb-4">{tr("seoP2")}</p>
          <h3 className="text-xl font-bold text-[#14130F] mb-3 mt-6">{tr("seoSubtitle")}</h3>
          <p className="text-slate-700">{tr("seoP3")}</p>
        </div>
      </div>

      {/* CTA */}
      <div className="bg-gradient-to-br from-[#14130F] to-[#14130F] py-12 px-4">
        <div className="max-w-3xl mx-auto text-center">
          <h2 className="text-3xl font-bold text-white mb-3">{tr("ctaTitle")}</h2>
          <p className="text-lg text-white/75 mb-6 max-w-2xl mx-auto">{tr("ctaSubtitle")}</p>
          <button
            onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })}
            className="inline-flex items-center gap-2 bg-white text-[#14130F] px-7 py-3 rounded-lg font-bold hover:bg-[#F7F5F0] transition-all shadow-xl"
          >
            <Icon className="w-5 h-5" /><span>{tr("ctaButton")}</span>
          </button>
        </div>
      </div>

      <RelatedTools look="home" current={tool} />
      {PremiumGateModal}
      {BatchGateModal}
          </div>
    </Layout>
  )
}
