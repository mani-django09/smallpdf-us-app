/**
 * RelatedTools.js
 * Shared "Related Free Tools" section for all tool pages.
 * Provides internal linking + helps Google understand site structure.
 *
 * Usage: <RelatedTools current="merge-pdf" />
 */
import Link from 'next/link'
import { useTranslations } from '../lib/i18n'
import { localePath } from '../lib/route-translations'

const ALL_TOOLS = {
  'add-watermark-pdf': { name: 'Watermark PDF', desc: 'Add text or a logo', href: '/add-watermark-pdf' },
  'sign-pdf': { name: 'Sign PDF', desc: 'Place a signature on a PDF', href: '/sign-pdf' },
  'merge-pdf':      { name: 'Merge PDF',         desc: 'Combine PDFs into one',           href: '/merge-pdf' },
  'split-pdf':      { name: 'Split PDF',          desc: 'Extract pages from PDF',          href: '/split-pdf' },
  'compress-pdf':   { name: 'Compress PDF',       desc: 'Shrink PDF size by 90%',          href: '/compress-pdf' },
  'pdf-to-word':    { name: 'PDF to Word',        desc: 'Convert PDF to editable DOCX',    href: '/pdf-to-word' },
  'word-to-pdf':    { name: 'Word to PDF',        desc: 'Convert DOC & DOCX to PDF',       href: '/word-to-pdf' },
  'jpg-to-pdf':     { name: 'JPG to PDF',         desc: 'Turn images into PDF',            href: '/jpg-to-pdf' },
  'pdf-to-jpg':     { name: 'PDF to JPG',         desc: 'Extract images from PDF',         href: '/pdf-to-jpg' },
  'png-to-pdf':     { name: 'PNG to PDF',         desc: 'Convert PNG images to PDF',       href: '/png-to-pdf' },
  'pdf-to-png':     { name: 'PDF to PNG',         desc: 'Convert PDF pages to PNG',        href: '/pdf-to-png' },
  'compress-image': { name: 'Compress Image',     desc: 'Reduce JPG/PNG/WEBP size',        href: '/compress-image' },
  'compress-image-to-20kb':  { name: 'Compress Image to 20KB',  desc: 'Hit an exact 20KB target',  href: '/compress-image-to-20kb' },
  'compress-image-to-50kb':  { name: 'Compress Image to 50KB',  desc: 'Hit an exact 50KB target',  href: '/compress-image-to-50kb' },
  'compress-image-to-100kb': { name: 'Compress Image to 100KB', desc: 'Hit an exact 100KB target', href: '/compress-image-to-100kb' },
  'pdf-to-excel':   { name: 'PDF to Excel',       desc: 'Extract tables to XLSX',          href: '/pdf-to-excel' },
  'excel-to-pdf':   { name: 'Excel to PDF',       desc: 'Convert XLSX & XLS to PDF',       href: '/excel-to-pdf' },
  'pdf-to-ppt':     { name: 'PDF to PowerPoint',  desc: 'Convert PDF slides to PPTX',      href: '/pdf-to-ppt' },
  'ppt-to-pdf':     { name: 'PowerPoint to PDF',  desc: 'Convert PPT & PPTX to PDF',       href: '/ppt-to-pdf' },
  'webp-to-png':    { name: 'WEBP to PNG',        desc: 'Convert WEBP to lossless PNG',    href: '/webp-to-png' },
  'png-to-webp':    { name: 'PNG to WEBP',        desc: 'Compress PNG to WEBP format',     href: '/png-to-webp' },
  'heic-to-jpg':    { name: 'HEIC to JPG',        desc: 'Convert iPhone photos to JPG',    href: '/heic-to-jpg' },
  'heic-to-png':    { name: 'HEIC to PNG',        desc: 'Convert iPhone photos to PNG',    href: '/heic-to-png' },
  'unlock-pdf':     { name: 'Unlock PDF',         desc: 'Remove PDF password instantly',   href: '/unlock-pdf' },
  'pdf-to-text': { name: 'PDF to Text', desc: 'Extract selectable text as TXT', href: '/pdf-to-text' },
  'organize-pdf': { name: 'Organize PDF', desc: 'Reorder, rotate, duplicate or delete pages', href: '/organize-pdf' },
  'add-page-numbers': { name: 'Add Page Numbers', desc: 'Number pages and skip the cover', href: '/add-page-numbers' },
  'rotate-pdf':     { name: 'Rotate PDF',         desc: 'Rotate PDF pages & save',         href: '/rotate-pdf' },
  'protect-pdf':    { name: 'Protect PDF',        desc: 'Password-protect a PDF',          href: '/protect-pdf' },
  'redact-pdf':     { name: 'Redact PDF',         desc: 'Permanently black out content',   href: '/redact-pdf' },
  'ocr-pdf':        { name: 'OCR PDF',            desc: 'Extract text from scanned PDFs',  href: '/ocr-pdf' },
  'edit-pdf':       { name: 'Edit PDF',           desc: 'Whiteout and retype text',        href: '/edit-pdf' },
}

