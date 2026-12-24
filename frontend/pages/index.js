import { useKoreanCopy } from '../lib/i18n'
import { searchText } from '../lib/numbers.mjs'
import NextImage from 'next/image'
import { useRef, useState } from 'react'
import { retentionSummary } from '../lib/planLimits'
import { useAuth } from '../context/AuthContext'
import { RetentionDetails } from '../components/PrivacyNotice'
import Link from "next/link"
import {
  Button, ComboBox, Disclosure, DisclosureGroup, DisclosurePanel, Heading, Input, Label,
  ListBox, ListBoxItem, Popover, useFilter,
} from "react-aria-components"
import Layout from "../components/Layout"
import SEOHead from "../components/SEOHead"
import { useTranslations, useNamespaceMessages } from "../lib/i18n"
import { getPageMessages } from '../lib/i18nLoader'
import { getLocalizedRoute } from "../lib/route-translations"
import { useLocalizedRouter } from "../lib/useLocalizedRouter"
import HeaderAd from "../components/HeaderAd"
import HeroUpload from "../components/HeroUpload"
import {
  FileText, Merge, Scissors, Gauge, FileImage, ArrowRight, ArrowUpRight, Check,
  Lock, Zap, Shield, Clock, Users, ChevronDown, Search,
  Presentation, Table, Sparkles, Crown, Award, ScanText, RotateCw, LayoutGrid, Hash, Stamp, EyeOff, PenLine
} from "lucide-react"

const INK = "text-[#14130F]"
const TONES = {
  blue: { tile: "bg-[#DCE8FF]", chip: "bg-[#2B5BFF] text-white" },
  green: { tile: "bg-[#D5F1DE]", chip: "bg-[#0F8F4F] text-white" },
  amber: { tile: "bg-[#FFE9B8]", chip: "bg-[#B86A00] text-white" },
  rose: { tile: "bg-[#FFDCDC]", chip: "bg-[#D6293E] text-white" },
  violet: { tile: "bg-[#E7DEFF]", chip: "bg-[#6D3BFF] text-white" },
  ink: { tile: "bg-[#14130F] text-white", chip: "bg-white text-[#14130F]" },
  sand: { tile: "bg-[#ECE8DD]", chip: "bg-[#14130F] text-white" },
}
// tone per tool (design only)
const TONE_BY_HREF = {
  "/merge-pdf": "blue", "/split-pdf": "violet", "/compress-pdf": "green", "/pdf-to-word": "amber", "/word-to-pdf": "sand",
  "/pdf-to-excel": "green", "/excel-to-pdf": "sand", "/pdf-to-ppt": "amber", "/ppt-to-pdf": "sand", "/pdf-to-jpg": "rose",
  "/jpg-to-pdf": "rose", "/png-to-pdf": "sand", "/pdf-to-png": "violet", "/compress-image": "green",
  "/compress-image-to-20kb": "blue", "/compress-image-to-50kb": "blue", "/compress-image-to-100kb": "blue",
  "/webp-to-png": "sand", "/png-to-webp": "sand", "/heic-to-jpg": "amber", "/heic-to-png": "amber", "/unlock-pdf": "amber",
  "/pdf-to-text": "amber", "/organize-pdf": "blue", "/add-page-numbers": "blue", "/add-watermark-pdf": "blue",
  "/rotate-pdf": "blue", "/protect-pdf": "green", "/redact-pdf": "ink", "/ocr-pdf": "violet", "/edit-pdf": "ink",
}
const FEATURED_STYLE = {
  "/edit-pdf": { kind: "edit", tone: "blue" },
  "/redact-pdf": { kind: "redact", tone: "rose" },
  "/ocr-pdf": { kind: "ocr", tone: "violet" },
}

