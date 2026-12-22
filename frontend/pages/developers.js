import { useKoreanCopy } from '../lib/i18n'
// pages/developers.js — professional PDF API documentation.
import { guides, guideLink } from "../lib/developerGuides"
import { useRouter } from "next/router"
import { useEffect, useState } from "react"
import useDeveloperPlans from '../hooks/useDeveloperPlans'
import DeveloperShell from "../components/DeveloperShell"
import SEOHead from "../components/SEOHead"
import Link from "next/link"
import { useNamespaceMessages } from "../lib/i18n"
import { getPageMessages } from "../lib/i18nLoader"
import {
  ArrowRight, Download, KeyRound, Zap, Shield, Terminal, ChevronRight, Copy, Check,
  Layers, FileText, Lock, Gauge, Boxes, Clock, Calculator, ExternalLink,
} from "lucide-react"

import { apiBase as BASE, example, languages, operations, optionsFor, setup, laravelConfig, sdkDownloads } from '../lib/playground'
// Public Postman workspace with the whole API as a ready-to-run collection.
const POSTMAN_URL = "https://www.postman.com/smallpdf-us/smallpdf-us-pdf-api/overview"

function sample(ep, lang) {
  const op = operations.find(item => item.id === ep.id)
  const params = optionsFor(ep.id, {
    target_kb: ep.id === 'compress-image' ? '50' : '100',
    pages: ep.id === 'reorder-pages' ? '3,1-2' : ep.id === 'delete-pages' ? '2' : '1-3',
    quality: ep.id === 'convert-image' ? '85' : 'high',
  })
  return example(op, params, [], lang)
}

const ERRORS = [
  ['200', 'OK', 'Save the binary response. For size targets, check X-Target-Reached before accepting the result.'],
  ['400', 'BAD_INPUT', 'Check file type, multipart field name, page range and parameter values.'],
  ['404', 'WORKFLOW_NOT_FOUND', 'Check the saved workflow ID and key owner.'],
  ['409', 'WORKFLOW_CHANGED', 'Reload the saved revision and omit steps from the saved request.'],
  ['401', 'NO_API_KEY · BAD_API_KEY', 'Check the server environment and replace revoked keys.'],
  ['403', 'BANNED', 'Contact support about the account status.'],
  ['403', 'OPERATION_DENIED', 'Review key permissions. Each batch operation and every workflow step needs access.'],
  ['400', 'SANDBOX_SYNC_ONLY', 'Add sandbox_jobs=true for async or batch requests. Webhooks require a job.'],
  ['400', 'SANDBOX_KEY_REQUIRED', 'Use a sandbox key with sandbox_jobs=true. Check billing before switching to live.'],
  ['400', 'SANDBOX_UPLOAD', 'Check multipart fields and use up to three files of 2 MiB each.'],
  ['429', 'SANDBOX_LIMIT', 'Wait until midnight UTC. Check Retry-After for the number of seconds remaining.'],
  ['400', 'NO_WEBHOOK', 'Save an HTTPS receiver in Jobs & webhooks, then send a test event.'],
  ['422', 'MALWARE_DETECTED', 'The scanner rejected this upload. Stop processing and review the source file.'],
  ['422', 'TARGET_UNREACHABLE', 'Strict mode could not meet the size limit. Increase target_kb or use best-effort. The failed output is not billed.'],
  ['402', 'INSUFFICIENT_CREDITS', 'Top up prepaid credits or switch to monthly calls before resubmitting.'],
  ['409', 'DUPLICATE_REQUEST', 'This prepaid request is pending or has been charged. Check the dashboard.'],
  ['429', 'QUOTA_EXCEEDED', 'Monthly quota exhausted. Wait for the next UTC month or change plans.'],
  ['500', 'PROCESSING_ERROR', 'Check that the original document opens. If the error persists, search the X-Request-Id in dashboard analytics.'],
  ['503', 'QUEUE_FULL · QUEUE_TIMEOUT', 'Wait for the Retry-After interval before trying again.'],
]

// ── Small components ──────────────────────────────────────────────────────────
function CopyButton({ text }) {
  const ui = useKoreanCopy()
  const [c, setC] = useState(false)
  return (
    <button
      onClick={async () => {
        try { await navigator.clipboard.writeText(text); setC(true) }
        catch { setC('manual') }
        setTimeout(() => setC(false), 2000)
      }}
      className="inline-flex items-center gap-1 text-xs text-slate-300 hover:text-white transition-colors"
    >
      {c === 'manual' ? ui('Select code to copy') : c ? <><Check className="w-3.5 h-3.5" /> {ui("Copied")}</> : <><Copy className="w-3.5 h-3.5" /> {ui("Copy")}</>}
    </button>
  )
}