const RELATED_MAP = {
  'add-watermark-pdf': ['edit-pdf', 'sign-pdf', 'add-page-numbers', 'compress-pdf', 'rotate-pdf'],
  'sign-pdf': ['add-watermark-pdf', 'edit-pdf', 'protect-pdf', 'compress-pdf', 'merge-pdf', 'rotate-pdf', 'redact-pdf'],
  'merge-pdf':      ['split-pdf', 'compress-pdf', 'pdf-to-word', 'pdf-to-jpg', 'rotate-pdf'],
  'split-pdf':      ['merge-pdf', 'compress-pdf', 'pdf-to-word', 'pdf-to-jpg', 'rotate-pdf'],
  'compress-pdf':   ['merge-pdf', 'split-pdf', 'pdf-to-word', 'compress-image', 'pdf-to-jpg'],
  'pdf-to-word':    ['word-to-pdf', 'pdf-to-excel', 'pdf-to-ppt', 'compress-pdf', 'merge-pdf'],
  'word-to-pdf':    ['pdf-to-word', 'pdf-to-jpg', 'pdf-to-excel', 'compress-pdf', 'merge-pdf'],
  'jpg-to-pdf':     ['png-to-pdf', 'pdf-to-jpg', 'compress-image', 'merge-pdf', 'compress-pdf'],
  'pdf-to-jpg':     ['jpg-to-pdf', 'pdf-to-png', 'compress-image', 'compress-pdf', 'split-pdf'],
  'png-to-pdf':     ['jpg-to-pdf', 'pdf-to-png', 'compress-image', 'merge-pdf', 'compress-pdf'],
  'pdf-to-png':     ['png-to-pdf', 'pdf-to-jpg', 'compress-image', 'compress-pdf', 'split-pdf'],
  'compress-image': ['compress-image-to-20kb', 'compress-image-to-50kb', 'compress-image-to-100kb', 'jpg-to-pdf', 'compress-pdf'],
  'compress-image-to-20kb':  ['compress-image-to-50kb', 'compress-image-to-100kb', 'compress-image', 'jpg-to-pdf', 'compress-pdf'],
  'compress-image-to-50kb':  ['compress-image-to-20kb', 'compress-image-to-100kb', 'compress-image', 'jpg-to-pdf', 'compress-pdf'],
  'compress-image-to-100kb': ['compress-image-to-20kb', 'compress-image-to-50kb', 'compress-image', 'jpg-to-pdf', 'compress-pdf'],
  'pdf-to-excel':   ['pdf-to-word', 'excel-to-pdf', 'pdf-to-ppt', 'compress-pdf', 'merge-pdf'],
  'excel-to-pdf':   ['pdf-to-excel', 'pdf-to-word', 'ppt-to-pdf', 'compress-pdf', 'merge-pdf'],
  'pdf-to-ppt':     ['pdf-to-word', 'ppt-to-pdf', 'pdf-to-excel', 'compress-pdf', 'merge-pdf'],
  'ppt-to-pdf':     ['pdf-to-ppt', 'word-to-pdf', 'excel-to-pdf', 'compress-pdf', 'merge-pdf'],
  'webp-to-png':    ['png-to-webp', 'compress-image', 'jpg-to-pdf', 'png-to-pdf', 'pdf-to-png'],
  'png-to-webp':    ['webp-to-png', 'compress-image', 'jpg-to-pdf', 'png-to-pdf', 'pdf-to-png'],
  'heic-to-jpg':    ['heic-to-png', 'jpg-to-pdf', 'compress-image', 'png-to-pdf', 'pdf-to-jpg'],
  'heic-to-png':    ['heic-to-jpg', 'compress-image', 'jpg-to-pdf', 'png-to-pdf', 'webp-to-png'],
  'unlock-pdf':     ['protect-pdf', 'redact-pdf', 'merge-pdf', 'split-pdf', 'compress-pdf'],
  'pdf-to-text': ['ocr-pdf', 'pdf-to-word', 'pdf-to-excel', 'split-pdf', 'edit-pdf'],
  'organize-pdf': ['merge-pdf', 'split-pdf', 'rotate-pdf', 'compress-pdf', 'edit-pdf'],
  'add-page-numbers': ['merge-pdf', 'split-pdf', 'rotate-pdf', 'compress-pdf', 'edit-pdf'],
  'rotate-pdf':     ['merge-pdf', 'split-pdf', 'compress-pdf', 'pdf-to-jpg', 'edit-pdf'],
  'protect-pdf':    ['sign-pdf', 'redact-pdf', 'unlock-pdf', 'edit-pdf', 'merge-pdf', 'compress-pdf'],
  'redact-pdf':     ['edit-pdf', 'protect-pdf', 'unlock-pdf', 'ocr-pdf', 'compress-pdf'],
  'ocr-pdf':        ['redact-pdf', 'edit-pdf', 'pdf-to-word', 'pdf-to-excel', 'compress-pdf'],
  'edit-pdf':       ['add-watermark-pdf', 'sign-pdf', 'redact-pdf', 'protect-pdf', 'unlock-pdf', 'merge-pdf', 'compress-pdf'],
}

