import { useState, useEffect } from "react"
import { useLocalizedRouter } from "../../lib/useLocalizedRouter"
import Layout from "../../components/Layout"
import ContinueWith from "../../components/ContinueWith"
import UpgradeUpsell from "../../components/UpgradeUpsell"
import EmailCapture from "../../components/EmailCapture"
import SEOHead from "../../components/SEOHead"
import { useTranslations } from "../../lib/i18n"
import { getPageMessages } from '../../lib/i18nLoader'
import {
  Download,
  CheckCircle2,
  FileText,
  ArrowLeft,
  Shield,
  Clock,
  FileSpreadsheet,
  Share2,
  RefreshCw,
  AlertCircle,
  Mail,
  Printer,
  Archive,
  Zap,
  ArrowRight,
  Trash2,
} from "lucide-react"
import Link from "next/link"
import { useAuth } from "../../context/AuthContext"
import { useIsIndia } from "../../hooks/useIsIndia"
import HeaderAd from "../../components/HeaderAd"
import PromoBanner from "../../components/PromoBanner"
import SidebarAd from "../../components/SidebarAd"
import { printBlob, printFile } from "../../lib/fileActions"

// Inline translations for strings not yet in JSON files
// Covers all 8 supported locales — no new JSON keys needed
const INLINE_T = {
  pdfDocument: {
    en: "PDF Document", ja: "PDF ドキュメント", de: "PDF-Dokument",
    fr: "Document PDF", es: "Documento PDF", it: "Documento PDF",
    id: "Dokumen PDF", pt: "Documento PDF",
    vi: "Tài liệu PDF",
    hi: "PDF दस्तावेज़",
    ar: "مستند PDF",
    tr: "PDF Belgesi",
    ru: "PDF-документ", pl: "Dokument PDF",
  },
  conversionPreservedNote: {
    en: "Excel file successfully converted to PDF. Formatting, charts, and data fully preserved.",
    ja: "ExcelファイルがPDFに正常に変換されました。書式・グラフ・データが完全に保持されています。",
    de: "Excel-Datei erfolgreich in PDF konvertiert. Formatierung, Diagramme und Daten vollständig erhalten.",
    fr: "Fichier Excel converti en PDF avec succès. Mise en forme, graphiques et données entièrement préservés.",
    es: "Archivo Excel convertido a PDF exitosamente. Formato, gráficos y datos totalmente conservados.",
    it: "File Excel convertito in PDF con successo. Formattazione, grafici e dati completamente conservati.",
    id: "File Excel berhasil dikonversi ke PDF. Format, grafik, dan data sepenuhnya terjaga.",
    pt: "Arquivo Excel convertido para PDF com sucesso. Formatação, gráficos e dados totalmente preservados.",
    vi: "Đã chuyển tệp Excel sang PDF thành công. Định dạng, biểu đồ và dữ liệu được giữ nguyên hoàn toàn.",
    hi: "Excel फ़ाइल सफलतापूर्वक PDF में बदल गई। फ़ॉर्मेटिंग, चार्ट और डेटा पूरी तरह सुरक्षित हैं।",
    ar: "تم تحويل ملف Excel إلى PDF بنجاح. التنسيق والمخططات والبيانات محفوظة بالكامل.",
    tr: "Excel dosyası başarıyla PDF'e dönüştürüldü. Biçimlendirme, grafikler ve veriler tamamen korundu.",
    ru: "Файл Excel успешно конвертирован в PDF. Оформление, диаграммы и данные сохранены полностью.", pl: "Plik Excel został przekonwertowany na PDF. Formatowanie, wykresy i dane zostały w pełni zachowane.",
  },
  loadResultError: {
    en: "Failed to load conversion result", ja: "変換結果の読み込みに失敗しました",
    de: "Konvertierungsergebnis konnte nicht geladen werden",
    fr: "Échec du chargement du résultat de conversion",
    es: "Error al cargar el resultado de conversión",
    it: "Impossibile caricare il risultato della conversione",
    id: "Gagal memuat hasil konversi", pt: "Falha ao carregar resultado da conversão",
    vi: "Không tải được kết quả chuyển đổi",
    hi: "कन्वर्ज़न का नतीजा लोड नहीं हो सका",
    ar: "تعذّر تحميل نتيجة التحويل",
    tr: "Dönüştürme sonucu yüklenemedi",
    ru: "Не удалось загрузить результат конвертации", pl: "Nie udało się wczytać wyniku konwersji",
  },
  downloadUrlNotFound: {
    en: "Download URL not found", ja: "ダウンロードURLが見つかりません",
    de: "Download-URL nicht gefunden", fr: "URL de téléchargement introuvable",
    es: "URL de descarga no encontrada", it: "URL di download non trovato",
    id: "URL unduhan tidak ditemukan", pt: "URL de download não encontrado",
    vi: "Không tìm thấy URL tải xuống",
    hi: "डाउनलोड URL नहीं मिला",
    ar: "لم يُعثر على رابط التنزيل",
    tr: "İndirme bağlantısı bulunamadı",
    ru: "Ссылка для скачивания не найдена", pl: "Nie znaleziono adresu do pobrania",
  },
  downloadFailedPrefix: {
    en: "Download failed: ", ja: "ダウンロード失敗: ", de: "Download fehlgeschlagen: ",
    fr: "Échec du téléchargement : ", es: "Descarga fallida: ", it: "Download fallito: ",
    id: "Unduhan gagal: ", pt: "Download falhou: ",
    vi: "Tải xuống thất bại: ",
    hi: "डाउनलोड विफल: ",
    ar: "فشل التنزيل: ",
    tr: "İndirme başarısız oldu: ",
    ru: "Не удалось скачать: ", pl: "Pobieranie nie powiodło się: ",
  },
}