function DeveloperHero({ d, catalog }) {
  const ui = useKoreanCopy()
  const [language, setLanguage] = useState('cURL')
  const code = example(operations.find(op => op.id === 'compress'), { target_kb: '100' }, [], language)
  return <section className="border-b bg-gradient-to-br from-white via-emerald-50/60 to-teal-100/70">
    <div className="mx-auto max-w-7xl px-5 sm:px-8">
      <div className="grid items-center gap-12 py-14 lg:grid-cols-[0.9fr_1.1fr] lg:py-24">
        <div>
          <div className="inline-flex items-center gap-2 font-mono text-sm font-semibold text-emerald-800">
            <Terminal size={17} /> {d.heroBadge}
          </div>
          <h1 className="mt-5 text-5xl font-extrabold leading-[1.06] tracking-[-0.05em] sm:text-6xl xl:text-7xl">{d.heroTitle}</h1>
          <p className="mt-6 max-w-lg text-lg leading-8 text-slate-600">{d.heroDesc}</p>
          <div className="mt-8 flex flex-wrap gap-3 text-sm font-semibold">
            <Link href="/developers/console/#overview" className="inline-flex items-center gap-3 rounded-lg bg-emerald-700 px-5 py-3.5 text-white hover:bg-emerald-800">{d.heroCtaPrimary}<ArrowRight size={17}/></Link>
            <Link href="/developers/docs/start" className="rounded-lg border border-slate-300 bg-white px-5 py-3.5 hover:border-emerald-700">{d.heroCtaSecondary}</Link>
          </div>
          <p className="mt-5 text-sm text-slate-600">{catalog?.monthlyCalls?.free != null && <>{catalog.monthlyCalls.free} {ui("free calls per month ·")} </>}{operations.length} {ui("endpoints · REST API v1")}</p>
        </div>
        <div dir="ltr" className="min-w-0 overflow-hidden rounded-2xl bg-[#101b2e] text-slate-100 shadow-2xl shadow-teal-950/20">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 px-4 sm:px-6">
            <div className="flex gap-4 text-xs font-semibold sm:text-sm">
              {['cURL', 'Python SDK', 'Node SDK'].map(l => <button key={l} aria-pressed={language === l} onClick={() => setLanguage(l)}
                className={'border-b-2 py-4 ' + (language === l ? 'border-emerald-400 text-emerald-300' : 'border-transparent text-slate-300')}>{l}</button>)}
            </div>
            <CopyButton text={code} />
          </div>
          <div className="p-5 sm:p-7">
            <div className="flex items-center gap-3 font-mono text-sm"><span className="rounded bg-emerald-400/15 px-2 py-1 text-xs font-bold text-emerald-300">POST</span>/api/v1/compress</div>
            <pre className="my-5 overflow-auto text-xs leading-7 sm:text-sm sm:leading-7"><code>{code.split(/("[^"]*")/g).map((part,i) => <span key={i} className={i % 2 ? 'text-emerald-300' : 'text-sky-100'}>{part}</span>)}</code></pre>
            <div className="rounded-xl border border-white/10 bg-white/5 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-300">{ui("Sample output · 100 KB target")} <span className="flex items-center gap-1 text-emerald-300"><Check size={15}/> {ui("Target met")}</span></div>
              <div className="mt-3 flex flex-wrap items-center gap-3 text-lg font-semibold">
                <a download href="/demos/input.pdf" className="text-slate-300 hover:underline">166.9 KB</a><ArrowRight size={18}/>
                <a download href="/demos/signal-report-100kb.pdf" className="flex items-center gap-2 text-emerald-300 hover:underline">53.6 KB <Download size={16}/></a>
              </div>
            </div>
          </div>
        </div>
      </div>
      <div className="grid gap-6 border-t border-emerald-900/10 py-8 sm:grid-cols-2 lg:grid-cols-4">
        {[
          [Terminal, 'Try the playground', 'Run a 100 KB conversion', '/developers/console/?demo=100kb#playground'],
          [Boxes, 'Batch processing', 'Process files in one request', '#batches'],
          [Zap, 'Async jobs', 'Receive signed webhooks', '#async'],
          [Calculator, 'Estimate costs', 'Compare credits and plans', '/api-pricing#calculator'],
        ].map(([Icon, title, desc, href]) => <Link href={href} key={title} className="group flex items-center gap-3">
          <Icon size={38} className="shrink-0 rounded-xl border border-emerald-900/10 bg-white p-2 text-emerald-700"/>
          <span className="text-sm"><strong className="group-hover:text-emerald-700">{ui(title)} ↗</strong><span className="mt-1 block text-slate-600">{ui(desc)}</span></span>
        </Link>)}
      </div>
    </div>
  </section>
}

function CodeBlock({ code, label = "Request" }) {
  const ui = useKoreanCopy()
  return (
    <div className="min-w-0 relative bg-slate-900 rounded-xl overflow-hidden">
      <div className="flex items-center justify-between px-4 py-2 border-b border-slate-700/60">
        <span className="text-[11px] uppercase tracking-wider text-slate-400 font-medium">{ui(label)}</span>
        <CopyButton text={code} />
      </div>
      <pre className="p-4 text-xs leading-relaxed max-h-96 overflow-auto text-slate-100"><code>{code}</code></pre>
    </div>
  )
}

const CAT_ICON = { organize: Layers, convert: FileText, optimize: Gauge, secure: Lock }

export default function Developers({ guide }) {
  const ui = useKoreanCopy()
  const chapter = guides[guide]
  const show = id => !chapter || chapter.sections.includes(id)
  const jump = id => show(id) ? '#' + id : guideLink(id)
  const [lang, setLang] = useState("cURL")
  const requested = useRouter().query.lang
  useEffect(() => {
    if (languages.includes(requested)) setLang(requested)
  }, [requested])
  const [query, setQuery] = useState("")
  const catalog = useDeveloperPlans()
  const d = useNamespaceMessages('developers')

  // Endpoint catalogue — descriptions stay in English (industry standard for API docs)
  const CATEGORIES = [
    { id: "organize", label: d.categories.organize },
    { id: "convert",  label: d.categories.convert  },
    { id: "optimize", label: d.categories.optimize },
    { id: "secure",   label: d.categories.secure   },
  ]

  const ENDPOINTS = [
    {
      id: "merge", name: "Merge PDF", path: "/merge", cat: "organize", multi: true, out: "merged.pdf",
      desc: ui("Combine two or more PDFs into a single document, in the order provided."),
      params: [{ n: "files", t: "file[]", req: true, d: "Two or more PDF files." }],
    },
    {
      id: "split", name: "Split PDF", path: "/split", cat: "organize", out: "split.pdf",
      desc: ui("Split a PDF. Without `pages` you receive a ZIP with one PDF per page; with `pages` you receive a single PDF of just those pages."),
      params: [
        { n: "file", t: "file", req: true, d: "The PDF to split." },
        { n: "pages", t: "string", req: false, d: 'Optional range, e.g. "1,3,5-7".' },
      ],
    },
    {
      id: "rotate", name: "Rotate PDF", path: "/rotate", cat: "organize", out: "rotated.pdf",
      desc: ui("Rotate every page by a multiple of 90 degrees."),
      params: [
        { n: "file", t: "file", req: true, d: "The PDF to rotate." },
        { n: "angle", t: "int", req: false, d: "90, 180 or 270. Default 90." },
      ],
    },
    {
      id: "pdf-to-word", name: "PDF to Word", path: "/pdf-to-word", cat: "convert", out: "converted.docx",
      desc: ui("Convert a PDF into an editable Word (.docx) document with layout preserved."),
      params: [{ n: "file", t: "file", req: true, d: "The PDF to convert." }],
    },
    {
      id: "word-to-pdf", name: "Word to PDF", path: "/word-to-pdf", cat: "convert", out: "converted.pdf",
      desc: ui("Convert a Word document (.doc, .docx, .odt, .rtf) into a PDF."),
      params: [{ n: "file", t: "file", req: true, d: "The document to convert." }],
    },
    {
      id: "pdf-to-jpg", name: "PDF to JPG", path: "/pdf-to-jpg", cat: "convert", out: "pages.zip", zip: true,
      desc: ui("Render each PDF page to a JPG image. Returns a ZIP archive."),
      params: [
        { n: "file", t: "file", req: true, d: "The PDF to convert." },
        { n: "quality", t: "string", req: false, d: "standard (150dpi) · high (300) · maximum (600)." },
      ],
    },
    {
      id: "pdf-to-png", name: "PDF to PNG", path: "/pdf-to-png", cat: "convert", out: "pages.zip", zip: true,
      desc: ui("Render each PDF page to a PNG image. Returns a ZIP archive."),
      params: [
        { n: "file", t: "file", req: true, d: "The PDF to convert." },
        { n: "quality", t: "string", req: false, d: "standard · high · maximum." },
      ],
    },
    {
      id: "jpg-to-pdf", name: "JPG to PDF", path: "/jpg-to-pdf", cat: "convert", multi: true, out: "images.pdf",
      desc: ui("Combine one or more JPG images into a single PDF (one image per page)."),
      params: [{ n: "files", t: "file[]", req: true, d: "One or more JPG images." }],
    },
    {
      id: "png-to-pdf", name: "PNG to PDF", path: "/png-to-pdf", cat: "convert", multi: true, out: "images.pdf",
      desc: ui("Combine one or more PNG images into a single PDF (one image per page)."),
      params: [{ n: "files", t: "file[]", req: true, d: "One or more PNG images." }],
    },
    {
      id: "compress", name: "Compress PDF", path: "/compress", cat: "optimize", out: "compressed.pdf",
      desc: "Reduce a PDF's file size. Lossless by default; add `target_kb` to get a PDF under that size (e.g. 100 KB for upload forms). Headers X-Target-Reached and X-Min-Size-KB tell you if it fit.",
      params: [
        { n: "file", t: "file", req: true, d: "The PDF to compress." },
        { n: "target_kb", t: "int", req: false, ex: "100", d: "Optional. Maximum output size in KB (5 to 500000)." },
        { n: "target_mode", t: "string", d: "best-effort (default) or strict with target_kb. Strict returns 422 if the size limit cannot be met." },
      ],
    },
    {
      id: "compress-image", name: "Compress Image", path: "/compress-image", cat: "optimize", out: "photo-50kb.jpg", inExt: "jpg",
      desc: ui("Compress a JPG, PNG or WebP image, same format out. With `target_kb` you get the sharpest image under that size: quality first, then pixel size. Built for photo and signature uploads with a KB limit."),
      params: [
        { n: "file", t: "file", req: true, d: "The image (JPG, PNG or WebP)." },
        { n: "target_kb", t: "int", req: false, ex: "50", d: "Optional. Maximum output size in KB (5 to 500000)." },
        { n: "target_mode", t: "string", d: "best-effort (default) or strict with target_kb. Strict returns 422 if the size limit cannot be met." },
        { n: "quality", t: "int", req: false, ex: null, d: "Used when target_kb is not set: 10 to 95, default 75." },
      ],
    },
    {
      id: "protect", name: "Protect PDF", path: "/protect", cat: "secure", out: "protected.pdf",
      desc: ui("Encrypt a PDF with AES-256 so it can only be opened with the password."),
      params: [
        { n: "file", t: "file", req: true, d: "The PDF to protect." },
        { n: "password", t: "string", req: true, d: "Password required to open the file." },
      ],
    },
    ...[
      ['pdf-info', 'organize', 'info.json', 'Return JSON containing page_count, size_bytes, title, author, subject, producer and page dimensions in points with rotation in degrees. Up to 500 pages.', []],
      ['thumbnail', 'convert', 'thumbnail.png', 'Render a single PDF page as a PNG preview. Up to 500 pages.', [
        { n: 'page', t: 'int', d: 'Page number starting at 1. Default 1.' },
        { n: 'size', t: 'int', d: 'Longest edge in pixels, 32–2048. Default 320.' }]],
      ['extract-pages', 'organize', 'pages.pdf', 'Copy selected pages into a new PDF in the requested order. Up to 500 pages.', [
        { n: 'pages', t: 'string', req: true, d: 'One-based list or ranges such as 3,1-2. No duplicates.' }]],
      ['delete-pages', 'organize', 'pages.pdf', 'Create a PDF without the listed pages. Up to 500 pages.', [
        { n: 'pages', t: 'string', req: true, d: 'Pages to remove, e.g. 2,4-6. Keep at least one page.' }]],
      ['reorder-pages', 'organize', 'pages.pdf', 'Change the order of up to 500 PDF pages.', [
        { n: 'pages', t: 'string', req: true, d: 'Include every page exactly once, e.g. 3,1-2 for a three-page PDF.' }]],
      ['page-numbers', 'organize', 'numbered.pdf', 'Add visible page numbers to up to 500 PDF pages.', [
        { n: 'start', t: 'int', d: 'First number, 1–999999. Default 1.' },
        { n: 'position', t: 'string', d: 'bottom-center (default), bottom-right, top-center or top-right.' }]],
      ['excel-to-pdf', 'convert', 'document.pdf', 'Convert an Excel or OpenDocument spreadsheet to PDF using its print settings.', []],
      ['ppt-to-pdf', 'convert', 'document.pdf', 'Convert PowerPoint or OpenDocument slides to PDF.', []],
      ['convert-image', 'convert', 'converted.webp', 'Convert a still JPEG, PNG or WebP image up to 50 megapixels. JPEG output uses a white background.', [
        { n: 'output_format', t: 'string', d: 'webp (default), jpg or png.' },
        { n: 'quality', t: 'int', d: 'JPEG and WebP quality from 10 to 100. Default 85.' }]],
      ['html-to-pdf', 'convert', 'document.pdf', 'Static UTF-8 HTML up to 2 MiB and 100 pages. Supports headings, tables and basic inline styles. Scripts, images, stylesheets and external resources are omitted.', [
        { n: 'page_size', t: 'string', d: 'a4 (default) or letter.' }]],
      ['pdf-to-excel', 'convert', 'tables.xlsx', 'Extract tables into an Excel workbook. Up to 100 pages. For scans, run OCR first.', []],
      ['pdf-to-text', 'convert', 'document.txt', 'Extract embedded text as UTF-8. Up to 500 pages. For scans, run OCR first.', []],
      ['ocr-pdf', 'convert', 'searchable.pdf', 'Add a searchable text layer to scanned pages. Keeps pages that already contain text. Up to 20 pages.', [
        { n: 'language', t: 'string', d: 'eng (default) or eng+hin for English and Hindi.' }]],
      ['resize-image', 'optimize', 'resized.jpg', 'Resize a still JPEG, PNG or WebP. Keeps the format and aspect ratio. Set width, height or both. Both sides are capped at 8192 px. Maximum 50 megapixels input.', [
        { n: 'width', t: 'int', d: 'Maximum width in pixels, 1–8192.' },
        { n: 'height', t: 'int', d: 'Maximum height in pixels, 1–8192.' }]],
      ['watermark-pdf', 'organize', 'watermarked.pdf', 'Add a diagonal text watermark to every page. Up to 500 pages.', [
        { n: 'text', t: 'string', d: '1–100 printable ASCII characters. Defaults to CONFIDENTIAL.' },
        { n: 'opacity', t: 'int', d: 'Opacity from 1 to 100 percent. Defaults to 25.' }]],
    ].map(([id, cat, out, desc, fields]) => {
      const op = operations.find(item => item.id === id)
      return { id, name: op.title, path: '/' + id, cat, out, desc,
        params: [{ n: 'file', t: 'file', req: true, d: ui('Upload one file (') + op.accept + ').' }, ...fields] }
    }),
  ]

  const matches = ENDPOINTS.filter(ep =>
    [ep.name, '/api/v1' + ep.path, ep.cat, ...ep.params.map(p => p.n)].join(' ').toLowerCase().includes(query.trim().toLowerCase()))
  const tabs = <div className="flex flex-wrap gap-1 bg-slate-100 rounded-lg p-1">
    {languages.map(l => <button type="button" key={l} aria-pressed={lang === l} onClick={() => setLang(l)}
      className={'px-2.5 py-1.5 rounded-md text-sm font-medium ' + (lang === l ? 'bg-white shadow text-slate-900' : 'text-slate-600 hover:text-slate-900')}>
      {l}
    </button>)}
  </div>

  const structuredData = {
    "@context": "https://schema.org",
    "@type": "TechArticle",
    "headline": "SmallPDF.us PDF API Documentation",
    "description": "REST API to merge, split, rotate, compress, protect and convert PDF, Word and image files. Authenticate with an API key.",
  }

  return (
    <DeveloperShell>
      <SEOHead
        title={chapter ? ui(chapter.title) + ' | SmallPDF.us ' + ui('API Docs') : d.pageTitle}
        description={d.pageDescription}
        keywords="pdf api, rest pdf api, merge pdf api, pdf to word api, compress pdf api, convert pdf api, document api"
        structuredData={structuredData}
      />

      {!chapter && <DeveloperHero d={d} catalog={catalog} />}
      <div className="mx-auto max-w-6xl px-4 pt-12">
        <p className="text-xs font-bold uppercase tracking-widest text-emerald-700">{ui("Developer documentation · v1")}</p>
        {chapter ? <h1 className="mt-2 text-3xl font-bold tracking-tight">{ui(chapter.title)}</h1> :
          <h2 className="mt-2 text-3xl font-bold tracking-tight">{ui("What are you building?")}</h2>}
        {!chapter && <div className="mt-6 grid gap-4 md:grid-cols-3">
          {[
            [Gauge, 'Meet upload limits', 'Compress PDFs to a target size and check whether the result fits.', 'compress', 'target_kb=100'],
            [FileText, 'Generate reports', 'Turn HTML into a PDF for invoices, receipts and reports.', 'html-to-pdf', 'POST /html-to-pdf'],
            [Layers, 'Automate documents', 'Watermark and compress a file with a single workflow request.', 'workflows', 'watermark-pdf → compress'],
          ].map(([Icon, title, body, section, example]) =>
            <Link key={section} href={guideLink(section)} className="group flex flex-col rounded-2xl border bg-white p-5 hover:border-emerald-600 hover:shadow-sm">
              <div className="flex items-center justify-between text-emerald-700"><Icon size={23}/><ArrowRight size={17}/></div>
              <h3 className="mt-5 text-lg font-bold group-hover:text-emerald-700">{ui(title)}</h3>
              <p className="mb-5 mt-1 flex-1 text-sm leading-6 text-slate-600">{ui(body)}</p>
              <code className="rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-700">{example}</code>
            </Link>)}
        </div>}
        <Link href="/developers/templates" className="mt-5 block rounded-xl bg-emerald-50 p-4 font-semibold text-emerald-900">{ui("PDF Template API · Create invoices, receipts and certificates from JSON →")}</Link>
        <nav aria-label={ui("Documentation guides")} className="mt-5 flex flex-wrap gap-2">
          {Object.entries(guides).map(([slug, item]) =>
            <Link key={slug} href={'/developers/docs/' + slug} aria-current={slug === guide ? 'page' : undefined}
              className={'rounded-lg border px-3 py-2 text-sm font-semibold ' + (slug === guide ? 'bg-slate-900 text-white' : 'bg-white hover:border-emerald-600')}>
              {ui(item.title)}
            </Link>)}
        </nav>
      </div>
      <div className="max-w-6xl mx-auto px-4 py-12 lg:grid lg:grid-cols-12 lg:gap-10">
        {/* Sticky TOC */}
        <aside className="mb-6 lg:col-span-3">
          <nav className="lg:sticky lg:top-24 lg:max-h-[calc(100vh-7rem)] lg:overflow-y-auto space-y-1 text-sm">
            <p className="text-xs font-semibold text-slate-400 uppercase tracking-wider mb-2">{ui(d.toc.label)}</p>
            {[
              ["quickstart",   d.toc.quickstart   ],
              ["sdks", "Python & Node.js SDKs"],
              ["authentication", d.toc.authentication],
              ["base-url",     d.toc.baseUrl       ],
              ["integration", "Integration guide"],
              ["workflows", "Workflow API"],
              ["integrations", "n8n & WordPress"],
              ["async", "Async jobs & webhooks"],
              ["batches", "Batch API"],
              ["billing", "Prepaid credits"],
              ["endpoints",    d.toc.endpoints     ],
              ["quota",        d.toc.quota         ],
              ["errors",       d.toc.errors        ],
              ["changelog", "Changelog"],
            ].filter(([id]) => show(id)).map(([id, label]) => (
              <a key={id} href={`#${id}`} className="inline-block lg:block px-3 py-1.5 rounded-lg text-slate-600 hover:bg-slate-100 hover:text-slate-900 transition-colors">{ui(label)}</a>
            ))}
            <div className="pt-3">
              <Link href="/developers/console/" className="block px-3 py-2 rounded-lg bg-emerald-50 text-emerald-700 font-semibold hover:bg-emerald-100 transition-colors">→ {d.toc.apiKeys}</Link>
              <a href={POSTMAN_URL} target="_blank" rel="noopener" className="mt-1 flex items-center gap-1.5 px-3 py-2 rounded-lg text-[#e35a26] font-semibold hover:bg-orange-50 transition-colors">
                {d.heroCtaPostman} <ExternalLink className="w-3.5 h-3.5" />
              </a>
            </div>
          </nav>
        </aside>

        {/* Content */}
        <div className="lg:col-span-9 min-w-0 space-y-16">

          {/* Quick start */}
          {show("quickstart") && <section id="quickstart" className="scroll-mt-24">
            <h2 className="text-2xl font-bold text-slate-900 mb-5">{d.sections.quickstart}</h2>
            <div className="mb-6 rounded-xl border border-emerald-200 bg-emerald-50 p-5 space-y-3">
              <h3 className="font-bold">{ui("Compress a PDF to under 100 KB")}</h3>
              <p>{ui("Compare the sample report with its precomputed result. Both files open without an API key.")}</p>
              <div className="flex flex-wrap gap-5 text-emerald-800 underline">
                <a download href="/demos/input.pdf">{ui("Original PDF · 166.9 KB")}</a>
                <a download href="/demos/signal-report-100kb.pdf">{ui("Compressed PDF · 53.6 KB")}</a>
              </div>
              <CodeBlock label={ui("Run with your server API key and the downloaded original")} code={example(
                operations.find(item => item.id === 'compress'), { target_kb: '100' }, [{ name: 'input.pdf' }], 'cURL'
              )} />
              <Link className="inline-block font-semibold text-emerald-800 underline" href="/developers/console/?demo=100kb#playground">{ui("Run your first live call →")}</Link>
            </div>
            <div className="grid sm:grid-cols-3 gap-4 mb-6">
              {[
                { Icon: KeyRound, key: "getKey"       },
                { Icon: Terminal, key: "callEndpoint" },
                { Icon: Zap,      key: "getResult"    },
              ].map(({ Icon, key }) => (
                <div key={key} className="bg-white border border-slate-200 rounded-xl p-5">
                  <div className="w-10 h-10 bg-emerald-100 rounded-lg flex items-center justify-center mb-3">
                    <Icon className="w-5 h-5 text-emerald-600" />
                  </div>
                  <h3 className="font-bold text-slate-900 mb-1">{d.steps[key].title}</h3>
                  <p className="text-sm text-slate-600">{d.steps[key].desc}</p>
                </div>
              ))}
            </div>
            <div className="space-y-3">
              {tabs}
              <p className="text-sm text-slate-600">{ui(setup[lang])}</p>
              {lang === 'Laravel' && <CodeBlock label="config/services.php" code={laravelConfig} />}
              <p className="text-sm text-slate-600">{ui("Set")} <code>SMALLPDF_API_KEY</code> {ui("on the server. Use two sample PDFs named")} <code>input1.pdf</code> {ui("and")} <code>input2.pdf</code>{ui(". Protect PDF also reads")} <code>PDF_PASSWORD</code>.</p>
              <CodeBlock label={lang + ui(' · Merge PDFs')} code={sample(ENDPOINTS[0], lang)} />
              <div className="flex flex-wrap gap-4 text-sm text-emerald-700 font-semibold">
                <Link href="/developers/console/#playground">{ui("Try the playground →")}</Link>
                <a href={BASE + '/openapi.json'}>{ui("OpenAPI 3.0 JSON ↗")}</a>
                <Link href={jump("endpoints")}>{ui("Browse all")} {operations.length} {ui("endpoints →")}</Link>
              </div>
            </div>
          </section>}

          {show("sdks") && <section id="sdks" className="scroll-mt-24 space-y-4">
            <h2 className="text-2xl font-bold text-slate-900">{ui("Python, Node.js & PHP SDKs")}</h2>
            <div className="space-y-3 rounded-xl border p-4">
              <h3 className="font-bold">PHP 8.1+ · SDK 0.1.0</h3>
              <p>{ui("Enable curl and fileinfo. Extract the ZIP and set SMALLPDF_API_KEY on your server. Use local paths you control.")}</p>
              <a href="/sdks/smallpdf-us-php-0.1.0.zip" download className="inline-block rounded-lg bg-emerald-700 px-4 py-2 text-sm font-semibold text-white">{ui("Download PHP SDK")}</a>
              <CodeBlock label={ui("PHP · merge")} code={String.raw`require 'SmallPDF.php';
$client = new \SmallPDFUs\SmallPDF();
$pdf = $client->convert('merge', ['first.pdf', 'second.pdf']);
file_put_contents('merged.pdf', $pdf);`}/>
            </div>
            <p className="text-sm text-slate-600">{ui("Download version 0.6.0 and run the install command from the download folder. Both clients read")} <code>SMALLPDF_API_KEY</code> {ui("on your server. Each supports all 27 endpoints.")}</p>
            <div className="grid md:grid-cols-2 gap-4">
              {Object.entries(sdkDownloads).map(([name, sdk]) => (
                <div key={name} className="min-w-0 space-y-3 rounded-xl border border-slate-200 p-4">
                  <h3 className="font-bold text-slate-900">{sdk.runtime}</h3>
                  <a href={'/sdks/' + sdk.file} download className="inline-block rounded-lg bg-emerald-700 px-4 py-2 text-sm font-semibold text-white">{ui("Download")} {name}</a>
                  <CodeBlock label={ui("Install")} code={sdk.command + ' ./' + sdk.file} />
                  <CodeBlock label={ui("Compress PDF")} code={sample(ENDPOINTS.find(ep => ep.id === 'compress'), name)} />
                  <Link href={chapter ? { pathname: "/developers/docs/reference", query: { lang: name }, hash: "endpoints" } : "#endpoints"} className="block text-sm font-semibold text-emerald-700" onClick={() => { setLang(name); setQuery('') }}>{ui("See all")} {name} {ui("examples →")}</Link>
                </div>
              ))}
            </div>
            <p className="text-sm text-slate-600">{ui("Omit")} <code>output</code> {ui("for in-memory bytes in")} <code>result.data</code>{ui(". With a path, the SDK streams the result to disk and replaces the destination after success. Catch")} <code>SmallPDFError</code> {ui("for API failures and check")} <code>status</code> {ui("and")} <code>code</code>.</p>
          </section>}

          {/* Auth */}
          {show("authentication") && <section id="authentication" className="scroll-mt-24">
            <h2 className="text-2xl font-bold text-slate-900 mb-3">{d.sections.authentication}</h2>
            <div className="mb-4 space-y-2 rounded-xl bg-indigo-50 p-4 text-sm leading-6 text-indigo-950">
              <h3 className="font-bold">{ui("Sandbox keys")}</h3>
              <p>In <Link className="underline" href="/developers/console/#keys">{ui("API keys")}</Link>{ui(", select Sandbox when creating a key. Use the same endpoints and headers with")} <code>sk_test_</code> {ui("keys. They run real synchronous conversions without using live calls or credits. Use sample files. Up to three keys share 10 attempts per account per UTC day, including invalid uploads. Limit 3 files per request, 2 MiB each.")}</p>
              <p>{ui("Check")} <code>X-API-Billing: sandbox</code>{ui(". HTTP 429 with")} <code>SANDBOX_LIMIT</code> {ui("resets at midnight UTC. For background tests use")} <code className="break-all">?async=true&amp;sandbox_jobs=true</code>{ui(". Batches accept")} <code>sandbox_jobs=true</code>{ui(". Poll and download with the same key. Each submission uses one attempt. Filter")} <Link className="underline" href="/developers/console/#logs">{ui("request logs")}</Link> {ui("by environment.")}</p>
              <p>{ui("In API keys, choose Permissions to limit new requests. Existing keys allow all operations until edited. This also applies to the playground, batch conversions and each workflow step.")}</p>
            </div>
            <p className="text-slate-600 mb-4">
              {ui(d.auth.desc)} <code className="bg-slate-100 px-1.5 py-0.5 rounded text-sm font-mono">X-API-Key</code> {d.auth.desc2}{" "}
              <Link href="/developers/console/" className="text-emerald-600 font-medium">{d.auth.dashboard}</Link>. {d.auth.warning}
            </p>
            <CodeBlock code={`X-API-Key: sk_live_xxxxxxxxxxxxxxxxxxxxxxxx`} />
          </section>}

          {/* Base URL / responses */}
          {show("base-url") && <section id="base-url" className="scroll-mt-24">
            <h2 className="text-2xl font-bold text-slate-900 mb-3">{d.sections.baseUrl}</h2>
            <p className="text-slate-600 mb-4">
              {ui(d.baseUrl.desc)} <code className="bg-slate-100 px-1.5 py-0.5 rounded text-sm font-mono">POST</code> {d.baseUrl.desc2}
            </p>
            <div className="bg-slate-900 text-emerald-300 font-mono text-sm rounded-xl px-4 py-3 mb-4">{BASE}</div>
            <ul className="space-y-2 text-sm text-slate-600">
              <li className="flex flex-wrap items-start gap-2"><Check className="w-4 h-4 text-emerald-600 mt-0.5 flex-shrink-0" /> {d.baseUrl.bullet1}</li>
              <li className="flex flex-wrap items-start gap-2"><Check className="w-4 h-4 text-emerald-600 mt-0.5 flex-shrink-0" /> {d.baseUrl.bullet2} <code className="bg-slate-100 px-1 rounded">{`{ "error": "...", "code": "..." }`}</code></li>
              <li className="flex flex-wrap items-start gap-2"><Check className="w-4 h-4 text-emerald-600 mt-0.5 flex-shrink-0" /> {ui("Quota headers after authentication")} <code className="bg-slate-100 px-1 rounded">X-RateLimit-Limit</code> / <code className="bg-slate-100 px-1 rounded">X-RateLimit-Remaining</code></li>
              <li className="flex items-start gap-2"><Shield className="w-4 h-4 text-blue-600 mt-0.5 flex-shrink-0" /> {d.baseUrl.bullet4}</li>
            </ul>
          </section>}

          {show("integration") && <section id="integration" className="scroll-mt-24 space-y-4 text-sm leading-6 text-slate-700">
            <h2 className="text-2xl font-bold text-slate-900">{ui("Integration guide")}</h2>
            <div className="grid sm:grid-cols-2 gap-4">
              <div className="rounded-xl border border-slate-200 p-4">
                <h3 className="font-bold mb-1">{ui("Multipart uploads")}</h3>
                {ui("Send a single")} <code>file</code> {ui("or repeat")} <code>files</code> {ui("in order for merge, JPG to PDF and PNG to PDF. Each file can be up to 100 MiB, with up to 100 files per multi-file request. Let the HTTP client set the multipart boundary.")}
              </div>
              <div className="rounded-xl border border-slate-200 p-4">
                <h3 className="font-bold mb-1">{ui("Download handling")}</h3>
                {ui("Check HTTP status before saving the body. Use")} <code>Content-Type</code> {ui("to distinguish PDF, ZIP, DOCX and image results. For split, omit")} <code>pages</code> {ui("for a ZIP or pass")} <code>1,3-5</code> {ui("for one PDF.")}
              </div>
              <div className="rounded-xl border border-slate-200 p-4">
                <h3 className="font-bold mb-1">{ui("Compression targets")}</h3>
                {ui("For a hard limit, send")} <code>target_mode=strict</code> {ui("with")} <code>target_kb</code>{ui(". A missed limit returns HTTP 422 on synchronous requests and marks background jobs as failed. In default mode a 200 response can still exceed")} <code>target_kb</code>{ui(". Read")} <code>X-Target-Reached</code> {ui("and compare")}
                <code> X-Original-Size</code> {ui("with")} <code>X-Compressed-Size</code> {ui("in bytes. PDF responses may include")} <code>X-Min-Size-KB</code>.
              </div>
              <div className="rounded-xl border border-slate-200 p-4">
                <h3 className="font-bold mb-1">{ui("Usage and retries")}</h3>
                {ui("Keys share account usage.")} <code>X-RateLimit-Remaining</code> {ui("is measured before the current conversion.")}
                <code> X-RateLimit-Period</code> {ui("uses YYYY-MM in UTC. After a timeout, check the dashboard before resending to avoid a second charge.")}
              </div>
            </div>
            <h3 className="font-bold">{ui("JSON response mode")}</h3>
            <p>{ui("For clients that cannot receive binary files, send")} <code>X-Response-Format: json</code> {ui("or append")} <code>?format=json</code>{ui(". Decode the Base64 data field to obtain the original bytes. The example below is abbreviated.")}</p>
            <CodeBlock label={ui("HTTP 200 · application/json")} code={JSON.stringify({
              success: true, filename: 'merged.pdf', contentType: 'application/pdf', size: 2048, data: 'JVBERi0...'
            }, null, 2)} />
          </section>}

          {show("workflows") && <section id="workflows" className="scroll-mt-24 space-y-4 text-sm leading-6 text-slate-700">
            <h2 className="text-2xl font-bold text-slate-900">{ui("Workflow API")}</h2>
            <p>{ui("POST one multipart")} <code>file</code> to <code>/api/v1/workflows</code>{ui(". Set")} <code>steps</code> {ui("to 2–5 distinct operation names in order. Use the normal multipart options for each operation. Only the final file is returned.")}</p>
            <h3 className="font-semibold">{ui("Saved workflows")}</h3>
            <p>{ui("Save up to 50 workflows in the dashboard. Copy the saved URL and send a file with a key that allows every step. Saved settings include watermark text. Supply passwords at runtime. Multipart fields override saved settings for one run.")}</p>
            <CodeBlock label={ui("Run a saved revision")} code={'curl --fail -H "X-API-Key: $SMALLPDF_API_KEY" -F "file=@input.pdf" "' + BASE + '/workflows/$WORKFLOW_ID/run?revision=1" -o result.pdf'} />
            <p>{ui("Omit revision to use the latest settings. A stale revision or a steps parameter returns HTTP 409. The same workflow billing rules apply.")}</p>
            <CodeBlock label={ui("Watermark and compress")} code={`curl --fail -H "X-API-Key: $SMALLPDF_API_KEY" -F "file=@input.pdf" -F "text=DRAFT" -F "opacity=30" "${BASE}/workflows?steps=watermark-pdf,compress" -o result.pdf`} />
            <CodeBlock label={ui("Python SDK · 0.6.0")} code={'from smallpdf_us import SmallPDF\nSmallPDF().workflow("input.pdf", ["watermark-pdf", "compress"], text="DRAFT", output="result.pdf")'} />
            <CodeBlock label={ui("Node SDK · 0.6.0")} code={"import { SmallPDF } from '@smallpdf-us/sdk'\nawait new SmallPDF().workflow({ file: 'input.pdf', steps: ['watermark-pdf', 'compress'], text: 'DRAFT', output: 'result.pdf' })"} />
            <ul className="list-disc space-y-2 pl-5">
              <li>{ui("Start with a PDF or convert a document with")} <code>html-to-pdf</code> {ui("or")} <code>word-to-pdf</code>.</li>
              <li>{ui("Combine")} <code>rotate</code>, <code>ocr-pdf</code>, <code>watermark-pdf</code> {ui("and")} <code>compress</code>{ui(". Run OCR before adding text. You can finish with")} <code>protect</code>, <code>pdf-to-text</code> {ui("or")} <code>pdf-to-excel</code>.</li>
              <li>{ui("For images combine")} <code>resize-image</code> {ui("and")} <code>compress-image</code>{ui(". Each intermediate file must fit within 100 MiB.")}</li>
            </ul>
            <p>{ui("One successful workflow uses one monthly call or the sum of each step’s credit rate. Sandbox uses one attempt. Failed workflows release reserved funds. Live keys support")} <code>&amp;async=true</code> {ui("and webhooks. Batch mode is unavailable.")}</p>
            <Link href="/developers/console/#workflows" className="font-semibold text-emerald-700 underline">{ui("Open workflow builder →")}</Link>
          </section>}
          {show("integrations") && <section id="integrations" className="scroll-mt-24 space-y-4 text-sm leading-6 text-slate-700">
            <h2 className="text-2xl font-bold text-slate-900">{ui("n8n & WordPress")}</h2>
            <div className="space-y-2 rounded-xl border p-4">
              <h3 className="font-bold">{ui("Template automation · n8n and Zapier")}</h3>
              <p>{ui("Download a self-hosted n8n node or a private Zapier CLI app. Follow the included README, create a credential with a sandbox key, then supply a template ID and a JSON object. Both integrations send data to SmallPDF.us and return a PDF. Zapier also stores the generated file for downstream steps.")}</p>
              <div className="flex flex-wrap gap-4 font-semibold text-emerald-700 underline">
                <a download href="/integrations/n8n-nodes-smallpdf-us-0.1.0.tgz">{ui("Download n8n node")}</a>
                <a download href="/integrations/smallpdf-zapier-0.1.0.zip">{ui("Download Zapier source")}</a>
              </div>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <article className="space-y-3 rounded-xl border p-5">
                <h3 className="font-bold">{ui("n8n workflow")}</h3>
                <p>{ui("Import the JSON. Set Header Auth on Receive PDF with your own inbound secret. Use a separate Header Auth credential named")} <code>X-API-Key</code> {ui("on the HTTP Request node. Start with a sandbox key.")}</p>
                <p>{ui("Listen for a test event and POST a PDF as multipart field")} <code>file</code> {ui("with the inbound header. The response is a watermarked, compressed PDF.")}</p>
                <a className="font-semibold text-emerald-700 underline" download href="/integrations/smallpdf-n8n.json">{ui("Download n8n JSON")}</a>
              </article>
              <article className="space-y-3 rounded-xl border p-5">
                <h3 className="font-bold">{ui("WordPress plugin")}</h3>
                <p>{ui("Upload the ZIP under Plugins, activate it and define")} <code>SMALLPDF_US_API_KEY</code> {ui("in wp-config.php. Open Tools → SmallPDF.us as an administrator and choose a PDF and operation.")}</p>
                <p>{ui("Both integrations send files to SmallPDF.us. Use sample documents first. Live conversions spend calls or credits.")}</p>
                <a className="font-semibold text-emerald-700 underline" download href="/integrations/smallpdf-us.zip">{ui("Download WordPress ZIP")}</a>
              </article>
            </div>
          </section>}
          {show("async") && <section id="async" className="scroll-mt-24 space-y-4 text-sm leading-6 text-slate-700">
            <h2 className="text-2xl font-bold text-slate-900">{ui("Async jobs & webhooks")}</h2>
            <p>{ui("To erase a completed standalone file early, send")} <code>DELETE /api/v1/jobs/{'{id}'}/result</code> {ui("with the original key. HTTP 204 confirms removal. Polling returns deleted_at in Unix milliseconds and a null download_url. Downloads return 410 until expiry. Charges, status and webhook processing remain unchanged. Batch items are excluded.")}</p>
            <p>{ui("Configure a default receiver and up to five additional receivers in Jobs & webhooks. Each has its own signing secret. Use")} <code className="break-all">webhook=true&amp;webhook_id=wh_…</code> {ui("on an async job or batch to select one receiver. Omit the ID to use the default.")}</p>
            <p>{ui("After a local worker stops unexpectedly, eligible jobs can restart once on the same host with the original job ID and quota reservation. Recovery requires intact temporary files and excludes passwords and custom watermark text. Poll the original job before resubmitting. Distributed queues use their own recovery policy.")}</p>
            <p>{ui("Append")} <code>?async=true</code> {ui("to any conversion with a direct API key. Omit JSON output mode. After upload and validation, HTTP 202 returns a job ID. Keep the same key to poll or download, even if your quota is exhausted.")}</p>
            <CodeBlock label={ui("1 · Submit")} code={'curl --fail -H "X-API-Key: $SMALLPDF_API_KEY" -F "file=@input.pdf" "' + BASE + '/compress?async=true"'} />
            <CodeBlock label={ui("2 · Check every 2 seconds")} code={'curl --fail -H "X-API-Key: $SMALLPDF_API_KEY" "' + BASE + '/jobs/$JOB_ID"'} />
            <p>{ui("Set")} <code>JOB_ID</code> {ui("to the returned")} <code>job_id</code>{ui(". A queued job may show")} <code>queue_position</code>{ui(". Wait through")} <code>processing</code>. On <code>failed</code>{ui(", inspect")} <code>code</code>. On <code>completed</code>{ui(", download within 55 minutes. Times are Unix milliseconds.")}</p>
            <CodeBlock label={ui("3 · Download a completed result")} code={'curl --fail -H "X-API-Key: $SMALLPDF_API_KEY" "' + BASE + '/jobs/$JOB_ID/result" -o result.pdf'} />
            <p>{ui("Only completed conversions use a call. Status and download requests are free. A missing or expired job returns HTTP 404. A result that is unavailable returns 409.")}</p>
            <h3 className="font-bold">{ui("Signed callbacks")}</h3>
            <p>{ui("Choose “Send test event” in webhook settings to send a signed")} <code>webhook.test</code> {ui("with")} <code>test: true</code>{ui(", an event ID and a timestamp in milliseconds. Respond with HTTP 2xx. Tests do not create jobs or trigger retries.")}</p>
            <p>{ui("Save a public HTTPS receiver in")} <Link className="underline text-emerald-700" href="/developers/console/#jobs">{ui("Webhook settings")}</Link> {ui("and store its one-time secret. Send")} <code>?async=true&amp;webhook=true</code> {ui("to receive a signed POST when the job finishes. The URL must resolve to public IPv4 on port 443 without redirects, credentials or a query.")}</p>
            <CodeBlock label={ui("Event · abbreviated")} code={JSON.stringify({ event: 'conversion.completed', job_id: '…', status: 'completed', endpoint: '/compress', size: 2048 }, null, 2)} />
            <p>{ui("Verify the signature against the raw request bytes before parsing JSON. Reject stale timestamps and deduplicate by the signed event ID. Handle both")} <code>conversion.completed</code> {ui("and")} <code>conversion.failed</code>{ui(". Return a 2xx response within 8 seconds. Failed deliveries retry after 15 seconds, 1, 5 and 15 minutes.")}</p>
            <CodeBlock label={ui("Node.js · raw body verification")} code={`import { createHmac, timingSafeEqual } from 'node:crypto'

function verify(headers, rawBody) {
  const ts = headers['x-smallpdf-timestamp']
  const sig = headers['x-smallpdf-signature']
  if (!/^\\d+$/.test(ts) || Math.abs(Date.now()/1000 - Number(ts)) > 300) return false
  if (!/^v1=[0-9a-f]{64}$/.test(sig)) return false
  const mac = createHmac('sha256', process.env.SMALLPDF_WEBHOOK_SECRET)
    .update(ts + '.').update(rawBody).digest()
  return timingSafeEqual(mac, Buffer.from(sig.slice(3), 'hex'))
}`} />
          </section>}

          {show("batches") && <section id="batches" className="scroll-mt-24 space-y-4 text-sm leading-6 text-slate-700">
            <h2 className="text-2xl font-bold text-slate-900">{ui("Batch API")}</h2>
            <p>{ui("POST to")} <code>/api/v1/batches/&#123;operation&#125;</code> {ui("with the same parameters as a single conversion. Repeat the multipart field")} <code>files</code> {ui("for each input. Up to 100 files and 100 MiB total. Every batch runs in the background. Use a direct API key. One call is reserved per output and only successful outputs count.")}</p>
            <CodeBlock label={ui("Submit two independent conversions")} code={`curl --fail -H "X-API-Key: $SMALLPDF_API_KEY" \\
  -F "files=@first.pdf" -F "files=@second.pdf" -F "target_kb=200" \\
  "${BASE}/batches/compress"`} />
            <p>{ui("For merge, include")} <code>groups=2,3</code> {ui("to combine the first two and the next three PDFs into two outputs. Each group must contain at least two PDFs. JPG to PDF and PNG to PDF accept optional groups and otherwise produce one PDF per image.")}</p>
            <p>{ui("Set")} <code>BATCH_ID</code> {ui("to the returned")} <code>batch_id</code>{ui(". Poll every two seconds until completed, partial or failed. Each item has a one-based index, job ID, status and a download link or error code. The ZIP contains only successful outputs. Batch links expire 55 minutes after submission. Use the submitting key for all reads.")}</p>
            <CodeBlock label={ui("Status · ZIP · CSV")} code={`curl --fail -H "X-API-Key: $SMALLPDF_API_KEY" "${BASE}/batches/$BATCH_ID"
curl --fail -H "X-API-Key: $SMALLPDF_API_KEY" "${BASE}/batches/$BATCH_ID/result" -o results.zip
curl --fail -H "X-API-Key: $SMALLPDF_API_KEY" "${BASE}/batches/$BATCH_ID/report.csv" -o report.csv`} />
            <p>{ui("To retry a finished batch, append")} <code>?retry_of=</code> {ui("and its ID to the same POST route. Re-upload just the failed inputs in order and supply the settings again. This creates a new batch. For a single signed event per batch, add")} <code>webhook=true</code> {ui("to the query. Expect")} <code>batch.completed</code>, <code>batch.partial</code> {ui("or")} <code>batch.failed</code>.</p>
            <CodeBlock label={ui("Python SDK · 0.6.0")} code={`from smallpdf_us import SmallPDF
client = SmallPDF()
batch = client.batch("rotate", ["first.pdf", "second.pdf"], angle=90)
info = client.get_batch(batch["batch_id"])
if info["zip_url"]:
    client.download_batch(info["batch_id"], output="results.zip")`} />
            <CodeBlock label="Node.js SDK · 0.6.0" code={`import { SmallPDF } from '@smallpdf-us/sdk'
const client = new SmallPDF()
const batch = await client.batch('rotate', { files: ['first.pdf', 'second.pdf'], angle: 90 })
const info = await client.getBatch(batch.batch_id)
if (info.zip_url) await client.downloadBatch(info.batch_id, { output: 'results.zip' })`} />
          </section>}

          {/* Endpoints */}
          {show("endpoints") && <section id="endpoints" className="scroll-mt-24">
            <div className="flex items-center justify-between flex-wrap gap-3 mb-5">
              <h2 className="text-2xl font-bold text-slate-900">{d.sections.endpoints}</h2>
              {tabs}
            </div>
            <p className="text-sm text-slate-600 mb-3">{ui(setup[lang])} <Link className="text-emerald-700 underline" href={jump("quickstart")}>{ui("Setup")}</Link></p>
            <input type="search" aria-label={ui("Search endpoints")} placeholder={ui("Search endpoints or parameters, e.g. target_kb")}
              className="rounded-xl border border-slate-300 w-full px-4 py-3 mb-3 text-sm text-slate-900" value={query} onChange={e => setQuery(e.target.value)} />
            <div className="flex flex-wrap gap-2 mb-6" aria-live="polite">
              {matches.map(ep => <a key={ep.id} href={'#' + ep.id} className="text-xs font-mono px-2 py-1.5 rounded-md bg-emerald-50 text-emerald-800">{ep.path}</a>)}
              {!matches.length && <button onClick={() => setQuery('')} className="text-sm text-emerald-700">{ui("No results. Show all endpoints")}</button>}
            </div>
            {CATEGORIES.map((cat) => {
              const eps = matches.filter((e) => e.cat === cat.id)
              if (!eps.length) return null
              const CatIcon = CAT_ICON[cat.id]
              return (
                <div key={cat.id} className="mb-10">
                  <h3 className="flex items-center gap-2 text-sm font-bold text-slate-500 uppercase tracking-wider mb-4">
                    <CatIcon className="w-4 h-4" /> {ui(cat.label)}
                  </h3>
                  <div className="space-y-6">
                    {eps.map((ep) => (
                      <div key={ep.id} id={ep.id} className="scroll-mt-24 border border-slate-200 rounded-2xl overflow-hidden">
                        <div className="px-5 py-4 bg-slate-50 border-b border-slate-200">
                          <div className="flex items-center gap-3 flex-wrap">
                            <span className="text-[11px] font-bold text-white bg-emerald-600 px-2 py-1 rounded">POST</span>
                            <a className="text-sm font-mono text-slate-800 hover:underline" href={'#' + ep.id}>/api/v1{ep.path}</a>
                            <span className="text-sm font-semibold text-slate-700 ml-auto">{ui(ep.name)}</span>
                          {catalog?.rates?.[ep.path] && <span className="text-xs font-semibold text-emerald-800">
                            {catalog.rates[ep.path]} {ui("prepaid credit")}{catalog.rates[ep.path] === 1 ? '' : 's'}
                          </span>}
                          </div>
                          <p className="text-sm text-slate-600 mt-2">{ui(ep.desc)}</p>
                        </div>
                        <div className="p-5 grid lg:grid-cols-2 gap-5">
                          {/* Params */}
                          <div>
                            <p className="text-xs font-semibold text-slate-500 uppercase tracking-wider mb-2">{ui(d.params.label)}</p>
                            <div className="space-y-2">
                              {ep.params.map((p) => (
                                <div key={p.n} className="text-sm">
                                  <div className="flex items-center gap-2">
                                    <code className="font-mono text-slate-800 font-medium">{p.n}</code>
                                    <span className="text-xs text-slate-400">{p.t}</span>
                                    {p.req
                                      ? <span className="text-[10px] uppercase font-bold text-red-500">{d.params.required}</span>
                                      : <span className="text-[10px] uppercase font-bold text-slate-400">{d.params.optional}</span>}
                                  </div>
                                  <p className="text-xs text-slate-500 mt-0.5">{ui(p.d)}</p>
                                </div>
                              ))}
                            </div>
                            <p className="text-xs text-slate-500 mt-4">
                              <strong>{d.params.returns}:</strong> {ep.id === "split" ? ui("PDF with pages · ZIP if omitted") : ep.zip ? ui("ZIP archive of images") : ep.out.endsWith(".xlsx") ? ui("Excel workbook") : ep.out.endsWith(".txt") ? "UTF-8 text" : ep.out.endsWith(".docx") ? ui("Word .docx file") : ep.out.endsWith(".jpg") ? ui("Image file (same format as the input)") : ui("PDF file")} ·{" "}
                              <code className="bg-slate-100 px-1 rounded">{ep.out}</code>
                            </p>
                          </div>
                          {/* Code */}
                          <CodeBlock label={lang} code={sample(ep, lang)} />
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )
            })}
          </section>}

          {/* Quota */}
          {show("billing") && <section id="billing" className="scroll-mt-24 space-y-4 text-sm leading-6 text-slate-700">
            <p>{ui("See")} <Link href="/status" className="underline text-emerald-700">{ui("service status and recent incidents")}</Link>{ui(". Public monitoring endpoints are")} <code>GET /api/status</code> {ui("and")} <code>GET /api/status/ready</code>{ui(". Readiness returns HTTP 503 for an outage or stale data. Neither endpoint consumes credits.")}</p>
            <h2 className="text-2xl font-bold text-slate-900">{ui("Prepaid credits")}</h2>
            <p>{ui("Live keys start with included monthly calls. API subscriptions fund a separate credit wallet. Switch individual keys in")} <Link className="text-emerald-700 underline" href="/developers/console/#billing">{ui("Credits & billing")}</Link>{ui(". Prepaid keys share one balance and leave monthly calls untouched. The two modes never switch automatically.")}</p>
            <p>{ui("PDF to Word, PDF to Excel and OCR cost 5 credits each. Word, Excel, PowerPoint or HTML to PDF costs 3. PDF to JPG or PNG costs 2. Other operations cost 1. A ZIP counts as one conversion. Batches reserve the rate for every output group and charge only successful groups. Status, reports and downloads are free.")}</p>
            <p>{ui("Check")} <code>X-API-Billing</code> {ui("for the mode. On prepaid keys,")} <code>X-Credit-Cost</code> {ui("gives the rate per item and")} <code>X-Credits-Available</code> {ui("shows the balance before reservation. HTTP 402 means insufficient funds.")}</p>
            <p>{ui("Send an optional")} <code>Idempotency-Key</code> {ui("header (up to 128 characters) with prepaid POSTs. Reuse it for network retries of the same request. A duplicate while pending or after a charge returns HTTP 409. Use a fresh value for each new request, including retries of failed items from a partial batch.")}</p>
          </section>}

          {show("quota") && <section id="quota" className="scroll-mt-24">
            <h2 className="text-2xl font-bold text-slate-900 mb-4">{d.sections.quota}</h2>
            <div className="overflow-x-auto rounded-xl border border-slate-200">
              <table className="w-full text-sm">
                <thead className="bg-slate-50 text-slate-600">
                  <tr>
                    <th className="text-left px-4 py-3 font-semibold">{d.quota.cols.plan}</th>
                    <th className="text-left px-4 py-3 font-semibold">{d.quota.cols.calls}</th>

                  </tr>
                </thead>
                <tbody>
                  {!catalog && <tr><td colSpan={2} className="p-4">{catalog === false ? ui("Could not load current limits.") : ui("Loading limits…")}</td></tr>}
                  {Object.entries(catalog?.monthlyCalls || {}).map(([plan, calls]) => (
                    <tr key={plan} className="border-t border-slate-100">
                      <td className="px-4 py-3 font-semibold text-slate-800">{plan}</td>
                      <td className="px-4 py-3 text-slate-600">{calls.toLocaleString()}</td>

                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="text-sm text-slate-500 mt-3 flex flex-wrap items-center gap-1.5">
              <Clock className="w-4 h-4" /> {ui(d.quota.note)}{" "}
              <Link href="/api-pricing" className="text-emerald-600 font-medium ml-1">{d.quota.pricing} →</Link>
            </p>
          </section>}

          {/* Errors */}
          {show("errors") && <section id="errors" className="scroll-mt-24">
            <h2 className="text-2xl font-bold text-slate-900 mb-4">{d.sections.errors}</h2>
            <div className="mb-4"><CodeBlock label={ui("HTTP 401 · application/json")} code={JSON.stringify({
              code: 'BAD_API_KEY', error: 'Invalid or revoked API key.'
            }, null, 2)} /></div>
            <div className="overflow-x-auto rounded-xl border border-slate-200">
              <table className="w-full text-sm">
                <thead className="bg-slate-50 text-slate-600">
                  <tr>
                    <th className="text-left px-4 py-3 font-semibold">{d.errors.cols.http}</th>
                    <th className="text-left px-4 py-3 font-semibold">{d.errors.cols.code}</th>
                    <th className="text-left px-4 py-3 font-semibold">{d.errors.cols.meaning}</th>
                  </tr>
                </thead>
                <tbody>
                  {ERRORS.map((e) => (
                    <tr key={e[1]} className="border-t border-slate-100">
                      <td className="px-4 py-3 font-mono text-slate-800">{e[0]}</td>
                      <td className="px-4 py-3 font-mono text-xs text-slate-600">{e[1]}</td>
                      <td className="px-4 py-3 text-slate-600">{ui(e[2])}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>}

          {show("changelog") && <section id="changelog" className="scroll-mt-24 space-y-4 text-sm leading-6">
            <h2 className="text-2xl font-bold">{ui("Changelog")}</h2>
            <h3 className="font-semibold">{ui("API v1 · PDF templates and early result deletion")}</h3>
            <p>{ui("Send a JSON object to POST /templates/render or delete an individual completed job result with the submitting key.")}</p>
            <h3 className="font-semibold">{ui("API v1 · Saved workflows and additional webhooks")}</h3>
            <p>{ui("Use personal keys to run a saved workflow or choose a named webhook receiver. Project keys can continue using inline workflows and the default webhook.")}</p>
            <h3 className="font-semibold">{ui("API v1 · Document tools and strict size limits")}</h3>
            <p>{ui("Node and Python SDKs 0.6.0 support nine new endpoints for PDF metadata, previews, pages, spreadsheets, slides and images. PDF and image compression now accept")} <code>target_mode=strict</code>{ui(". Existing requests still use best-effort compression.")}</p>
            <h3 className="font-semibold">{ui("API v1 · Sandbox jobs and key permissions")}</h3>
            <ul className="list-disc space-y-2 pl-5">
              <li>{ui("Opt into background jobs and batches with sandbox_jobs=true. Existing synchronous requests work unchanged.")}</li>
              <li>{ui("Sandbox webhooks include test=true and the sandbox. event prefix. Simulated deliveries also include simulated=true and have no downloadable result.")}</li>
              <li>{ui("Restrict individual personal keys by operation. Denied requests return HTTP 403 with OPERATION_DENIED.")}</li>
              <li>{ui("PHP SDK 0.1.0 adds conversions, background jobs and batch downloads. Node and Python 0.5.0 remain available.")}</li>
            </ul>
            <Link href="/developers/docs/usage/#errors" className="font-semibold text-emerald-700">{ui("Troubleshoot API errors →")}</Link>
          </section>}
          {/* CTA */}
          <section className="bg-gradient-to-br from-emerald-600 to-teal-600 rounded-2xl p-8 text-center text-white">
            <h2 className="text-2xl font-bold mb-2">{ui(d.cta.title)}</h2>
            <p className="text-emerald-100 mb-6">{ui(d.cta.desc)}</p>
            <Link href="/developers/console/" className="inline-flex items-center gap-2 bg-white text-emerald-700 px-6 py-3 rounded-lg font-bold hover:bg-emerald-50 transition-colors">
              {d.cta.button} <ChevronRight className="w-4 h-4" />
            </Link>
          </section>
        </div>
      </div>
    </DeveloperShell>
  )
}

export async function getStaticProps({ locale }) {
  return {
    props: { messages: getPageMessages(locale, ['developers'], 'developers') },
    revalidate: 86400,
  }
}
