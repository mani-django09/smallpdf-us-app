import { useKoreanCopy } from '../../lib/i18n'
import useOutput, { PREVIEW } from '../../hooks/useOutput'
// pages/ocr-pdf/download.js
// Download page for OCR PDF — reads result from sessionStorage

import { useState, useEffect } from "react"
import Layout from "../../components/Layout"
import ContinueWith from "../../components/ContinueWith"
import PrivacyNotice from "../../components/PrivacyNotice"
import ResultTools from "../../components/ResultTools"
import UpgradeUpsell from "../../components/UpgradeUpsell"
import SEOHead from "../../components/SEOHead"
import { useLocalizedRouter } from "../../lib/useLocalizedRouter"
import { useTranslations } from "../../lib/i18n"
import { getPageMessages } from '../../lib/i18nLoader'
import {
  Download, CheckCircle2, FileText, ArrowLeft, Shield,
  Crown, ArrowRight, RefreshCw, AlertCircle, Printer, RotateCcw, Zap,
} from "lucide-react"
import Link from "next/link"
import { useAuth } from "../../context/AuthContext"
import { useIsIndia } from "../../hooks/useIsIndia"
import { printBlob, printFile } from "../../lib/fileActions"
import HeaderAd from "../../components/HeaderAd"
import DownloadColumns from "../../components/DownloadColumns"


