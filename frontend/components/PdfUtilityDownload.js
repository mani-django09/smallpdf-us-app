import { useKoreanCopy } from '../lib/i18n'
import useOutput, { PREVIEW } from '../hooks/useOutput'
import { pdfUtilities } from '../lib/pdfUtility'
import { useState, useEffect, useRef } from "react"
import { useLocalizedRouter } from "../lib/useLocalizedRouter"
import Layout from "./Layout"
import ContinueWith from "./ContinueWith"
import SEOHead from "./SEOHead"
import HeaderAd from "./HeaderAd"
import PromoBanner from "./PromoBanner"
import SidebarAd from "./SidebarAd"
import RelatedTools from "./RelatedTools"
import PrivacyNotice from "./PrivacyNotice"
import ResultTools from "./ResultTools"
import UpgradeUpsell from "./UpgradeUpsell"
import { useTranslations } from "../lib/i18n"
import { Download, CheckCircle, RefreshCw, Printer, RotateCcw } from "lucide-react"
import { printBlob, printFile } from "../lib/fileActions"

export default function PdfUtilityDownload({ tool }) {
  const ui = useKoreanCopy()
  const { ns, resultKey } = pdfUtilities[tool]
  const router = useLocalizedRouter()
  const { t } = useTranslations()
  const tr = (key, params) => t(ns + "." + key, params)
  const text = tool === "pdf-to-text"
  const [result, setResult] = useState(null)
  const [downloading, setDownloading] = useState(false)
  const [printing, setPrinting] = useState(false)
  const output = useOutput()
  const [downloadedBlob, setDownloadedBlob] = useState(null)
  const [done, setDone] = useState(false)
  const [error, setError] = useState("")

  const routerRef = useRef(router)
  useEffect(() => { routerRef.current = router })

  useEffect(() => {
    const raw = sessionStorage.getItem(resultKey)
    if (raw) {
      try { setResult(JSON.parse(raw)) } catch { routerRef.current.push("/" + tool) }
    } else {
      routerRef.current.push("/" + tool)
    }
  }, [resultKey, tool])

  const handleDownload = async (mode) => {
    if (!result) return
    setDownloading(true); setError("")
    try {
      const resp = await output.read(result.downloadUrl)
      if (!resp.ok) throw new Error(ui("Download failed"))
      const blob = await resp.blob()
      setDownloadedBlob(blob)
      const url = window.URL.createObjectURL(blob)
      const a = document.createElement("a")
      a.href = url
      a.download = result.convertedName || (text ? "document.txt" : "document.pdf")
      if (output.prepare(a, mode)) return { name: a.download }
      document.body.appendChild(a); a.click(); a.remove()
      window.URL.revokeObjectURL(url)
      setDone(true); setTimeout(() => setDone(false), 3000)
    } catch (e) {
      setError(tr("errorDownloadFailed"))
    } finally {
      setDownloading(false)
    }
  }

  const handlePrint = async () => {
    setPrinting(true)
    try {
      if (downloadedBlob) { printBlob(downloadedBlob) }
      else if (result?.downloadUrl) { await printFile(result.downloadUrl) }
    } catch (err) { console.error("Print error:", err) }
    finally { setPrinting(false) }
  }

  const handleReset = () => {
    if (window.confirm(t("fileActions.deleteConfirm"))) clearResult()
  }

  const clearResult = () => {
    sessionStorage.removeItem(resultKey)
    router.push("/" + tool)
  }

  if (!result) {
    return (
      <Layout>
      <div data-homelook-wrap className="min-h-full bg-[#F7F5F0] text-[#14130F]" style={{ fontFamily: "'Sora','Instrument Sans',system-ui,sans-serif" }}>
        <SEOHead title={tr("download.pageTitle")} description={tr("download.subheading")} noIndex={true} />
        <div className="min-h-screen flex items-center justify-center bg-[#F7F5F0]">
          <div className="w-10 h-10 border-3 border-slate-200 border-t-indigo-600 rounded-full animate-spin" />
        </div>
            </div>
    </Layout>
    )
  }

  return (
    <Layout title={tr("download.pageTitle")} description={tr("download.subheading")}>
      <div data-homelook-wrap className="min-h-full bg-[#F7F5F0] text-[#14130F]" style={{ fontFamily: "'Sora','Instrument Sans',system-ui,sans-serif" }}>
      <SEOHead title={tr("download.pageTitle")} description={tr("download.subheading")} noIndex={true} />


      <div className="bg-white py-4 px-4 border-b border-slate-200">
        <div className="max-w-6xl mx-auto">
                    <div className="flex justify-center"><HeaderAd /></div>
        </div>
      </div>

      <div className="bg-[#F7F5F0] min-h-screen py-10 px-4">
        <div className="max-w-5xl mx-auto grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">
          <div className="lg:col-span-2 bg-white rounded-2xl shadow-sm border border-slate-200 overflow-hidden">
            <div className="p-6 text-center bg-[#F7F5F0] border-b border-slate-200">
              <div className="w-14 h-14 mx-auto bg-white border border-slate-200 rounded-full flex items-center justify-center mb-3">
                <CheckCircle className="w-8 h-8 text-[#14130F]" />
              </div>
              <h1 className="text-2xl font-extrabold tracking-tight text-[#14130F]">{tr("download.heading")}</h1>
              <p className="text-slate-600 text-sm mt-1">{tr("download.subheading")}</p>
            </div>

            <div className="p-6 sm:p-8">
              <button
                onClick={handleDownload}
                disabled={downloading}
                className="w-full bg-gradient-to-r from-[#14130F] to-[#14130F] text-white py-4 px-6 rounded-full font-semibold text-base hover:from-[#2B5BFF] hover:to-[#2B5BFF] transition-all shadow-lg disabled:opacity-60 flex items-center justify-center gap-3"
              >
                {downloading
                  ? (<><div className="w-5 h-5 border-2 border-white/30 border-t-white rounded-full animate-spin" /><span>{tr("download.preparingDownload")}</span></>)
                  : done
                  ? (<><CheckCircle className="w-5 h-5" /><span>{tr("download.downloadedSuccess")}</span></>)
                  : (<><Download className="w-5 h-5" /><span>{result.fileCount > 1 && tool !== "rotate-pdf" ? tr("download.zip") : tr("download.downloadBtn")}</span></>)}
              </button>

              {error && <p className="mt-3 text-sm text-[#D6293E] font-medium text-center">{ui(error, 'Request failed')}</p>}

              {text && result.emptyPages > 0 && <p className="my-3 text-sm text-amber-800">{tr("empty", { count: result.emptyPages })} <button className="underline" onClick={() => router.push("/ocr-pdf")}>{tr("ocr")}</button></p>}
              <PrivacyNotice className="mt-4" result={result} onDeleted={clearResult} />
              <ResultTools output={output} busy={!!downloading} prepare={() => handleDownload(PREVIEW)} current={tool} blob={downloadedBlob} previewKey={result.previewKey} />

              {/* Upgrade upsell — free users only */}
              <UpgradeUpsell className="mt-4" />

              {/* Stats */}
              <div className="grid grid-cols-3 gap-3 mt-6">
                <div className="text-center p-4 bg-[#F7F5F0] rounded-xl border border-slate-100">
                  <div className="text-2xl font-bold text-[#14130F]">{result.pageCount || "-"}</div>
                  <div className="text-xs text-slate-500 mt-1">{tr("download.pagesLabel")}</div>
                </div>
                <div className="text-center p-4 bg-[#F7F5F0] rounded-xl border border-slate-100">
                  <div className="text-2xl font-bold text-[#0F8F4F]">{tool === "rotate-pdf" ? "100%" : result.fileCount > 1 ? "ZIP" : text ? "TXT" : "PDF"}</div>
                  <div className="text-xs text-slate-500 mt-1">{tr("download.qualityLabel")}</div>
                </div>
                <div className="text-center p-4 bg-[#F7F5F0] rounded-xl border border-slate-100">
                  <div className="text-2xl font-bold text-[#14130F]">✓</div>
                  <div className="text-xs text-slate-500 mt-1">{tr("download.secureLabel")}</div>
                </div>
              </div>

              <div className="mt-4 flex items-center gap-3">
                <button onClick={() => router.push("/" + tool)}
                  className="flex-1 flex items-center justify-center gap-2 text-[#14130F] hover:text-[#14130F] font-medium py-2">
                  <RefreshCw className="w-4 h-4" /> {tr(tool === "rotate-pdf" ? "download.rotateAnother" : "download.another")}
                </button>
                {!text && (result?.fileCount || 1) === 1 && <button onClick={handlePrint} disabled={printing} title={t("fileActions.print")}
                  className="py-2 px-4 rounded-xl text-sm bg-slate-100 hover:bg-slate-200 transition-colors flex items-center justify-center text-slate-700 disabled:opacity-60">
                  {printing ? <div className="w-4 h-4 border-2 border-slate-400 border-t-transparent rounded-full animate-spin" /> : <Printer className="w-4 h-4" />}
                </button>}
                <button onClick={handleReset} title={t("fileActions.delete")}
                  className="py-2 px-4 rounded-xl text-sm bg-[#FFDCDC] hover:bg-[#FFDCDC] transition-colors flex items-center justify-center text-[#D6293E]">
                  <RotateCcw className="w-4 h-4" />
                </button>
              </div>
              {!text && <ContinueWith current={tool} blob={downloadedBlob} getUrl={() => result?.downloadUrl} fileName={result?.convertedName || "document.pdf"} />}
            </div>
          </div>

          {/* Sidebar — 2 ads beside the card instead of stacked below it */}
          <div className="lg:col-span-1 space-y-4">
            {/* Sidebar ad 300x600 (desktop only) */}
            <SidebarAd />

            <div className="bg-white rounded-2xl border border-slate-200 p-3">
              <div className="flex justify-center"><PromoBanner slot={0} /></div>
            </div>
            {/* Sidebar Ad 2 */}
            <div className="bg-white rounded-2xl border border-slate-200 p-3">
              <div className="flex justify-center"><PromoBanner slot={1} /></div>
            </div>
          </div>
        </div>
      </div>


      <RelatedTools look="home" current={tool} />
          </div>
    </Layout>
  )
}