// 'merge-pdf' -> 'mergePdf' (the nav.* / navDesc.* keys in common.json, present in all locales).
// The target-size pages use shorter keys (nav.compressImage20kb, not compressImageTo20kb).
const toKey = (slug) => slug.replace(/^compress-image-to-/, 'compress-image-').replace(/-([a-z0-9])/g, (_, c) => c.toUpperCase())

// Each sequence describes compatible file formats. Links open the tool,
// while ContinueWith on the result page transfers the actual file.
const workflows = [
  ['merge-pdf', 'add-page-numbers', 'compress-pdf'],
  ['split-pdf', 'ocr-pdf', 'pdf-to-text'],
  ['merge-pdf', 'compress-pdf', 'protect-pdf'],
  ['rotate-pdf', 'ocr-pdf', 'pdf-to-word'],
  ['split-pdf', 'ocr-pdf', 'pdf-to-excel'],
  ['edit-pdf', 'redact-pdf', 'protect-pdf'],
  ['unlock-pdf', 'edit-pdf', 'protect-pdf'],
  ['edit-pdf', 'sign-pdf', 'protect-pdf'],
  ['merge-pdf', 'add-watermark-pdf', 'protect-pdf'],
  ['word-to-pdf', 'edit-pdf', 'compress-pdf'],
  ['excel-to-pdf', 'merge-pdf', 'compress-pdf'],
  ['ppt-to-pdf', 'split-pdf', 'pdf-to-png'],
  ['split-pdf', 'pdf-to-ppt', 'ppt-to-pdf'],
  ['heic-to-jpg', 'compress-image', 'jpg-to-pdf'],
  ['heic-to-png', 'png-to-pdf', 'compress-pdf'],
  ['pdf-to-jpg', 'compress-image', 'jpg-to-pdf'],
  ['pdf-to-png', 'png-to-webp', 'compress-image'],
  ['webp-to-png', 'png-to-pdf', 'merge-pdf'],
  ...['20', '50', '100'].map(size => ['heic-to-jpg', 'compress-image-to-' + size + 'kb', 'jpg-to-pdf']),
]

