import { useKoreanCopy } from '../../lib/i18n'
import useOutput, { PREVIEW } from '../../hooks/useOutput'
// pages/protect-pdf/download.js — download the password-protected PDF.
import { useState, useEffect, useRef } from "react"
import { useLocalizedRouter } from "../../lib/useLocalizedRouter"
import Layout from "../../components/Layout"
import SEOHead from "../../components/SEOHead"
import HeaderAd from "../../components/HeaderAd"
import PromoBanner from "../../components/PromoBanner"
import SidebarAd from "../../components/SidebarAd"
import RelatedTools from "../../components/RelatedTools"
import PrivacyNotice from "../../components/PrivacyNotice"
import ResultTools from "../../components/ResultTools"
import UpgradeUpsell from "../../components/UpgradeUpsell"
import { useTranslations } from "../../lib/i18n"
import { getPageMessages } from '../../lib/i18nLoader'
import { Download, CheckCircle, Lock, RefreshCw, KeyRound, Printer, RotateCcw } from "lucide-react"
import { printBlob, printFile } from "../../lib/fileActions"

export default function ProtectDownload() {
  const ui = useKoreanCopy()
  const router = useLocalizedRouter()
  const { t } = useTranslations()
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
    const raw = sessionStorage.getItem("protectResult")
    if (raw) { try { setResult(JSON.parse(raw)) } catch { routerRef.current.push("/protect-pdf") } }
    else routerRef.current.push("/protect-pdf")
  }, [])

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
      a.href = url; a.download = result.convertedName || "protected.pdf"
      if (output.prepare(a, mode)) return { name: a.download }
      document.body.appendChild(a); a.click(); a.remove()
      window.URL.revokeObjectURL(url)
      setDone(true); setTimeout(() => setDone(false), 3000)
    } catch (e) {
      setError(t("protectPdf.errorDownloadFailed"))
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
    sessionStorage.removeItem("protectResult")
    router.push("/protect-pdf")
  }

  if (!result) {
    return (
      <Layout>
      <div data-homelook-wrap className="min-h-full bg-[#F7F5F0] text-[#14130F]" style={{ fontFamily: "'Sora','Instrument Sans',system-ui,sans-serif" }}>
        <SEOHead title={t("protectPdf.download.pageTitle")} description={ui("Download your protected PDF.")} noIndex={true} />
        <div className="min-h-screen flex items-center justify-center bg-[#F7F5F0]"><div className="w-10 h-10 border-3 border-slate-200 border-t-emerald-600 rounded-full animate-spin" /></div>
            </div>
    </Layout>
    )
  }

  return (
    <Layout title={t("protectPdf.download.pageTitle")} description={t("protectPdf.download.subheading")}>
      <div data-homelook-wrap className="min-h-full bg-[#F7F5F0] text-[#14130F]" style={{ fontFamily: "'Sora','Instrument Sans',system-ui,sans-serif" }}>
      <SEOHead title={t("protectPdf.download.pageTitle")} description={ui("Download your password-protected PDF.")} noIndex={true} />


      <div className="bg-white py-4 px-4 border-b border-slate-200">
        <div className="max-w-6xl mx-auto">
                    <div className="flex justify-center"><HeaderAd /></div>
        </div>
      </div>

      <div className="bg-[#F7F5F0] min-h-screen py-10 px-4">
        <div className="max-w-5xl mx-auto grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">
          <div className="lg:col-span-2 bg-white rounded-2xl shadow-sm border border-slate-200 overflow-hidden">
            <div className="p-6 text-center bg-[#F7F5F0] border-b border-slate-200">
              <div className="w-14 h-14 mx-auto bg-white border border-slate-200 rounded-full flex items-center justify-center mb-3"><Lock className="w-8 h-8 text-[#14130F]" /></div>
              <h1 className="text-2xl font-extrabold tracking-tight text-[#14130F]">{t("protectPdf.download.heading")}</h1>
              <p className="text-slate-600 text-sm mt-1">{t("protectPdf.download.subheading")}</p>
            </div>

            <div className="p-6 sm:p-8">
              {/* Password reminder */}
              <div className="flex items-start gap-2.5 bg-amber-50 border border-amber-200 rounded-xl p-3 mb-4">
                <KeyRound className="w-5 h-5 text-amber-600 flex-shrink-0 mt-0.5" />
                <p className="text-sm text-amber-800">{t("protectPdf.download.reminder")}</p>
              </div>

              <button onClick={handleDownload} disabled={downloading}
                className="w-full bg-gradient-to-r from-[#14130F] to-[#14130F] text-white py-4 px-6 rounded-full font-semibold text-base hover:from-[#2B5BFF] hover:to-[#2B5BFF] transition-all shadow-lg disabled:opacity-60 flex items-center justify-center gap-3">
                {downloading
                  ? (<><div className="w-5 h-5 border-2 border-white/30 border-t-white rounded-full animate-spin" /><span>{t("protectPdf.download.preparingDownload")}</span></>)
                  : done
                  ? (<><CheckCircle className="w-5 h-5" /><span>{t("protectPdf.download.downloadedSuccess")}</span></>)
                  : (<><Download className="w-5 h-5" /><span>{t("protectPdf.download.downloadBtn")}</span></>)}
              </button>

              {error && <p className="mt-3 text-sm text-[#D6293E] font-medium text-center">{ui(error, 'Request failed')}</p>}

              <PrivacyNotice className="mt-4" result={result} onDeleted={clearResult} />
              <ResultTools output={output} busy={!!downloading} prepare={() => handleDownload(PREVIEW)} current="protect-pdf" blob={downloadedBlob} />

              {/* Upgrade upsell — free users only */}
              <UpgradeUpsell className="mt-4" />

              <div className="grid grid-cols-3 gap-3 mt-6">
                <div className="text-center p-4 bg-[#F7F5F0] rounded-xl border border-slate-100"><div className="text-xl font-bold text-[#0F8F4F]">AES-256</div><div className="text-xs text-slate-500 mt-1">{t("protectPdf.download.encryptedLabel")}</div></div>
                <div className="text-center p-4 bg-[#F7F5F0] rounded-xl border border-slate-100"><div className="text-2xl font-bold text-[#14130F]">100%</div><div className="text-xs text-slate-500 mt-1">{t("protectPdf.download.qualityLabel")}</div></div>
                <div className="text-center p-4 bg-[#F7F5F0] rounded-xl border border-slate-100"><div className="text-2xl font-bold text-[#14130F]">✓</div><div className="text-xs text-slate-500 mt-1">{t("protectPdf.download.secureLabel")}</div></div>
              </div>

              <div className="mt-4 flex items-center gap-3">
                <button onClick={() => router.push("/protect-pdf")} className="flex-1 flex items-center justify-center gap-2 text-[#0F8F4F] hover:text-[#0F8F4F] font-medium py-2">
                  <RefreshCw className="w-4 h-4" /> {t("protectPdf.download.protectAnother")}
                </button>
                {(result?.fileCount || 1) === 1 && <button onClick={handlePrint} disabled={printing} title={t("fileActions.print")}
                  className="py-2 px-4 rounded-xl text-sm bg-slate-100 hover:bg-slate-200 transition-colors flex items-center justify-center text-slate-700 disabled:opacity-60">
                  {printing ? <div className="w-4 h-4 border-2 border-slate-400 border-t-transparent rounded-full animate-spin" /> : <Printer className="w-4 h-4" />}
                </button>}
                <button onClick={handleReset} title={t("fileActions.delete")}
                  className="py-2 px-4 rounded-xl text-sm bg-[#FFDCDC] hover:bg-[#FFDCDC] transition-colors flex items-center justify-center text-[#D6293E]">
                  <RotateCcw className="w-4 h-4" />
                </button>
              </div>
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


      <RelatedTools look="home" current="protect-pdf" />
          </div>
    </Layout>
  )
}

export async function getStaticProps({ locale }) {
  return {
    props: { messages: getPageMessages(locale, ["protectPdf"]) },
    revalidate: 86400,
  }
}
