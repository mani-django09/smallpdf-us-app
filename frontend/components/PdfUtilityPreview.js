import { useKoreanCopy } from '../lib/i18n'
import NextImage from 'next/image'
import OrganizePages from './OrganizePages'
import PdfUtilityOptions from './PdfUtilityOptions'
import { pdfUtilities } from '../lib/pdfUtility'
import ToolProgress from './ToolProgress'
import { useState, useEffect, useRef } from "react"
import { useLocalizedRouter } from "../lib/useLocalizedRouter"
import Layout from "./Layout"
import SEOHead from "./SEOHead"
import HeaderAd from "./HeaderAd"
import PromoBanner from "./PromoBanner"
import PrivacyNotice from "./PrivacyNotice"
import { useTranslations } from "../lib/i18n"
import { getApiUrl } from "../lib/getApiUrl"
import { usePdfThumbnail } from "../hooks/usePdfThumbnail"
import useDailyLimit from '../hooks/useDailyLimit'
import {
  RotateCw, RotateCcw, ArrowLeft, FileText, Play,
} from "lucide-react"
import { stashFiles } from '../lib/fileStash'
import { goToDownload } from "../lib/fullPageNav"
import { postWithProgress } from "../lib/postWithProgress"

export default function PdfUtilityPreview({ tool }) {
  const ui = useKoreanCopy()
  const { ns, store, Icon, resultKey } = pdfUtilities[tool]
  const router = useLocalizedRouter()
  const { handleDailyLimitError, DailyLimitGate } = useDailyLimit()
  const { t } = useTranslations()
  const tr = (key, params) => t(ns + "." + key, params)
  const { ready: pdfReady, generateThumbnail } = usePdfThumbnail()

  const [meta, setMeta] = useState(null)        // { name, size }
  const [thumb, setThumb] = useState(null)
  const [pageCount, setPageCount] = useState(0)
  const [rotation, setRotation] = useState(0)
  const organizing = tool === "organize-pdf"
  const rotating = tool === "rotate-pdf"
  const text = tool === "pdf-to-text"
  const [options, setOptions] = useState(text ? { labels: false } : {
    position: "bottom-center", start: "1", format: "number", skip: false,
  })
  const [processing, setProcessing] = useState(false)
  const [readyUrl, setReadyUrl] = useState("")
  const inFlight = useRef(false)
  const [progress, setProgress] = useState(0)
  const [error, setError] = useState("")

  const routerRef = useRef(router)
  useEffect(() => { routerRef.current = router })

  useEffect(() => {
    if (store.file) {
      setMeta({ name: store.name, size: store.size })
    } else {
      routerRef.current.push("/" + tool)
    }
  }, [store.file, store.name, store.size, tool])

  // Thumbnail once PDF.js ready.
  useEffect(() => {
    let cancelled = false
    if (!organizing && store.file && pdfReady) {
      ;(async () => {
        const { thumbnail, pageCount } = await generateThumbnail(store.file, 0.9)
        if (!cancelled) { setThumb(thumbnail); setPageCount(pageCount) }
      })()
    }
    return () => { cancelled = true }
  }, [organizing, pdfReady, generateThumbnail, store.file])

  const rotateLeft = () => setRotation((r) => (r + 270) % 360)
  const rotateRight = () => setRotation((r) => (r + 90) % 360)
  const flip = () => setRotation((r) => (r + 180) % 360)

  const handleProcess = async (plans, rewarded = false) => {
    if (!store.file || inFlight.current) return
    if (rotating && rotation === 0) { setError(tr("errorPickRotation")); return }
    if (tool === "add-page-numbers" && !/^[1-9]\d{0,5}$/.test(options.start)) {
      setError(tr("invalidStart")); return
    }
    inFlight.current = true
    setProcessing(true); setError(""); setProgress(0)

    try {
      const fd = new FormData()
      const files = store.files?.length ? store.files : [store.file]
      const multi = files.length > 1
      files.forEach((f) => fd.append(multi ? "files" : "file", f, f.name))
      if (organizing) fd.append("plans", JSON.stringify(plans))
      else if (rotating) fd.append("angle", String(rotation))
      else Object.entries(options).forEach(([key, value]) => fd.append(key, String(value)))

      const resp = await postWithProgress(`${getApiUrl()}/api/${tool}${multi ? "-batch" : ""}`, { method: "POST", body: fd }, setProgress)
      const data = await resp.json()
      if (handleDailyLimitError(resp.status, data, () => handleProcess(plans, true))) {
        inFlight.current = false
        setProcessing(false); setProgress(0); return
      }
      if (!resp.ok || !data.success) {
        // Server sends codes (English text is only a fallback) → localized message.
        if (data.error === "PASSWORD_PROTECTED") throw new Error(t("toolErrors.passwordProtected", { name: data.fileName || store.name }))
        if (data.error === "CORRUPT_PDF") throw new Error(t("toolErrors.corrupt", { name: data.fileName || store.name }))
        if (data.error === "NO_TEXT") throw new Error(tr("noText", { name: data.fileName }))
        if (data.error === "NO_PAGES") throw new Error(tr("noPages"))
        throw new Error(tr("errorGeneric"))
      }

      setProgress(100)
      const absoluteUrl = data.downloadUrl.startsWith("http") ? data.downloadUrl : `${getApiUrl()}${data.downloadUrl}`
      const previewKey = multi ? null : 'compare:' + data.downloadUrl
      if (previewKey) await stashFiles(previewKey, files)
      sessionStorage.setItem(resultKey, JSON.stringify({
        previewKey,
        guestDeleteToken: data.guestDeleteToken,
        downloadUrl: absoluteUrl, convertedName: data.convertedName, fileCount: data.fileCount || 1, pageCount: data.pageCount || pageCount, angle: rotation, emptyPages: data.emptyPages,
      }))
      // After a rewarded retry leave the ad document entirely. The result
      // reference survives a reload without another upload or quota charge.
      await goToDownload(router, "/" + tool + "/download", {
        freshPage: rewarded,
        onReady: setReadyUrl,
      })
    } catch (e) {
      inFlight.current = false
      setError(e.message || tr("errorGeneric"))
      setProcessing(false); setProgress(0)
    }
  }

  if (!meta) {
    return (
      <Layout>
      <div data-homelook-wrap className="min-h-full bg-[#F7F5F0] text-[#14130F]" style={{ fontFamily: "'Sora','Instrument Sans',system-ui,sans-serif" }}>
        <SEOHead title={tr("preview.pageTitle")} description={tr("heroSubtitle")} noIndex={true} />
        <div className="min-h-screen flex items-center justify-center bg-[#F7F5F0]">
          <div className="w-10 h-10 border-3 border-slate-200 border-t-indigo-600 rounded-full animate-spin" />
        </div>
            </div>
    </Layout>
    )
  }

  return (
    <Layout title={tr("preview.pageTitle")} description={tr("heroSubtitle")}>
      <div data-homelook-wrap className="min-h-full bg-[#F7F5F0] text-[#14130F]" style={{ fontFamily: "'Sora','Instrument Sans',system-ui,sans-serif" }}>
      <SEOHead title={tr("preview.pageTitle")} description={tr("heroSubtitle")} noIndex={true} />

      {/* Header */}
      <div className="bg-[#F7F5F0] border-b border-slate-200">
        <div className="max-w-5xl mx-auto px-4 py-5">
          <button onClick={() => router.push("/" + tool)} className="mb-3 flex items-center gap-1.5 text-slate-600 hover:text-[#14130F] text-xs font-medium">
            <ArrowLeft className="w-3.5 h-3.5" /><span>{tr("preview.changeFile")}</span>
          </button>
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 bg-white border border-slate-200 rounded-lg flex items-center justify-center"><Icon className="w-5 h-5 text-[#14130F]" /></div>
            <div>
              <h1 className="text-lg sm:text-xl font-extrabold tracking-tight text-[#14130F]">{tr("preview.heading")}</h1>
              <p className="text-xs text-slate-600">{tr("preview.subheading")}</p>
            </div>
          </div>
        </div>
      </div>

      <div className="bg-[#F7F5F0] px-4 pt-5"><div className="max-w-5xl mx-auto"><HeaderAd /></div></div>

      <div className="bg-[#F7F5F0] min-h-screen py-6 px-4">
        <div className="max-w-5xl mx-auto grid grid-cols-1 lg:grid-cols-10 gap-5">
          {/* Main */}
          <div className={organizing ? "lg:col-span-10 min-w-0" : "lg:col-span-6"}>
            <div className="bg-white rounded-xl shadow-sm border border-slate-200 p-3 sm:p-5">
              {organizing && <div hidden={processing}>
                <OrganizePages files={store.files} onSave={handleProcess} />
                {error && <p role="alert" className="mt-3 text-red-700">{error}</p>}
              </div>}
              {!processing ? organizing ? null : (
                <div className="grid sm:grid-cols-2 gap-6 items-center">
                  {/* Preview */}
                  <div className="flex flex-col items-center">
                    <div className="w-full aspect-[3/4] max-w-xs bg-slate-100 rounded-xl border border-slate-200 flex items-center justify-center overflow-hidden">
                      {thumb ? (
                        <NextImage unoptimized width={0} height={0} src={thumb} alt={ui("preview")} className="w-auto h-auto max-h-full max-w-full shadow-md transition-transform duration-300" style={{ transform: `rotate(${rotation}deg)` }} />
                      ) : (
                        <div className="text-slate-400 flex flex-col items-center gap-2"><FileText className="w-10 h-10" /><span className="text-xs">{tr("loadingPreview")}</span></div>
                      )}
                    </div>
                    <p className="text-xs text-slate-500 mt-2 truncate max-w-xs">
                      {meta.name}{store.files?.length > 1 && ` +${store.files.length - 1}`}{pageCount > 0 && ` · ${pageCount} ${pageCount > 1 ? tr("pagesWord") : tr("pageWord")}`}
                    </p>
                  </div>
                  {/* Controls */}
                  <div>
                    {rotating ? <>
                    <h3 className="font-bold text-[#14130F] mb-1">{tr("chooseRotation")}</h3>
                    <p className="text-sm text-slate-500 mb-4">{tr("appliesAllPages", { deg: rotation })}</p>
                    <div className="flex items-center gap-3 mb-5">
                      <button onClick={rotateLeft} className="flex-1 flex items-center justify-center gap-2 bg-slate-100 hover:bg-slate-200 text-slate-800 py-3 rounded-lg font-semibold"><RotateCcw className="w-5 h-5" /> {tr("left")}</button>
                      <button onClick={flip} className="flex-1 bg-slate-100 hover:bg-slate-200 text-slate-800 py-3 rounded-lg font-semibold">180°</button>
                      <button onClick={rotateRight} className="flex-1 flex items-center justify-center gap-2 bg-slate-100 hover:bg-slate-200 text-slate-800 py-3 rounded-lg font-semibold"><RotateCw className="w-5 h-5" /> {tr("right")}</button>
                    </div>
                    </> : <PdfUtilityOptions text={text} options={options} onChange={setOptions} pages={pageCount} />}
                    <button onClick={handleProcess} className="w-full bg-gradient-to-r from-[#14130F] to-[#14130F] text-white py-3.5 rounded-xl font-bold hover:from-[#2B5BFF] hover:to-[#2B5BFF] transition-all shadow-lg flex items-center justify-center gap-2">
                      <Play className="w-4 h-4" /> {tr(rotating ? "rotateButton" : "action")}
                    </button>
                    {error && <p className="mt-3 text-sm text-[#D6293E] font-medium">{ui(error, 'Request failed')}</p>}
                    {text && <button onClick={() => router.push("/ocr-pdf")} className="mt-4 text-sm underline">{tr("ocr")}</button>}
                  </div>
                </div>
              ) : (
                <div className="py-8 text-center">
                  {!readyUrl && <div className="w-14 h-14 mx-auto mb-4 border-4 border-slate-200 border-t-indigo-600 rounded-full animate-spin" />}
                  <ToolProgress progress={progress} />
                  {readyUrl && <a href={readyUrl} className="inline-flex rounded-xl bg-[#14130F] px-5 py-3 font-bold text-white">
                    {tr(store.files?.length > 1 && !rotating ? "download.zip" : "download.downloadBtn")}
                  </a>}
                </div>
              )}
            </div>
            {!processing && <PrivacyNotice className="mt-4" />}
          </div>

          {/* Sidebar */}
          <div hidden={organizing} className="lg:col-span-4 space-y-4">
            <div className="hidden lg:block bg-white rounded-xl p-3 shadow-sm border border-slate-200">
              <PromoBanner slot={0} />
            </div>

            <div className="hidden lg:block bg-white rounded-xl p-3 shadow-sm border border-slate-200">
              <PromoBanner slot={1} />
            </div>

          </div>
        </div>
      </div>
      {DailyLimitGate}
          </div>
    </Layout>
  )
}