function Workflow({ current, locale, tr }) {
  const steps = workflows.find(sequence => sequence.includes(current))
  if (!steps) return null
  return (
    <div className="mb-8">
      <h2 className="mb-4 text-lg font-bold text-slate-900">{tr('resultTools.workflow', 'Suggested workflow')}</h2>
      <ol className="grid gap-3 sm:grid-cols-3">
        {steps.map((slug, index) => {
          const active = slug === current
          const tool = ALL_TOOLS[slug]
          const body = (
            <>
              <span aria-hidden className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-slate-900 text-sm font-bold text-white">{index + 1}</span>
              <span className="min-w-0 break-words">
                <span className="block text-sm font-bold">{tr('nav.' + toKey(slug), tool.name)}</span>
                <span className="mt-1 block text-xs leading-5 text-slate-600">{tr('navDesc.' + toKey(slug), tool.desc)}</span>
              </span>
            </>
          )
          const base = 'flex h-full items-start gap-3 rounded-2xl border p-4 text-start'
          return (
            <li key={slug}>
              {active ? (
                <div aria-current="step" className={base + ' border-blue-500 bg-blue-50 text-blue-900'}>{body}</div>
              ) : (
                <Link href={localePath(tool.href, locale || 'en')} locale={false} prefetch={false}
                  className={base + ' border-slate-200 bg-white text-slate-900 hover:border-blue-500 focus-visible:ring-2 focus-visible:ring-blue-600'}>
                  {body}
                </Link>
              )}
            </li>
          )
        })}
      </ol>
    </div>
  )
}


export default function RelatedTools({ current, look = 'old' }) {
  const home = look === 'home'
  const { t, locale } = useTranslations()
  const sequence = workflows.find(steps => steps.includes(current)) || []
  const keys = (RELATED_MAP[current] || []).filter(key => !sequence.includes(key))
  if (keys.length === 0) return null
  // t() returns the key itself when a translation is missing — fall back to English then.
  const tr = (key, fallback) => { const v = t(key); return v === key ? fallback : v }

  return (
    <section className={home ? 'bg-[#F7F5F0] border-t border-[#14130F]/10 py-12 px-4 sm:px-6' : 'bg-gray-50 border-t border-gray-200 py-10 px-4'}>
      <div className="max-w-4xl mx-auto">
        <Workflow current={current} locale={locale} tr={tr} />

        <h2 className={home ? 'text-xl font-extrabold tracking-tight text-[#14130F] mb-4' : 'text-base font-bold text-gray-900 mb-4 uppercase tracking-wide'}>
          {tr('footer.moreFreeTools', 'More Free PDF Tools')}
        </h2>
        <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,145px),1fr))] gap-3">
          {keys.map(key => {
            const tool = ALL_TOOLS[key]
            return (
              <Link
                key={key}
                // Link straight to the translated slug (/id/kompres-pdf/), not /id/compress-pdf/ which 301s
                href={localePath(tool.href, locale || 'en')}
                locale={false}
                className={home ? 'flex flex-col items-center text-center bg-white rounded-[20px] p-4 border-2 border-[#14130F]/10 hover:border-[#14130F] transition group' : 'flex flex-col items-center text-center bg-white rounded-xl p-3 border border-gray-100 shadow-sm hover:border-red-200 hover:shadow-md transition-all group'}
              >
                <span className={home ? 'text-xs font-bold text-[#14130F] leading-tight' : 'text-xs font-bold text-gray-900 group-hover:text-red-600 transition-colors leading-tight'}>
                  {tr(`nav.${toKey(key)}`, tool.name)}
                </span>
                <span className={home ? 'text-[11px] text-[#14130F]/60 mt-1 leading-tight' : 'text-[11px] text-gray-500 mt-1 leading-tight'}>
                  {tr(`navDesc.${toKey(key)}`, tool.desc)}
                </span>
              </Link>
            )
          })}
        </div>
      </div>
    </section>
  )
}