export default function DownloadExcelToPDF() {
  const router = useLocalizedRouter()
  const { t, locale } = useTranslations()

  // Helper: pick the right locale from INLINE_T, fall back to English
  const ti = (key) => INLINE_T[key]?.[locale] ?? INLINE_T[key]?.en ?? key
  const { user } = useAuth()
  const isIndia = useIsIndia()
  const [mounted, setMounted] = useState(false)
  const [useCount, setUseCount] = useState(0)
  const [printing, setPrinting] = useState(false)
  const [downloadedBlob, setDownloadedBlob] = useState(null)
  const isPaidUser = !!(user?.plan && user.plan !== 'free')

  const [result, setResult] = useState(null)
  const [downloading, setDownloading] = useState(false)
  const [downloaded, setDownloaded] = useState(false)
  const [error, setError] = useState("")

  useEffect(() => {
    setMounted(true)
    try {
      const count = parseInt(localStorage.getItem('smpdf_use_count') || '0', 10)
      setUseCount(count)
    } catch {}
  }, [])

  useEffect(() => {
    const storedResult = sessionStorage.getItem("excelToPdfResult")

    if (storedResult) {
      try {
        const parsed = JSON.parse(storedResult)
        setResult(parsed)
      } catch (err) {
        console.error("Error parsing result:", err)
        setError(ti("loadResultError"))
      }
    } else {
      router.push("/excel-to-pdf")
    }
  }, [])

  const handleDownload = async () => {
    if (!result || !result.downloadUrl) {
      setError(ti("downloadUrlNotFound"))
      return
    }

    setDownloading(true)
    setError("")

    try {
      // downloadUrl is already absolute (set by preview.js getApiUrl())
      // Works in dev (http://localhost:5011/converted/...) and prod (https://smallpdf.us/converted/...)
      const downloadUrl = result.downloadUrl.startsWith('http')
        ? result.downloadUrl
        : (() => {
            const { hostname, protocol } = window.location
            const API_URL = (hostname === 'localhost' || hostname === '127.0.0.1')
              ? (process.env.NEXT_PUBLIC_API_URL || 'http://localhost:5011')
              : `${protocol}//${hostname}`
            return `${API_URL}${result.downloadUrl}`
          })()

      console.log('Downloading from:', downloadUrl)
      const response = await fetch(downloadUrl)

      if (!response.ok) {
        throw new Error(`Download failed: ${response.status} ${response.statusText}`)
      }

      const blob = await response.blob()
      setDownloadedBlob(blob)  // reuse for print - backend deletes file after first serve
      const url = window.URL.createObjectURL(blob)
      const a = document.createElement("a")
      a.href = url

      // Use the clean convertedName ("MyFile.pdf") stored by preview.js
      // Fall back to deriving from originalName only if convertedName is missing
      const downloadFilename = result.convertedName
        || (result.originalName
            ? result.originalName.replace(/\.(xlsx|xls)$/i, ".pdf")
            : "converted.pdf")

      a.download = downloadFilename
      document.body.appendChild(a)
      a.click()
      window.URL.revokeObjectURL(url)
      document.body.removeChild(a)

      setDownloaded(true)
      // ── Track usage for inline upsell card ───────────────────────────
      if (!isPaidUser) {
        try {
          const prev = parseInt(localStorage.getItem('smpdf_use_count') || '0', 10)
          const next = prev + 1
          localStorage.setItem('smpdf_use_count', String(next))
          setUseCount(next)
        } catch {}
      }
    } catch (err) {
      console.error("Download error:", err)
      setError(
        `${ti("downloadFailedPrefix")}${err.message}`
      )
    } finally {
      setDownloading(false)
    }
  }

  const handleConvertAnother = () => {
    sessionStorage.removeItem("excelToPdfResult")
    sessionStorage.removeItem("uploadedExcelFile")
    router.push("/excel-to-pdf")
  }

  const handlePrint = async () => {
    setPrinting(true)
    try {
      if (downloadedBlob) {
        printBlob(downloadedBlob)
      } else {
        await printFile(result?.downloadUrl)
      }
    } catch (err) {
      console.error("Print error:", err)
    } finally {
      setPrinting(false)
    }
  }

  const handleDelete = () => {
    if (!window.confirm(t("fileActions.deleteConfirm"))) return
    sessionStorage.removeItem("excelToPdfResult")
    sessionStorage.removeItem("uploadedExcelFile")
    router.push("/excel-to-pdf")
  }

  const formatFileSize = (bytes) => {
    if (!bytes) return "N/A"
    if (bytes >= 1024 * 1024) {
      return (bytes / (1024 * 1024)).toFixed(2) + " MB"
    }
    return (bytes / 1024).toFixed(1) + " KB"
  }

  // Loading state
  if (!result) {
    return (
      <Layout>
      <div data-homelook-wrap className="min-h-full bg-[#F7F5F0] text-[#14130F]" style={{ fontFamily: "'Sora','Instrument Sans',system-ui,sans-serif" }}>
        <SEOHead
          title={t("excelToPdf.downloadTitle")}
          description="Download your converted PDF file."
          noIndex={true}
        />
        <div className="min-h-screen flex items-center justify-center bg-[#F7F5F0]">
          <div className="text-center">
            <div className="relative w-12 h-12 mx-auto mb-3">
              <div className="absolute inset-0 border-3 border-slate-200 rounded-full"></div>
              <div className="absolute inset-0 border-3 border-t-emerald-600 rounded-full animate-spin"></div>
            </div>
            <p className="text-slate-600 font-medium text-sm">{t("excelToPdf.loadingFile")}</p>
          </div>
        </div>
            </div>
    </Layout>
    )
  }

  return (
    <Layout
      title={t("excelToPdf.downloadTitle")}
      description={t("excelToPdf.downloadDescription")}
    >
      <div data-homelook-wrap className="min-h-full bg-[#F7F5F0] text-[#14130F]" style={{ fontFamily: "'Sora','Instrument Sans',system-ui,sans-serif" }}>
      <SEOHead
        title={t("excelToPdf.downloadTitle")}
        description="Download your converted PDF file."
        noIndex={true}
      />
      <style jsx global>{`
        .font-display { font-family: 'Plus Jakarta Sans', sans-serif; }
        .font-body { font-family: 'DM Sans', sans-serif; }
        @keyframes checkmark {
          0% { transform: scale(0); opacity: 0; }
          50% { transform: scale(1.2); }
          100% { transform: scale(1); opacity: 1; }
        }
        .animate-checkmark { animation: checkmark 0.5s ease-out forwards; }
      `}</style>

      {/* Success Header */}
      <div className="relative overflow-hidden bg-[#F7F5F0] border-b border-slate-200">
        <div className="absolute inset-0 opacity-10">
          <div
            className="absolute inset-0"
            style={{
              backgroundImage: `radial-gradient(circle at 2px 2px, #94a3b8 1px, transparent 0)`,
              backgroundSize: "24px 24px",
            }}
          ></div>
        </div>

        <div className="relative max-w-5xl mx-auto px-4 py-6">
          <div className="flex items-center gap-4">
            <div className="w-14 h-14 bg-white border border-slate-200 rounded-xl flex items-center justify-center">
              <CheckCircle2 className="w-8 h-8 text-[#14130F] animate-checkmark" />
            </div>
            <div>
              <h1 className=" text-xl sm:text-2xl font-extrabold tracking-tight text-[#14130F]">
                {t("excelToPdf.conversionComplete")}
              </h1>
              <p className=" text-sm text-slate-600">{t("excelToPdf.pdfReady")}</p>
            </div>
          </div>
        </div>
      </div>


      {/* Header Ad */}
      <div className="bg-[#F7F5F0] px-4 pt-6">
        <div className="max-w-6xl mx-auto">
          <HeaderAd />
        </div>
      </div>

      {/* Main Content */}
      <div className="bg-[#F7F5F0] min-h-screen py-8 px-4">
        <div className="max-w-6xl mx-auto">
          <div className="flex flex-col lg:flex-row gap-6">

          {/* Main Column */}
          <div className="flex-1 min-w-0">

          {/* Error Message */}
          {error && (
            <div className="mb-6 bg-[#FFDCDC] border border-[#D6293E]/30 rounded-xl p-4 flex items-start gap-3">
              <AlertCircle className="w-5 h-5 text-[#D6293E] flex-shrink-0 mt-0.5" />
              <div>
                <p className="font-medium text-[#D6293E]">{error}</p>
                <button
                  onClick={() => setError("")}
                  className="text-sm text-[#D6293E] hover:text-[#D6293E] mt-1"
                >
                  {t("excelToPdf.dismiss")}
                </button>
              </div>
            </div>
          )}

          {/* Download Card */}
          <div className="bg-white rounded-2xl shadow-lg border border-slate-200 overflow-hidden mb-6">
            {/* File Info */}
            <div className="bg-gradient-to-r from-[#14130F] to-[#14130F] p-5">
              <div className="flex items-center gap-4">
                <div className="w-14 h-14 bg-gradient-to-br from-[#14130F] to-[#14130F] rounded-xl flex items-center justify-center shadow-lg">
                  <FileText className="w-7 h-7 text-white" />
                </div>
                <div className="flex-1">
                  <p className=" text-base font-semibold text-white truncate">
                    {result.convertedName ||
                      `${result.originalName?.replace(/\.(xlsx|xls)$/i, "")}.pdf`}
                  </p>
                  <div className="flex items-center gap-3 text-sm text-slate-400 mt-1">
                    <span>{formatFileSize(result.fileSize)}</span>
                    <span className="w-1 h-1 bg-slate-500 rounded-full"></span>
                    <span>{ti("pdfDocument")}</span>
                  </div>
                </div>
                <div className="flex items-center gap-2 bg-[#0F8F4F]/20 px-3 py-1.5 rounded-full">
                  <span className="w-2 h-2 bg-[#0F8F4F] rounded-full"></span>
                  <span className="text-sm font-medium text-[#0F8F4F]">{t("excelToPdf.ready")}</span>
                </div>
              </div>
            </div>

            {/* Download Actions */}
            <div className="p-6">
              {/* Source info banner */}
              <div className="bg-[#D5F1DE] border border-[#0F8F4F]/30 rounded-xl p-4 mb-5">
                <div className="flex items-start gap-3">
                  <FileSpreadsheet className="w-5 h-5 text-[#0F8F4F] mt-0.5" />
                  <div>
                    <p className=" text-sm font-semibold text-[#0F8F4F]">
                      {result.originalName}
                    </p>
                    <p className=" text-xs text-[#0F8F4F] mt-1">
                      {ti("conversionPreservedNote")}
                    </p>
                  </div>
                </div>
              </div>

              {/* Download Button */}
              <button
                onClick={handleDownload}
                disabled={downloading}
                className={`w-full py-4 px-6 rounded-full font-semibold text-base flex items-center justify-center gap-3 transition-all ${
 downloaded
 ? "bg-[#D5F1DE] text-[#0F8F4F] border-2 border-[#0F8F4F]/30"
 : downloading
 ? "bg-slate-100 text-slate-400 cursor-not-allowed"
 : "bg-gradient-to-r from-[#14130F] to-[#14130F] text-white hover:from-[#2B5BFF] hover:to-[#2B5BFF] hover:shadow-lg "
 }`}
              >
                {downloading ? (
                  <>
                    <RefreshCw className="w-5 h-5 animate-spin" />
                    <span>{t("excelToPdf.downloading")}</span>
                  </>
                ) : downloaded ? (
                  <>
                    <CheckCircle2 className="w-5 h-5" />
                    <span>{t("excelToPdf.downloadedSuccess")}</span>
                  </>
                ) : (
                  <>
                    <Download className="w-5 h-5" />
                    <span>{t("excelToPdf.downloadPdf")}</span>
                  </>
                )}
              </button>

              {/* Download Again Button */}
              {downloaded && (
                <button
                  onClick={() => {
                    setDownloaded(false)
                    handleDownload()
                  }}
                  className="w-full mt-3 py-3 px-6 rounded-xl font-medium text-sm flex items-center justify-center gap-2 border-2 border-slate-200 text-slate-700 hover:bg-slate-50 transition-all"
                >
                  <Download className="w-4 h-4" />
                  <span>{t("excelToPdf.downloadAgain")}</span>
                </button>
              )}

              {/* Security Note */}
              <div className="mt-5 flex items-center justify-center gap-4 text-xs text-slate-500">
                <div className="flex items-center gap-1.5">
                  <Shield className="w-4 h-4 text-[#0F8F4F]" />
                  <span>{t("excelToPdf.secureDownload")}</span>
                </div>
                <div className="w-1 h-1 bg-slate-300 rounded-full"></div>
                <div className="flex items-center gap-1.5">
                  <Clock className="w-4 h-4 text-[#14130F]" />
                  <span>{t("excelToPdf.autoDelete")}</span>
                </div>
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
                  <span>Print</span>
                </button>
                <button
                  onClick={handleDelete}
                  title={t("fileActions.delete")}
                  className="py-3 px-4 rounded-xl font-medium text-sm bg-[#FFDCDC] hover:bg-[#FFDCDC] transition-colors flex items-center justify-center gap-2 text-[#D6293E]"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
              <ContinueWith current="excel-to-pdf" blob={downloadedBlob} getUrl={() => result?.downloadUrl} fileName={"converted.pdf"} />
            </div>
          </div>

          {/* ── Upgrade upsell ── */}
          <UpgradeUpsell className="mt-4" />

          <EmailCapture className="mt-3" />
          {/* Convert Another */}
          <div className="text-center">
            <button
              onClick={handleConvertAnother}
              className="inline-flex items-center gap-2 text-slate-600 hover:text-[#0F8F4F] font-medium text-sm transition-colors"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>{t("excelToPdf.convertAnother")}</span>
            </button>
          </div>

          {/* Tips Section */}
          <div className="mt-8 bg-white rounded-xl p-5 border border-slate-200">
            <h3 className=" text-sm font-semibold text-[#14130F] mb-3">
              {t("excelToPdf.whatCanYouDo")}
            </h3>
            <div className="grid grid-cols-2 gap-3">
              {[
                { icon: Share2, text: t("excelToPdf.shareWithTeam") },
                { icon: Mail, text: t("excelToPdf.sendByEmail") },
                { icon: Printer, text: t("excelToPdf.printDocument") },
                { icon: Archive, text: t("excelToPdf.archiveForLater") },
              ].map((item, i) => (
                <div key={i} className="flex items-center gap-2 text-xs text-slate-600">
                  <item.icon className="w-4 h-4 text-[#0F8F4F]" />
                  <span>{item.text}</span>
                </div>
              ))}
            </div>
          </div>

          {/* Mid-content Ad */}
          <div className="mt-6 bg-white rounded-xl p-3 shadow-sm border border-slate-200">
          </div>

          {/* Debug Info (remove in production) */}
          {process.env.NODE_ENV === "development" && (
            <div className="mt-4 p-4 bg-gray-100 rounded-lg text-xs font-mono">
              <p>
                <strong>Debug Info:</strong>
              </p>
              <p>downloadUrl: {result.downloadUrl}</p>
              <p>convertedName: {result.convertedName}</p>
              <p>originalName: {result.originalName}</p>
            </div>
          )}
          </div>{/* end main-column */}

          {/* Sidebar */}
          <div className="lg:w-72 xl:w-80 flex-shrink-0 space-y-4">

            {/* Sidebar ad 300x600 (desktop only) */}
            <SidebarAd />

            {/* Sidebar Ad */}
            <div className="bg-white rounded-xl p-3 shadow-sm border border-slate-200">
              <PromoBanner slot={0} />
            </div>

            {/* Sidebar Ad 2 */}
            <div className="bg-white rounded-xl p-3 shadow-sm border border-slate-200">
              <PromoBanner slot={1} />
            </div>

          </div>{/* end sidebar */}

          </div>{/* end two-col flex */}
        </div>
      </div>
          </div>
    </Layout>
  )
}

export async function getStaticProps({ locale }) {
  return {
    props: { messages: getPageMessages(locale, ["excelToPdf"]) },
    revalidate: 86400,
  }
}