export default function OcrPdfDownload() {
  const ui = useKoreanCopy()
  const router = useLocalizedRouter()
  const { user } = useAuth()
  const { isIndia } = useIsIndia()
  const { t, locale } = useTranslations()
  const isPro = ["starter", "pro", "agency", "enterprise"].includes(user?.plan)
  const isPaidUser = ['starter', 'pro', 'agency', 'enterprise'].includes(user?.plan)

  const [result, setResult] = useState(null)
  const [downloading, setDownloading] = useState(null)
  const [downloaded, setDownloaded] = useState({})
  const [error, setError] = useState("")
  const [printing, setPrinting] = useState(false)
  const output = useOutput()
  const [format, setFormat] = useState('pdf')
  const [outputBlob, setOutputBlob] = useState(null)
  const [downloadedBlob, setDownloadedBlob] = useState(null)
  const [mounted, setMounted] = useState(false)

  useEffect(() => {
    setMounted(true)
    const stored = sessionStorage.getItem("ocrPdfResult")
    if (stored) {
      try { setResult(JSON.parse(stored)) }
      catch { router.push("/ocr-pdf") }
    } else {
      router.push("/ocr-pdf")
    }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  const doDownload = async (urlPath, filename, key, mode) => {
    if (downloading) return
    setDownloading(key)
    setError("")
    try {
      const API_URL =
        typeof window !== "undefined" &&
        (window.location.hostname === "localhost" || window.location.hostname === "127.0.0.1")
          ? process.env.NEXT_PUBLIC_API_URL || "http://localhost:5011"
          : `${window.location.protocol}//${window.location.hostname}`

      const res = await output.read(`${API_URL}${urlPath}`)
      if (!res.ok) throw new Error(`Download failed (${res.status})`)
      const blob = await res.blob()
      if (key === "pdf") setDownloadedBlob(blob)  // reuse the PDF for print
      const url = window.URL.createObjectURL(blob)
      const a = document.createElement("a")
      a.href = url
      a.download = filename
      if (key === format) {
        setOutputBlob(blob)
        if (output.prepare(a, mode)) return { name: a.download }
      } else a.download = output.filename(filename)
      document.body.appendChild(a)
      a.click()
      window.URL.revokeObjectURL(url)
      document.body.removeChild(a)
      setDownloaded((prev) => ({ ...prev, [key]: true }))
    } catch (err) {
      setError(err.message || "Download failed. Please try again.")
    } finally {
      setDownloading(null)
    }
  }

  const handleOcrAnother = () => {
    sessionStorage.removeItem("ocrPdfResult")
    router.push("/ocr-pdf")
  }

  const handlePrint = async () => {
    setPrinting(true)
    try {
      if (downloadedBlob) {
        printBlob(downloadedBlob)
      } else {
        const API_URL =
          typeof window !== "undefined" &&
          (window.location.hostname === "localhost" || window.location.hostname === "127.0.0.1")
            ? process.env.NEXT_PUBLIC_API_URL || "http://localhost:5011"
            : `${window.location.protocol}//${window.location.hostname}`
        await printFile(`${API_URL}${result?.pdfUrl}`)
      }
    } catch (err) {
      console.error("Print error:", err)
    } finally {
      setPrinting(false)
    }
  }

  const handleReset = () => {
    if (window.confirm(t("fileActions.deleteConfirm"))) clearResult()
  }

  const clearResult = () => {
    sessionStorage.removeItem("ocrPdfResult")
    router.push("/ocr-pdf")
  }

  const baseName = result?.originalName?.replace(/\.pdf$/i, "") || "document"

  if (!result) {
    return (
      <Layout>
      <div data-homelook-wrap className="min-h-full bg-[#F7F5F0] text-[#14130F]" style={{ fontFamily: "'Sora','Instrument Sans',system-ui,sans-serif" }}>
        <SEOHead title={t("ocrPdf.download.pageTitle")} noIndex={true} />
        <div className="min-h-screen flex items-center justify-center bg-[#F7F5F0]">
          <div className="relative w-12 h-12">
            <div className="absolute inset-0 border-4 border-[#14130F]/15 rounded-full" />
            <div className="absolute inset-0 border-4 border-t-violet-600 rounded-full animate-spin" />
          </div>
        </div>
            </div>
    </Layout>
    )
  }

  return (
    <>
      <SEOHead title={t("ocrPdf.download.pageTitle")} noIndex={true} />
      <Layout>
      <div data-homelook-wrap className="min-h-full bg-[#F7F5F0] text-[#14130F]" style={{ fontFamily: "'Sora','Instrument Sans',system-ui,sans-serif" }}>
        {/* Success header */}
        <div className="relative overflow-hidden bg-[#F7F5F0] border-b border-slate-200">
          <div
            className="absolute inset-0 opacity-10"
            style={{ backgroundImage: "radial-gradient(circle at 2px 2px, #94a3b8 1px, transparent 0)", backgroundSize: "24px 24px" }}
          />
          <div className="relative max-w-4xl mx-auto px-4 py-6">
            <div className="flex items-center gap-4">
              <div className="w-14 h-14 bg-white border border-slate-200 rounded-xl flex items-center justify-center">
                <CheckCircle2 className="w-8 h-8 text-[#14130F]" />
              </div>
              <div>
                <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight text-[#14130F]">{t("ocrPdf.download.successTitle")}</h1>
                <p className="text-sm text-slate-600">
                  {t("ocrPdf.download.pagesProcessed", { count: result.pageCount, plural: result.pageCount === 1 ? "" : "s" })}
                  {result.wordCount ? ` · ${t("ocrPdf.download.wordsExtracted", { count: result.wordCount.toLocaleString() })}` : ""}
                </p>
              </div>
            </div>
          </div>
        </div>


        {/* Ad */}
        <div className="bg-[#F7F5F0] px-4 pt-6">
          <div className="max-w-3xl mx-auto">
            <HeaderAd />
          </div>
        </div>

        {/* Content */}
        <div className="bg-[#F7F5F0] min-h-screen py-8 px-4">
          <DownloadColumns isPaidUser={isPaidUser}>
            {error && (
              <div className="mb-6 bg-[#FFDCDC] border border-[#D6293E]/30 rounded-xl p-4 flex items-start gap-3">
                <AlertCircle className="w-5 h-5 text-[#D6293E] flex-shrink-0 mt-0.5" />
                <div>
                  <p className="font-medium text-[#D6293E] text-sm">{ui(error, 'Request failed')}</p>
                  <button onClick={() => setError("")} className="text-xs text-[#D6293E] hover:text-[#D6293E] mt-1 underline">{ui("Dismiss")}</button>
                </div>
              </div>
            )}

            {result.isImagePdf && (
              <div className="mb-6 bg-amber-50 border border-amber-200 rounded-xl p-4 flex items-start gap-3">
                <AlertCircle className="w-5 h-5 text-amber-600 flex-shrink-0 mt-0.5" />
                <div>
                  <p className="font-semibold text-amber-900 text-sm">{t("ocrPdf.download.imagePdfTitle")}</p>
                  <p className="text-xs text-amber-700 mt-1">
                    {t("ocrPdf.download.imagePdfDesc")}{" "}
                    {!isPro && <Link href="/pricing" className="font-semibold underline">{t("ocrPdf.download.imagePdfUpgrade")}</Link>}
                    {!isPro && " " + t("ocrPdf.download.imagePdfUpgradeSuffix")}
                  </p>
                </div>
              </div>
            )}

            {result.alreadySearchable && (
              <div className="mb-6 bg-[#F7F5F0] border border-[#14130F]/15 rounded-xl p-4 flex items-start gap-3">
                <CheckCircle2 className="w-5 h-5 text-[#14130F] flex-shrink-0 mt-0.5" />
                <div>
                  <p className="font-semibold text-[#14130F] text-sm">{t("ocrPdf.download.alreadySearchableTitle")}</p>
                  <p className="text-xs text-[#14130F] mt-1">{t("ocrPdf.download.alreadySearchableDesc")}</p>
                </div>
              </div>
            )}

            {result.alreadySearchable === false && result.ocrPages === 0 && (
              <div className="mb-6 bg-amber-50 border border-amber-200 rounded-xl p-4 flex items-start gap-3">
                <AlertCircle className="w-5 h-5 text-amber-600 flex-shrink-0 mt-0.5" />
                <div>
                  <p className="font-semibold text-amber-900 text-sm">{t("ocrPdf.download.noTextTitle")}</p>
                  <p className="text-xs text-amber-700 mt-1">{t("ocrPdf.download.noTextDesc")}</p>
                </div>
              </div>
            )}

            {/* Download card */}
            <div className="bg-white rounded-2xl shadow-lg border border-slate-200 overflow-hidden mb-6">
              <div className="bg-gradient-to-r from-[#14130F] to-[#14130F] p-5">
                <div className="flex items-center gap-4">
                  <div className="w-14 h-14 bg-gradient-to-br from-[#14130F] to-[#14130F] rounded-xl flex items-center justify-center shadow-lg">
                    <FileText className="w-7 h-7 text-white" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-base font-semibold text-white truncate">{result.originalName || "document.pdf"}</p>
                    <div className="flex items-center gap-3 text-sm text-slate-400 mt-1">
                      <span>{t("ocrPdf.download.pagesProcessed", { count: result.pageCount, plural: result.pageCount === 1 ? "" : "s" })}</span>
                      {result.wordCount > 0 && (
                        <>
                          <span className="w-1 h-1 bg-slate-500 rounded-full" />
                          <span>{t("ocrPdf.download.wordsExtracted", { count: result.wordCount.toLocaleString() })}</span>
                        </>
                      )}
                    </div>
                  </div>
                  <div className="flex items-center gap-2 bg-[#0F8F4F]/20 px-3 py-1.5 rounded-full">
                    <span className="w-2 h-2 bg-[#0F8F4F] rounded-full" />
                    <span className="text-sm font-medium text-[#0F8F4F]">{t("ocrPdf.download.fileReady")}</span>
                  </div>
                </div>
              </div>

              <div className="p-6 space-y-3">
                {result.pdfUrl && (
                  <button
                    onClick={() => doDownload(result.pdfUrl, `${baseName}-ocr.pdf`, "pdf")}
                    disabled={!!downloading}
                    className={`w-full py-4 px-6 rounded-xl font-bold text-base flex items-center justify-center gap-3 transition-all ${
 downloaded.pdf
 ? "bg-[#D5F1DE] text-[#0F8F4F] border-2 border-[#0F8F4F]/30"
 : downloading === "pdf"
 ? "bg-slate-100 text-slate-400 cursor-not-allowed"
 : "bg-gradient-to-r from-[#14130F] to-[#14130F] text-white hover:from-[#2B5BFF] hover:to-[#2B5BFF] hover:shadow-lg "
 }`}
                  >
                    {downloading === "pdf" ? (
                      <><RefreshCw className="w-5 h-5 animate-spin" /> {t("ocrPdf.download.downloading")}</>
                    ) : downloaded.pdf ? (
                      <><CheckCircle2 className="w-5 h-5" /> {t("ocrPdf.download.downloaded")}</>
                    ) : (
                      <><Download className="w-5 h-5" /> {t("ocrPdf.download.downloadPdf")}</>
                    )}
                  </button>
                )}

                {result.docxUrl && (
                  <button
                    onClick={() => doDownload(result.docxUrl, `${baseName}-ocr.docx`, "docx")}
                    disabled={!!downloading}
                    className={`w-full py-3 px-6 rounded-xl font-bold text-sm flex items-center justify-center gap-2 transition-all border-2 ${
 downloaded.docx
 ? "bg-[#D5F1DE] text-[#0F8F4F] border-[#0F8F4F]/30"
 : downloading === "docx"
 ? "bg-[#F7F5F0] text-slate-400 border-slate-200 cursor-not-allowed"
 : "border-[#14130F]/15 text-[#14130F] hover:bg-[#F7F5F0]"
 }`}
                  >
                    {downloading === "docx" ? (
                      <><RefreshCw className="w-4 h-4 animate-spin" /> {t("ocrPdf.download.downloading")}</>
                    ) : downloaded.docx ? (
                      <><CheckCircle2 className="w-4 h-4" /> {t("ocrPdf.download.downloaded")}</>
                    ) : (
                      <><FileText className="w-4 h-4" /> {t("ocrPdf.download.downloadDocx")}</>
                    )}
                  </button>
                )}

                {result.txtUrl && (
                  <button
                    onClick={() => doDownload(result.txtUrl, `${baseName}-ocr.txt`, "txt")}
                    disabled={!!downloading}
                    className={`w-full py-3 px-6 rounded-xl font-semibold text-sm flex items-center justify-center gap-2 transition-all border-2 ${
 downloaded.txt
 ? "bg-[#D5F1DE] text-[#0F8F4F] border-[#0F8F4F]/30"
 : downloading === "txt"
 ? "bg-[#F7F5F0] text-slate-400 border-slate-200 cursor-not-allowed"
 : "border-slate-200 text-slate-600 hover:bg-slate-50"
 }`}
                  >
                    {downloading === "txt" ? (
                      <><RefreshCw className="w-4 h-4 animate-spin" /> {t("ocrPdf.download.downloading")}</>
                    ) : downloaded.txt ? (
                      <><CheckCircle2 className="w-4 h-4" /> {t("ocrPdf.download.downloaded")}</>
                    ) : (
                      <><FileText className="w-4 h-4" /> {t("ocrPdf.download.downloadTxt")}</>
                    )}
                  </button>
                )}

                <div className="pt-2 flex items-center justify-center gap-4 text-xs text-slate-500">
                  <span className="flex items-center gap-1.5"><Shield className="w-4 h-4 text-[#0F8F4F]" /> {t("ocrPdf.download.secureDownload")}</span>
                </div>

                {/* Print + Delete actions */}
                <div className="flex items-center gap-3 mt-4">
                  <button
                    onClick={handlePrint}
                    disabled={printing}
                    title={t("fileActions.print")}
                    className="flex-1 py-3 px-4 rounded-xl font-medium text-sm bg-slate-100 hover:bg-slate-200 transition-colors flex items-center justify-center gap-2 text-slate-700 disabled:opacity-60"
                  >
                    {printing ? <div className="w-4 h-4 border-2 border-slate-400 border-t-transparent rounded-full animate-spin" /> : <Printer className="w-4 h-4" />}
                    <span>{ui("Print")}</span>
                  </button>
                  <button
                    onClick={handleReset}
                    title={t("fileActions.delete")}
                    className="py-3 px-4 rounded-xl font-medium text-sm bg-[#FFDCDC] hover:bg-[#FFDCDC] transition-colors flex items-center justify-center gap-2 text-[#D6293E]"
                  >
                    <RotateCcw className="w-4 h-4" />
                  </button>
                </div>
                <PrivacyNotice className="mt-4" result={result} onDeleted={clearResult} />
                {(result.docxUrl || result.txtUrl) && <label className="mt-4 flex items-center justify-between gap-2 text-sm">
                  {locale === 'hi' ? 'प्रीव्यू और शेयर का फ़ॉर्मैट' : ui('Preview and sharing format')}
                  <select className="rounded-lg border p-2" value={format} disabled={!!downloading}
                    onChange={e => { setFormat(e.target.value); setOutputBlob(null) }}>
                    {['pdf', 'docx', 'txt'].filter(key => result[key + 'Url']).map(key =>
                      <option key={key} value={key}>{key.toUpperCase()}</option>)}
                  </select>
                </label>}
                <ResultTools output={output} busy={!!downloading} prepare={() => doDownload(result[format + 'Url'], baseName + '-ocr.' + format, format, PREVIEW)} current="ocr-pdf" blob={outputBlob} name={baseName + '-ocr.' + format} />
                <ContinueWith current="ocr-pdf" blob={downloadedBlob} getUrl={() => result?.pdfUrl} fileName={"ocr.pdf"} />
              </div>
            </div>

            {/* Mid-content Ad */}
            <div className="my-6 bg-white rounded-xl p-3 shadow-sm border border-slate-200">
              <p className="text-xs text-center text-slate-400 mb-2 uppercase tracking-wide">{t("ocrPdf.download.advertisement")}</p>
            </div>

            {/* ── Upgrade upsell ── */}
            <UpgradeUpsell className="mb-4" />

            {!isPro && (
              <div className="bg-white border border-[#14130F]/15 rounded-2xl p-5 mb-6">
                <div className="flex items-center gap-2 mb-2">
                  <Crown className="w-5 h-5 text-[#14130F]" />
                  <span className="font-bold text-[#14130F]">{t("ocrPdf.download.proUpsellTitle")}</span>
                </div>
                <p className="text-sm text-slate-600 mb-3">{t("ocrPdf.download.proUpsellDesc")}</p>
                <Link href="/pricing" className="inline-flex items-center gap-1.5 text-sm font-bold text-[#14130F] hover:text-[#14130F] transition-colors">
                  {t("ocrPdf.download.proUpsellLink")} <ArrowRight className="w-4 h-4" />
                </Link>
              </div>
            )}

            <div className="text-center">
              <button
                onClick={handleOcrAnother}
                className="inline-flex items-center gap-2 text-slate-600 hover:text-[#14130F] font-medium text-sm transition-colors"
              >
                <ArrowLeft className="w-4 h-4" />
                {t("ocrPdf.download.ocrAnother")}
              </button>
            </div>
          </DownloadColumns>
        </div>
      </div>
    </Layout>
    </>
  )
}

export async function getStaticProps({ locale }) {
  return {
    props: { messages: getPageMessages(locale, ["ocrPdf"]) },
    revalidate: 86400,
  }
}