function hrefFor(href, locale) {
  const localizedSlug = ['ja','de','fr','es','it','id','pt','vi','hi','ar','tr','ru','pl','ko','nl','zh-tw','zh-cn'].includes(locale) ? getLocalizedRoute(href.replace(/^\//, ''), locale) : href.replace(/^\//, '')
  return locale && locale !== 'en' ? `/${locale}/${localizedSlug}` : (localizedSlug ? `/${localizedSlug}` : '/')
}

/* ───────────── illustrations (inline SVG, no external files) ───────────── */
function Page({ x, y, rot, w = 170, h = 220, tag, tagColor, lines = 6, accent = "#2B5BFF" }) {
  return (
    <g transform={`translate(${x} ${y}) rotate(${rot})`}>
      <rect width={w} height={h} rx="16" fill="#fff" stroke="#14130F" strokeWidth="2.5" />
      <path d={`M${w - 38} 0 v26 a12 12 0 0 0 12 12 h26`} fill="#F1EEE6" stroke="#14130F" strokeWidth="2.5" />
      <rect x="18" y="22" width="64" height="9" rx="4.5" fill={accent} />
      {Array.from({ length: lines }).map((_, i) => (
        <rect key={i} x="18" y={52 + i * 20} width={i % 3 === 2 ? 70 : w - 36} height="7" rx="3.5" fill="#14130F" opacity={i % 2 ? 0.13 : 0.22} />
      ))}
      {tag && (
        <g transform={`translate(${w - 54} ${h - 34})`}>
          <rect width="64" height="30" rx="9" fill={tagColor} stroke="#14130F" strokeWidth="2.5" />
          <text x="32" y="20" textAnchor="middle" fontSize="13" fontWeight="800" fill="#fff" fontFamily="Sora, system-ui">{tag}</text>
        </g>
      )}
    </g>
  )
}

function HeroArt() {
  return (
    <svg viewBox="0 0 520 420" aria-hidden="true" className="absolute inset-0 h-full w-full">
      <circle cx="400" cy="90" r="86" fill="#C6F432" />
      <circle cx="110" cy="330" r="64" fill="#FFDCDC" />
      <rect x="250" y="250" width="200" height="120" rx="60" fill="#DCE8FF" />
      <Page x={64} y={96} rot={-9} tag="DOCX" tagColor="#2B5BFF" lines={5} accent="#2B5BFF" />
      <Page x={290} y={72} rot={8} tag="JPG" tagColor="#6D3BFF" lines={4} accent="#6D3BFF" />
      <Page x={176} y={120} rot={-1} w={178} h={236} tag="PDF" tagColor="#D6293E" lines={7} accent="#D6293E" />
    </svg>
  )
}

function ToolArt({ kind }) {
  return (
    <svg viewBox="0 0 240 150" aria-hidden="true" className="h-full w-full">
      <rect x="62" y="14" width="116" height="132" rx="12" fill="#fff" stroke="#14130F" strokeWidth="2.5" />
      {kind === "edit" && (
        <>
          <rect x="78" y="34" width="60" height="8" rx="4" fill="#2B5BFF" />
          <rect x="78" y="54" width="84" height="6" rx="3" fill="#14130F" opacity=".2" />
          <rect x="78" y="70" width="84" height="6" rx="3" fill="#14130F" opacity=".2" />
          <rect x="78" y="86" width="52" height="6" rx="3" fill="#14130F" opacity=".2" />
          <rect x="134" y="82" width="3" height="16" fill="#14130F" />
          <path d="M150 112 l30 -30 12 12 -30 30 -16 4z" fill="#C6F432" stroke="#14130F" strokeWidth="2.5" strokeLinejoin="round" />
        </>
      )}
      {kind === "redact" && (
        <>
          <rect x="78" y="34" width="60" height="8" rx="4" fill="#14130F" opacity=".2" />
          <rect x="78" y="54" width="84" height="12" rx="3" fill="#14130F" />
          <rect x="78" y="76" width="84" height="6" rx="3" fill="#14130F" opacity=".2" />
          <rect x="78" y="92" width="62" height="12" rx="3" fill="#14130F" />
          <rect x="78" y="114" width="44" height="6" rx="3" fill="#14130F" opacity=".2" />
          <circle cx="178" cy="36" r="16" fill="#FFDCDC" stroke="#14130F" strokeWidth="2.5" />
          <path d="M170 36 h16" stroke="#14130F" strokeWidth="3" strokeLinecap="round" />
        </>
      )}
      {kind === "ocr" && (
        <>
          <rect x="78" y="34" width="84" height="6" rx="3" fill="#14130F" opacity=".25" />
          <rect x="78" y="50" width="70" height="6" rx="3" fill="#14130F" opacity=".25" />
          <rect x="78" y="66" width="84" height="6" rx="3" fill="#14130F" opacity=".25" />
          <rect x="70" y="84" width="100" height="6" rx="3" fill="#6D3BFF" />
          <rect x="78" y="102" width="60" height="6" rx="3" fill="#14130F" opacity=".25" />
          <rect x="150" y="104" width="40" height="30" rx="8" fill="#C6F432" stroke="#14130F" strokeWidth="2.5" />
          <text x="170" y="125" textAnchor="middle" fontSize="15" fontWeight="800" fill="#14130F" fontFamily="Sora, system-ui">Aa</text>
        </>
      )}
    </svg>
  )
}

function ShieldArt() {
  return (
    <svg viewBox="0 0 320 300" aria-hidden="true" className="h-full w-full">
      <circle cx="160" cy="150" r="128" fill="#D5F1DE" />
      <circle cx="160" cy="150" r="92" fill="none" stroke="#14130F" strokeOpacity=".15" strokeWidth="2" strokeDasharray="4 8" />
      <path d="M160 40 L246 74 V146 C246 204 208 242 160 262 C112 242 74 204 74 146 V74 Z" fill="#fff" stroke="#14130F" strokeWidth="3" strokeLinejoin="round" />
      <rect x="124" y="140" width="72" height="62" rx="12" fill="#C6F432" stroke="#14130F" strokeWidth="3" />
      <path d="M138 140 v-18 a22 22 0 0 1 44 0 v18" fill="none" stroke="#14130F" strokeWidth="3" strokeLinecap="round" />
      <circle cx="160" cy="168" r="7" fill="#14130F" />
      <rect x="156.5" y="172" width="7" height="16" rx="3" fill="#14130F" />
    </svg>
  )
}

function FormatGlyph({ label, color }) {
  const ui = useKoreanCopy()
  return (
    <svg viewBox="0 0 64 76" aria-hidden="true" className="h-16 w-14">
      <path d="M6 8 a6 6 0 0 1 6 -6 h30 l16 16 v50 a6 6 0 0 1 -6 6 H12 a6 6 0 0 1 -6 -6z" fill="#fff" stroke="#14130F" strokeWidth="2.5" strokeLinejoin="round" />
      <path d="M42 2 v14 a2 2 0 0 0 2 2 h14" fill="#F1EEE6" stroke="#14130F" strokeWidth="2.5" strokeLinejoin="round" />
      <rect x="6" y="36" width="52" height="20" rx="4" fill={color} stroke="#14130F" strokeWidth="2.5" />
      <text x="32" y="51" textAnchor="middle" fontSize="11" fontWeight="800" fill="#fff" fontFamily="Sora, system-ui">{ui(label)}</text>
    </svg>
  )
}


function Tile({ tool, locale }) {
  const ui = useKoreanCopy()
  const tone = TONES[TONE_BY_HREF[tool.href] || "sand"]
  const { Icon } = tool
  const dark = (TONE_BY_HREF[tool.href] || "sand") === "ink"
  return (
    <Link prefetch={false}
      href={hrefFor(tool.href, locale)}
      locale={false}
      className={`group flex h-full min-h-[132px] flex-col justify-between rounded-[24px] p-4 transition duration-200 hover:-translate-y-0.5 hover:shadow-[0_16px_36px_-16px_rgba(20,19,15,0.4)] motion-reduce:transition-none motion-reduce:hover:translate-y-0 focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-[#14130F] focus-visible:ring-offset-2 focus-visible:ring-offset-[#F7F5F0] ${tone.tile}`}
    >
      <div className="flex items-start justify-between">
        <span className={`flex h-10 w-10 items-center justify-center rounded-xl ${tone.chip}`}><Icon aria-hidden="true" className="h-5 w-5" /></span>
        <span className="flex items-center gap-1.5">
          {tool.isNew && <span className="rounded-full bg-[#C6F432] px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-[#14130F]">{tool.badge}</span>}
          <ArrowUpRight aria-hidden="true" className={`h-4 w-4 opacity-40 transition group-hover:opacity-100 ${dark ? "text-white" : INK}`} />
        </span>
      </div>
      <div className="mt-4">
        <span className="block text-[15px] font-bold leading-tight tracking-tight">{ui(tool.name)}</span>
        <span className={`mt-0.5 block text-xs ${dark ? "text-white/70" : "text-[#14130F]/65"}`}>{tool.shortDesc}</span>
      </div>
    </Link>
  )
}

export default function HomePage() {
  const ui = useKoreanCopy()
  const { t, locale } = useTranslations()
  const pickerRef = useRef(null)
  const [hasSelection, setHasSelection] = useState(false)
  const { user, loading } = useAuth()
  const planLabel = loading ? '…' : ({
    starter: 'Starter', pro: 'Pro', agency: 'Agency', enterprise: 'Enterprise',
  }[user?.plan] || t('common.free'))
  const [query, setQuery] = useState('')
  const { contains } = useFilter({ sensitivity: 'base' })
  const { sections, story, faqs, premFeatures, premIncludes } = useNamespaceMessages('homepage')

  const tools = [
    { name: t('nav.mergePdf'), shortDesc: t('homepage.tools.merge-pdf'), href: "/merge-pdf", Icon: Merge, gradient: "from-blue-500 to-sky-500" },
    { name: t('nav.splitPdf'), shortDesc: t('homepage.tools.split-pdf'), href: "/split-pdf", Icon: Scissors, gradient: "from-cyan-500 to-teal-500" },
    { name: t('nav.compressPdf'), shortDesc: t('homepage.tools.compress-pdf'), href: "/compress-pdf", Icon: Gauge, gradient: "from-emerald-500 to-green-500" },
    { name: t('nav.pdfToWord'), shortDesc: t('homepage.tools.pdf-to-word'), href: "/pdf-to-word", Icon: FileText, gradient: "from-blue-500 to-cyan-500" },
    { name: t('nav.pdfToText'), shortDesc: t('homepage.tools.pdf-to-text'), href: "/pdf-to-text", Icon: FileText, gradient: "from-blue-500 to-cyan-500", isNew: true },
    { name: t('nav.wordToPdf'), shortDesc: t('homepage.tools.word-to-pdf'), href: "/word-to-pdf", Icon: FileText, gradient: "from-indigo-500 to-blue-500" },
    { name: t('nav.pdfToExcel'), shortDesc: t('homepage.tools.pdf-to-excel'), href: "/pdf-to-excel", Icon: Table, gradient: "from-green-500 to-emerald-500" },
    { name: t('nav.excelToPdf'), shortDesc: t('homepage.tools.excel-to-pdf'), href: "/excel-to-pdf", Icon: Table, gradient: "from-teal-500 to-green-500" },
    { name: t('nav.pdfToPpt'), shortDesc: t('homepage.tools.pdf-to-ppt'), href: "/pdf-to-ppt", Icon: Presentation, gradient: "from-blue-500 to-cyan-500" },
    { name: t('nav.pptToPdf'), shortDesc: t('homepage.tools.ppt-to-pdf'), href: "/ppt-to-pdf", Icon: Presentation, gradient: "from-cyan-500 to-blue-500" },
    { name: t('nav.pdfToJpg'), shortDesc: t('homepage.tools.pdf-to-jpg'), href: "/pdf-to-jpg", Icon: FileImage, gradient: "from-yellow-500 to-cyan-500" },
    { name: t('nav.jpgToPdf'), shortDesc: t('homepage.tools.jpg-to-pdf'), href: "/jpg-to-pdf", Icon: FileImage, gradient: "from-pink-500 to-sky-500" },
    { name: t('nav.pngToPdf'), shortDesc: t('homepage.tools.png-to-pdf'), href: "/png-to-pdf", Icon: FileImage, gradient: "from-cyan-500 to-teal-500" },
    { name: t('nav.pdfToPng'), shortDesc: t('homepage.tools.pdf-to-png'), href: "/pdf-to-png", Icon: FileImage, gradient: "from-violet-500 to-purple-500" },
    { name: t('nav.compressImage'), shortDesc: t('homepage.tools.compress-image'), href: "/compress-image", Icon: FileImage, gradient: "from-fuchsia-500 to-sky-500" },
    { name: t('nav.compressImage20kb'), shortDesc: t('homepage.tools.compress-image-to-20kb'), href: "/compress-image-to-20kb", Icon: Gauge, gradient: "from-blue-500 to-indigo-500" },
    { name: t('nav.compressImage50kb'), shortDesc: t('homepage.tools.compress-image-to-50kb'), href: "/compress-image-to-50kb", Icon: Gauge, gradient: "from-indigo-500 to-blue-600" },
    { name: t('nav.compressImage100kb'), shortDesc: t('homepage.tools.compress-image-to-100kb'), href: "/compress-image-to-100kb", Icon: Gauge, gradient: "from-blue-600 to-sky-500" },
    { name: t('nav.webpToPng'), shortDesc: t('homepage.tools.webp-to-png'), href: "/webp-to-png", Icon: FileImage, gradient: "from-teal-500 to-emerald-500" },
    { name: t('nav.pngToWebp'), shortDesc: t('homepage.tools.png-to-webp'), href: "/png-to-webp", Icon: FileImage, gradient: "from-lime-500 to-green-500" },
    { name: t('nav.heicToJpg'), shortDesc: t('homepage.tools.heic-to-jpg'), href: "/heic-to-jpg", Icon: FileImage, gradient: "from-orange-500 to-amber-500" },
    { name: t('nav.heicToPng'), shortDesc: t('homepage.tools.heic-to-png'), href: "/heic-to-png", Icon: FileImage, gradient: "from-teal-500 to-cyan-500" },
    { name: t('nav.unlockPdf'), shortDesc: t('homepage.tools.unlock-pdf'), href: "/unlock-pdf", Icon: Lock, gradient: "from-amber-500 to-orange-500" },
    { name: t('nav.rotatePdf'), shortDesc: t('homepage.tools.rotate-pdf'), href: "/rotate-pdf", Icon: RotateCw, gradient: "from-indigo-500 to-blue-500" },
    { name: t('nav.organizePdf'), shortDesc: t('homepage.tools.organize-pdf'), href: "/organize-pdf", Icon: LayoutGrid, gradient: "from-indigo-500 to-blue-500", isNew: true },
    { name: t('nav.addPageNumbers'), shortDesc: t('homepage.tools.add-page-numbers'), href: "/add-page-numbers", Icon: Hash, gradient: "from-indigo-500 to-blue-500", isNew: true },
    { name: t('nav.protectPdf'), shortDesc: t('homepage.tools.protect-pdf'), href: "/protect-pdf", Icon: Lock, gradient: "from-emerald-500 to-teal-500" },
    { name: t('nav.redactPdf'), shortDesc: t('homepage.tools.redact-pdf'), href: "/redact-pdf", Icon: EyeOff, gradient: "from-slate-600 to-slate-800", isNew: true },
    { name: t('nav.ocrPdf'), shortDesc: t('homepage.tools.ocr-pdf'), href: "/ocr-pdf", Icon: ScanText, gradient: "from-violet-500 to-purple-500", isNew: true },
    { name: t('nav.addWatermarkPdf'), shortDesc: t('navDesc.addWatermarkPdf'), href: "/add-watermark-pdf", Icon: Stamp, gradient: "from-indigo-500 to-blue-500", isNew: true },
    { name: t('nav.signPdf'), shortDesc: t('navDesc.signPdf'), href: "/sign-pdf", Icon: PenLine, gradient: "from-blue-600 to-indigo-700", isNew: true },
    { name: t('nav.editPdf'), shortDesc: t('homepage.tools.edit-pdf'), href: "/edit-pdf", Icon: PenLine, gradient: "from-blue-600 to-slate-900", isNew: true },
  ]

  const ctaText = t('homepage.ctaText')
  const badgeText = t('homepage.badgeText')

  const featuredTools = [
    {
      name: t('nav.editPdf'), href: "/edit-pdf", Icon: PenLine, gradient: "from-blue-600 to-slate-900",
      longDesc: t('homepage.featured.edit'), ctaText, badgeText,
    },
    {
      name: t('nav.redactPdf'), href: "/redact-pdf", Icon: EyeOff, gradient: "from-slate-600 to-slate-800",
      longDesc: t('homepage.featured.redact'), ctaText, badgeText,
    },
    {
      name: t('nav.ocrPdf'), href: "/ocr-pdf", Icon: ScanText, gradient: "from-violet-500 to-purple-500",
      longDesc: t('homepage.featured.ocr'), ctaText, badgeText,
    },
  ]

  const router = useLocalizedRouter()

  const searchTools = tools.map((x, i) => ({ ...x, id: String(i) }))
  const normalizedQuery = searchText(query.trim())
  const matches = searchTools.filter(x => contains(searchText(x.name + ' ' + x.shortDesc), normalizedQuery))

  // Task shortcuts shown next to the search box + the full list grouped by job.
  const photoName = t('homepage.photoName')
  const photoDesc = t('homepage.photoDesc')
  const byHref = (h) => searchTools.find((x) => x.href === h)
  const shortcuts = [
    byHref('/compress-pdf'),
    byHref('/merge-pdf'),
    byHref('/pdf-to-word'),
    { ...byHref('/compress-image-to-50kb'), name: photoName, shortDesc: photoDesc },
  ].filter((x) => x && x.href)
  const GROUPS = [
    { title: t('homepage.groups.convert'),
      hrefs: ['/pdf-to-word', '/pdf-to-text', '/word-to-pdf', '/pdf-to-excel', '/excel-to-pdf', '/pdf-to-ppt', '/ppt-to-pdf', '/pdf-to-jpg', '/pdf-to-png', '/jpg-to-pdf', '/png-to-pdf', '/ocr-pdf'] },
    { title: t('homepage.groups.organize'),
      hrefs: ['/merge-pdf', '/split-pdf', '/organize-pdf', '/rotate-pdf', '/add-page-numbers', '/compress-pdf'] },
    { title: t('homepage.groups.editSecure'),
      hrefs: ['/edit-pdf', '/sign-pdf', '/add-watermark-pdf', '/redact-pdf', '/protect-pdf', '/unlock-pdf'] },
    { title: t('homepage.groups.images'),
      hrefs: ['/compress-image', '/compress-image-to-20kb', '/compress-image-to-50kb', '/compress-image-to-100kb', '/webp-to-png', '/png-to-webp', '/heic-to-jpg', '/heic-to-png'] },
  ].map((g) => ({ ...g, items: g.hrefs.map(byHref).filter(Boolean) }))
  // anything not listed above still shows up, so a newly added tool is never hidden
  const grouped = new Set(GROUPS.flatMap((g) => g.hrefs))
  const ungrouped = tools.filter((x) => !grouped.has(x.href))
  if (ungrouped.length) GROUPS[GROUPS.length - 1].items.push(...ungrouped)
  const formats = [
    { name: "PDF", formats: "PDF", label: "PDF", color: "#D6293E" },
    { name: "Word", formats: "DOC, DOCX", label: "DOC", color: "#2B5BFF" },
    { name: "Excel", formats: "XLS, XLSX, CSV", label: "XLS", color: "#0F8F4F" },
    { name: "PowerPoint", formats: "PPT, PPTX", label: "PPT", color: "#B86A00" },
    { name: sections.fmtImages, formats: "JPG, PNG, WebP", label: "JPG", color: "#6D3BFF" },
    { name: "iPhone", formats: "HEIC, HEIF", label: "HEIC", color: "#14130F" },
  ]
  const whyCards = [
    { Icon: Shield, tone: "green", title: sections.why1t, desc: sections.why1d },
    { Icon: Zap, tone: "amber", title: sections.why2t, desc: sections.why2d },
    { Icon: Award, tone: "blue", title: sections.why3t, desc: sections.why3d },
  ]
  const secItems = [
    { Icon: Shield, tone: "green", title: sections.sec1t, desc: sections.sec1d },
    { Icon: Clock, tone: "blue", title: t("limits.privacy.inline"), desc: retentionSummary(t) },
    { Icon: Lock, tone: "ink", title: sections.sec3t, desc: sections.sec3d },
    { Icon: Users, tone: "violet", title: sections.sec4t, desc: sections.sec4d },
  ]

  return (
    <>
      <SEOHead title={t('seo.home.title')} description={t('seo.home.description')} keywords={t('seo.home.keywords')} pathname="" locale={locale} />
      <Layout>
        <div className={`bg-[#F7F5F0] ${INK}`} style={{ fontFamily: "'Sora','Instrument Sans',system-ui,sans-serif" }}>
          {/* HERO */}
          {/* HOMEPAGE HEADER AD — directly under the site header (moved up from below the hero on
              2026-10-16: it sat below the fold and was rarely seen). Hidden for paid users; the box
              collapses to nothing when the ad slot comes back empty. */}
          <div className="px-4 pt-3 sm:px-6">
            <div className="mx-auto max-w-6xl">
              <HeaderAd />
            </div>
          </div>

          <section className="mx-auto max-w-6xl px-4 pb-12 pt-12 sm:px-6 md:pt-16">
            <div className="grid items-center gap-10 lg:grid-cols-[1.05fr,0.95fr] lg:gap-14">
              <div>
                <h1 className="mb-5 text-[2.6rem] font-extrabold leading-[1.04] tracking-[-0.03em] sm:text-6xl md:text-[4rem]">
                  {sections.h1a}
                  <span className="mt-1 block text-[#2B5BFF]">{sections.h1b}</span>
                </h1>
                <p className="mb-5 max-w-lg text-lg leading-relaxed text-[#14130F]/70">{ui(sections.sub)}</p>

                <ul className="mb-6 flex flex-wrap gap-2">
                  {[{ I: Shield, x: sections.pill1 }, { I: Zap, x: sections.pill2 }, { I: Clock, x: t('limits.privacy.inline') }].map(({ I, x }, i) => (
                    <li key={i} className="flex items-center gap-1.5 rounded-full border border-[#14130F]/15 bg-white px-3 py-1.5 text-xs font-semibold">
                      <I aria-hidden="true" className="h-3.5 w-3.5" />{x}
                    </li>
                  ))}
                </ul>

                <ComboBox
                  items={matches.length ? matches : shortcuts}
                  onInputChange={setQuery}
                  menuTrigger="focus"
                  allowsEmptyCollection
                  onSelectionChange={(key) => { const x = searchTools.find((y) => y.id === key); if (x) router.push(x.href) }}
                  className="mb-6 w-full max-w-md"
                >
                  <Label className="sr-only">{sections.search}</Label>
                  <div className="relative">
                    <Search aria-hidden="true" className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-[#14130F]/50" />
                    <Input placeholder={sections.search} className="h-12 w-full rounded-full border-2 border-[#14130F] bg-white pl-12 pr-4 text-base placeholder:text-[#14130F]/45 focus:outline-none data-[focus-visible]:ring-4 data-[focus-visible]:ring-[#C6F432]" />
                  </div>
                  <Popover className="w-[--trigger-width] overflow-hidden rounded-3xl border-2 border-[#14130F] bg-white shadow-[0_24px_60px_-20px_rgba(20,19,15,0.45)]">
                    {!matches.length && (
                      <p role="status" className="border-b border-black/10 px-4 py-3 text-sm text-slate-700">
                        {sections.noResults}
                      </p>
                    )}
                    <ListBox className="max-h-72 overflow-auto p-2 outline-none">
                      {(x) => (
                        <ListBoxItem id={x.id} textValue={`${x.name} ${x.shortDesc}`} className="flex cursor-pointer items-center gap-3 rounded-2xl px-3 py-2 outline-none data-[focused]:bg-[#F1EEE6]">
                          <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${TONES[TONE_BY_HREF[x.href] || "sand"].chip}`}><x.Icon aria-hidden="true" className="h-4 w-4" /></span>
                          <span className="min-w-0"><span className="block truncate text-sm font-bold">{x.name}</span><span className="block truncate text-xs text-[#14130F]/60">{x.shortDesc}</span></span>
                        </ListBoxItem>
                      )}
                    </ListBox>
                  </Popover>
                </ComboBox>

                <ul className="-mt-3 mb-6 flex max-w-xl flex-wrap gap-2" aria-label={sections.search}>
                  {shortcuts.map((x) => (
                    <li key={x.href}>
                      <Link prefetch={false}
                        href={hrefFor(x.href, locale)}
                        locale={false}
                        className="inline-flex items-center gap-1.5 rounded-full border-2 border-[#14130F] bg-white px-3.5 py-1.5 text-xs font-bold transition hover:bg-[#C6F432] focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-[#14130F] focus-visible:ring-offset-2"
                      >
                        <x.Icon aria-hidden="true" className="h-3.5 w-3.5" />{x.name}
                      </Link>
                    </li>
                  ))}
                </ul>

                <div className="mb-8 flex flex-wrap items-center gap-3">
                  <button type="button" onClick={() => pickerRef.current?.click()} className="group inline-flex items-center gap-2 rounded-full bg-[#14130F] px-6 py-3.5 text-sm font-semibold text-white transition hover:bg-[#2B5BFF] focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-[#14130F] focus-visible:ring-offset-2 focus-visible:ring-offset-[#F7F5F0]">
                    <span>{sections.start}</span><ArrowRight aria-hidden="true" className="h-4 w-4 transition group-hover:translate-x-0.5" />
                  </button>
                  <Link prefetch={false} href="#tools" className="inline-flex items-center gap-1.5 rounded-full border-2 border-[#14130F] px-5 py-3 text-sm font-semibold transition hover:bg-white focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-[#14130F] focus-visible:ring-offset-2 focus-visible:ring-offset-[#F7F5F0]">
                    {sections.viewAll}
                  </Link>
                  <Link prefetch={false} href="/pricing" className="px-3 py-3 text-sm font-semibold text-[#14130F]/65 underline-offset-4 hover:text-[#14130F] hover:underline">{t('nav.pricing')}</Link>
                </div>

                <dl className="flex items-center gap-10 border-t border-[#14130F]/15 pt-6">
                  {[{ v: String(tools.length), l: sections.statTools }, { v: String(router.locales.length), l: sections.statLang }, { v: planLabel, l: sections.statPlan }].map((s, i) => (
                    <div key={i}><dd className="text-2xl font-extrabold leading-none tracking-tight">{s.v}</dd><dt className="mt-1 text-[11px] font-semibold uppercase tracking-wider text-[#14130F]/55">{s.l}</dt></div>
                  ))}
                </dl>
              </div>

              <div className="relative mx-auto w-full max-w-md lg:max-w-none">
                <div className="relative aspect-[5/4] w-full overflow-hidden rounded-[36px] bg-[#EFEAE0]"><HeroArt /></div>
                <div className="relative z-10 -mt-24 px-4 sm:-mt-28 sm:px-8">
                  <div className="rounded-[28px] border-2 border-[#14130F] bg-white p-5 shadow-[0_28px_60px_-24px_rgba(20,19,15,0.5)]">
                    <div className="mb-3 flex items-center justify-between">
                      <span className="text-xs font-bold uppercase tracking-wider text-[#14130F]/50">smallpdf.us</span>
                      <span className="rounded-full bg-[#D5F1DE] px-2.5 py-0.5 text-[11px] font-bold text-green-800">{planLabel}</span>
                    </div>
                    <HeroUpload pickerRef={pickerRef} onSelectionChange={setHasSelection} />
                    {!hasSelection && <div className="mt-3 border-t pt-3">
                      <div className="flex flex-wrap items-center gap-2 text-xs font-semibold">
                        <span className="rounded bg-[#FFE9B8] px-2 py-1 uppercase">{t('homepage.upload.demo')}</span>
                        {sections.done}
                      </div>
                      <ul className="mt-2 space-y-2">
                        {[{ name: 'Q3-report-final-v2.pdf', size: '2.4 MB' }, { name: 'contract-draft3.docx', size: '340 KB' }].map((f) => (
                          <li key={f.name} className="flex items-center gap-2.5 rounded-xl bg-[#F7F5F0] px-3 py-2">
                            <FileText aria-hidden="true" className="h-4 w-4 shrink-0 text-[#D6293E]" />
                            <span className="flex-1 truncate text-xs font-semibold">{f.name}</span>
                            <span className="text-[11px] text-[#14130F]/50">{f.size}</span>
                            <Check aria-hidden="true" className="h-4 w-4 shrink-0 text-[#0F8F4F]" />
                          </li>
                        ))}
                      </ul>
                    </div>}
                    <p className="mt-3 text-xs leading-relaxed text-slate-600">
                      {loading ? retentionSummary(t) : <RetentionDetails />}
                    </p>
                  </div>
                </div>
              </div>
            </div>
          </section>

          {/* FEATURED */}
          <section className="bg-[#14130F] px-4 py-14 text-white sm:px-6">
            <div className="mx-auto max-w-6xl">
              <div className="mb-9 text-center">
                <span className="mb-3 inline-flex items-center gap-1.5 rounded-full bg-[#C6F432] px-3 py-1 text-xs font-bold uppercase tracking-wide text-[#14130F]"><Sparkles aria-hidden="true" className="h-3.5 w-3.5" />{sections.launched}</span>
                <h2 className="mb-2 text-2xl font-extrabold tracking-tight sm:text-4xl">{sections.featH}</h2>
                <p className="mx-auto max-w-lg text-white/65">{sections.featSub}</p>
              </div>
              <ul className="grid gap-4 sm:grid-cols-3">
                {featuredTools.map((tool) => {
                  const st = FEATURED_STYLE[tool.href] || { kind: "edit", tone: "blue" }
                  return (
                    <li key={tool.href}>
                      <Link prefetch={false} href={hrefFor(tool.href, locale)} locale={false} className="group flex h-full flex-col overflow-hidden rounded-[28px] bg-white text-[#14130F] transition hover:-translate-y-1 focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-[#C6F432] focus-visible:ring-offset-2 focus-visible:ring-offset-[#14130F]">
                        <div className={`relative h-44 ${TONES[st.tone].tile}`}>
                          <ToolArt kind={st.kind} />
                          <span className="absolute right-4 top-4 rounded-full bg-[#C6F432] px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wide">{tool.badgeText}</span>
                        </div>
                        <div className="flex flex-1 flex-col p-5">
                          <h3 className="text-lg font-bold tracking-tight">{ui(tool.name)}</h3>
                          <p className="mb-4 mt-1 flex-1 text-sm leading-snug text-[#14130F]/65">{tool.longDesc}</p>
                          <span className="inline-flex items-center gap-1 text-sm font-bold group-hover:gap-2">{tool.ctaText} <ArrowRight aria-hidden="true" className="h-4 w-4" /></span>
                        </div>
                      </Link>
                    </li>
                  )
                })}
              </ul>
            </div>
          </section>

          {/* ALL TOOLS */}
          <section id="tools" className="mx-auto max-w-6xl px-4 py-14 sm:px-6">
            <div className="mb-9 text-center">
              <h2 className="mb-2 text-2xl font-extrabold tracking-tight sm:text-4xl">{sections.allH}</h2>
              <p className="text-[#14130F]/65">{sections.allSub}</p>
            </div>
            <div className="space-y-10">
              {GROUPS.map((g) => (
                <div key={g.title} role="group" aria-labelledby={`grp-${g.hrefs[0].slice(1)}`}>
                  <h3 id={`grp-${g.hrefs[0].slice(1)}`} className="mb-4 text-lg font-extrabold tracking-tight sm:text-xl">{ui(g.title)}</h3>
                  <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
                    {g.items.map((tool) => <li key={tool.href}><Tile tool={{ ...tool, badge: badgeText }} locale={locale} /></li>)}
                  </ul>
                </div>
              ))}
            </div>
          </section>

          {/* FILE FORMATS */}
          <section className="bg-white px-4 py-14 sm:px-6">
            <div className="mx-auto max-w-6xl">
              <div className="mb-9 text-center">
                <h2 className="mb-2 text-2xl font-extrabold tracking-tight sm:text-4xl">{sections.fmtH}</h2>
                <p className="mx-auto max-w-lg text-[#14130F]/65">{sections.fmtSub}</p>
              </div>
              <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
                {formats.map((f, i) => (
                  <li key={i} className="flex flex-col items-center rounded-[24px] border-2 border-[#14130F]/10 bg-[#F7F5F0] px-3 py-5 text-center transition hover:border-[#14130F]">
                    <FormatGlyph label={ui(f.label)} color={f.color} />
                    <h3 className="mt-3 text-sm font-bold">{f.name}</h3>
                    <p className="text-[11px] text-[#14130F]/60">{f.formats}</p>
                  </li>
                ))}
              </ul>
            </div>
          </section>

          {/* WHY */}
          <section className="mx-auto max-w-5xl px-4 py-14 sm:px-6">
            <div className="mb-9 text-center">
              <h2 className="mb-2 text-2xl font-extrabold tracking-tight sm:text-4xl">{sections.whyH}</h2>
              <p className="text-[#14130F]/65">{sections.whySub}</p>
            </div>
            <ul className="grid gap-4 md:grid-cols-3">
              {whyCards.map((f, i) => (
                <li key={i} className={`rounded-[28px] p-6 ${TONES[f.tone].tile}`}>
                  <span className={`mb-4 flex h-12 w-12 items-center justify-center rounded-2xl ${TONES[f.tone].chip}`}><f.Icon aria-hidden="true" className="h-6 w-6" /></span>
                  <h3 className="mb-2 text-lg font-bold">{ui(f.title)}</h3>
                  <p className="text-sm leading-relaxed text-[#14130F]/75">{ui(f.desc)}</p>
                </li>
              ))}
            </ul>
          </section>

          {/* SECURITY */}
          <section className="bg-white px-4 py-14 sm:px-6">
            <div className="mx-auto grid max-w-6xl items-center gap-10 lg:grid-cols-2">
              <div className="relative mx-auto aspect-[16/15] w-full max-w-md">
                <ShieldArt />
                <span className="absolute right-0 top-6 flex items-center gap-1.5 rounded-xl border-2 border-[#14130F] bg-white px-3 py-1.5 text-xs font-bold shadow-md"><Shield aria-hidden="true" className="h-3.5 w-3.5 text-[#0F8F4F]" />{ui("SSL 256-bit")}</span>
                <span className="absolute bottom-8 left-0 flex items-center gap-1.5 rounded-xl border-2 border-[#14130F] bg-white px-3 py-1.5 text-xs font-bold shadow-md"><Check aria-hidden="true" className="h-3.5 w-3.5 text-[#0F8F4F]" />{sections.badgeShare}</span>
                <span className="absolute right-2 top-1/2 flex items-center gap-1.5 rounded-xl border-2 border-[#14130F] bg-[#C6F432] px-3 py-1.5 text-xs font-bold shadow-md"><Clock aria-hidden="true" className="h-3.5 w-3.5" />{t('common.free')} · {t('account.files.hour1')}</span>
              </div>
              <div>
                <h2 className="mb-3 text-2xl font-extrabold tracking-tight sm:text-4xl">{sections.secH}</h2>
                <p className="mb-6 leading-relaxed text-[#14130F]/65">{sections.secP}</p>
                <ul className="space-y-2.5">
                  {secItems.map((x, i) => (
                    <li key={i} className="flex items-start gap-3.5 rounded-2xl border-2 border-[#14130F]/10 bg-[#F7F5F0] p-3.5">
                      <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${TONES[x.tone].chip}`}><x.Icon aria-hidden="true" className="h-5 w-5" /></span>
                      <div><h3 className="text-sm font-bold">{ui(x.title)}</h3><p className="text-xs leading-relaxed text-[#14130F]/60">{ui(x.desc)}</p></div>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          </section>

          {/* WHY WE BUILT THIS */}
          <section className="mx-auto max-w-5xl px-4 py-14 sm:px-6">
            <h2 className="mb-8 text-center text-2xl font-extrabold tracking-tight sm:text-4xl">{sections.builtH}</h2>
            <div className="grid items-start gap-8 rounded-[36px] border-2 border-[#14130F] bg-white p-6 sm:p-10 md:grid-cols-[220px,1fr]">
              <figure className="mx-auto w-44 md:w-full">
                <div className="overflow-hidden rounded-[28px] border-2 border-[#14130F] bg-[#DCE8FF]">
                  <NextImage sizes="(max-width: 640px) 100vw, 480px" src="/team/manikant.webp" alt="Manikant Yadav" width="480" height="480" loading="lazy" decoding="async" className="aspect-square h-auto w-full object-cover" />
                </div>
                <figcaption className="mt-3 text-center text-sm font-bold">Manikant Yadav<span className="block text-xs font-medium text-[#14130F]/55">{t('homepage.authorLocation')}</span></figcaption>
              </figure>
              <div className="space-y-5 text-[15px] leading-[1.8] text-[#14130F]/75" style={{ fontFamily: "'Instrument Sans',system-ui,sans-serif" }}>
                  {story.map((paragraph, i) => <p key={i}>{paragraph}</p>)}
              </div>
            </div>
          </section>

          {/* FAQ */}
          <section className="bg-white px-4 py-14 sm:px-6">
            <div className="mx-auto max-w-3xl">
              <div className="mb-8 text-center">
                <h2 className="mb-2 text-2xl font-extrabold tracking-tight sm:text-4xl">{sections.faqH}</h2>
                <p className="text-[#14130F]/65">{sections.faqSub}</p>
              </div>
              <DisclosureGroup defaultExpandedKeys={["faq-0"]} className="divide-y divide-[#14130F]/15 border-y border-[#14130F]/15">
                {faqs.map((f, i) => (
                  <Disclosure key={i} id={`faq-${i}`}>
                    <Heading className="m-0">
                      <Button slot="trigger" className="group flex w-full items-center justify-between gap-4 py-5 text-left text-base font-bold outline-none data-[focus-visible]:ring-[3px] data-[focus-visible]:ring-[#14130F]">
                        {ui(f.question)}
                        <span aria-hidden="true" className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-[#14130F]/25 transition group-aria-expanded:rotate-180 group-aria-expanded:bg-[#14130F] group-aria-expanded:text-white"><ChevronDown className="h-4 w-4" /></span>
                      </Button>
                    </Heading>
                    <DisclosurePanel><p className="pb-5 pr-10 text-sm leading-relaxed text-[#14130F]/70">{ui(f.answer)}</p></DisclosurePanel>
                  </Disclosure>
                ))}
              </DisclosureGroup>
            </div>
          </section>

          {/* PREMIUM CTA */}
          <section className="px-4 py-14 sm:px-6">
            <div className="relative mx-auto max-w-4xl overflow-hidden rounded-[36px] bg-[#14130F] p-8 text-white md:p-10">
              <div aria-hidden="true" className="absolute -right-16 -top-16 h-64 w-64 rounded-full bg-[#C6F432]/25 blur-3xl" />
              <div className="relative grid items-center gap-8 md:grid-cols-2">
                <div>
                  <span className="mb-5 inline-flex items-center gap-2 rounded-full border border-white/20 bg-white/10 px-3 py-1.5 text-[11px] font-semibold"><Crown aria-hidden="true" className="h-3.5 w-3.5 text-[#C6F432]" />{sections.premBadge}</span>
                  <h2 className="mb-5 text-2xl font-extrabold leading-tight tracking-tight md:text-4xl">{sections.premH}</h2>
                  <ul className="mb-6 space-y-3">
                    {premFeatures.map((x, i) => (
                      <li key={i} className="flex items-center gap-2.5 text-sm font-medium text-white/85"><span className="flex h-5 w-5 items-center justify-center rounded-md bg-[#C6F432]"><Check aria-hidden="true" className="h-3 w-3 text-[#14130F]" /></span>{x}</li>
                    ))}
                  </ul>
                  <Link prefetch={false} href="/pricing" className="group inline-flex items-center gap-2 rounded-full bg-[#C6F432] px-6 py-3 text-sm font-bold text-[#14130F] transition hover:bg-white focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-[#14130F]">
                    <Crown aria-hidden="true" className="h-4 w-4" /><span>{sections.premBtn}</span><ArrowRight aria-hidden="true" className="h-4 w-4 transition group-hover:translate-x-0.5" />
                  </Link>
                </div>
                <div className="rounded-3xl border border-white/15 bg-white/5 p-5">
                  <h3 className="mb-4 flex items-center gap-2 text-base font-bold"><Sparkles aria-hidden="true" className="h-4 w-4 text-[#C6F432]" />{sections.premInc}</h3>
                  <ul className="space-y-2">
                    {premIncludes.map((x, i) => (
                      <li key={i} className="flex items-center gap-2.5 rounded-xl bg-white/5 px-3 py-2 text-xs font-medium text-white/80"><span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-[#C6F432]" />{x}</li>
                    ))}
                  </ul>
                </div>
              </div>
            </div>
          </section>
        </div>
      </Layout>
    </>
  )
}

export async function getStaticProps({ locale }) {
  return {
    props: { messages: getPageMessages(locale, ['homepage']) },
    revalidate: 86400,
  }
}
