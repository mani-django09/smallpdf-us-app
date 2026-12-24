// Homepage hero dropzone. Accepts a file, works out which tools can take it,
// and hands the file straight to the chosen tool page (lib/pendingUpload.mjs)
// so the visitor doesn't have to pick the file a second time.

import { useRef, useState } from 'react'
import { Upload, FileText, ChevronRight, X } from 'lucide-react'
import { useTranslations } from '../lib/i18n'
import { useLocalizedRouter } from '../lib/useLocalizedRouter'
import { openToolWithFiles } from '../lib/pendingUpload.mjs'

// First tool in each list is the most common intent for that file type.
const TOOLS_BY_KIND = {
  pdf:   [['/compress-pdf', 'nav.compressPdf'], ['/pdf-to-word', 'nav.pdfToWord'], ['/merge-pdf', 'nav.mergePdf'],
          ['/organize-pdf', 'nav.organizePdf'], ['/split-pdf', 'nav.splitPdf'], ['/pdf-to-jpg', 'nav.pdfToJpg'], ['/edit-pdf', 'nav.editPdf'], ['/sign-pdf', 'nav.signPdf'], ['/add-watermark-pdf', 'nav.addWatermarkPdf'],
          ['/pdf-to-text', 'nav.pdfToText'], ['/add-page-numbers', 'nav.addPageNumbers']],
  word:  [['/word-to-pdf', 'nav.wordToPdf']],
  excel: [['/excel-to-pdf', 'nav.excelToPdf']],
  ppt:   [['/ppt-to-pdf', 'nav.pptToPdf']],
  jpg:   [['/jpg-to-pdf', 'nav.jpgToPdf'], ['/compress-image', 'nav.compressImage']],
  png:   [['/png-to-pdf', 'nav.pngToPdf'], ['/compress-image', 'nav.compressImage'], ['/png-to-webp', 'nav.pngToWebp']],
  webp:  [['/webp-to-png', 'nav.webpToPng'], ['/compress-image', 'nav.compressImage']],
  heic:  [['/heic-to-jpg', 'nav.heicToJpg'], ['/heic-to-png', 'nav.heicToPng']],
}

// Some tools allow a multi-select input for limit checks but only process
// the first entry. Ask which file to use before handing off the selection.
const SINGLE_FILE_TOOLS = new Set([
  '/edit-pdf', '/sign-pdf', '/add-watermark-pdf',
])

function kindOf(file) {
  const ext = (file.name.split('.').pop() || '').toLowerCase()
  if (ext === 'pdf') return 'pdf'
  if (ext === 'doc' || ext === 'docx') return 'word'
  if (ext === 'xls' || ext === 'xlsx') return 'excel'
  if (ext === 'ppt' || ext === 'pptx' || ext === 'odp') return 'ppt'
  if (ext === 'jpg' || ext === 'jpeg') return 'jpg'
  if (ext === 'png') return 'png'
  if (ext === 'webp') return 'webp'
  if (ext === 'heic' || ext === 'heif') return 'heic'
  return null
}

export default function HeroUpload({ compact = false, pickerRef, onSelectionChange }) {
  const { t } = useTranslations()
  const router = useLocalizedRouter()
  const localRef = useRef(null)
  const inputRef = pickerRef || localRef
  const [skipped, setSkipped] = useState([])
  const [files, setFiles] = useState([])
  const [drag, setDrag] = useState(false)

  const kind = files.length ? kindOf(files[0]) : null
  const choices = kind ? TOOLS_BY_KIND[kind] : []
  const multiplePdfs = kind === 'pdf' && files.length > 1
  const tools = multiplePdfs
    ? [...choices].sort(([a], [b]) => Number(b === '/merge-pdf') - Number(a === '/merge-pdf'))
    : choices
  const [singleTool, setSingleTool] = useState(null)
  const chooseTool = (href) => {
    if (files.length > 1 && SINGLE_FILE_TOOLS.has(href)) {
      setSingleTool(href)
      return
    }
    openToolWithFiles(router, href, files)
  }
  const totalKb = files.reduce((s, f) => s + f.size, 0) / 1024
  const sizeLabel = totalKb > 1024 ? `${(totalKb / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(totalKb))} KB`

  const pick = (list) => {
    const arr = Array.from(list || [])
    if (!arr.length) return
    const k = arr.map(kindOf).find(Boolean)
    const selected = k ? arr.filter(f => kindOf(f) === k) : arr.slice(0, 1)
    setSkipped(k ? arr.filter(f => kindOf(f) !== k) : [])
    setSingleTool(null)
    setFiles(selected)
    onSelectionChange?.(true)
    inputRef.current.value = ''
    requestAnimationFrame(() => inputRef.current?.parentElement?.scrollIntoView({ block: 'nearest' }))
  }

  const reset = () => {
    setSingleTool(null)
    setFiles([])
    setSkipped([])
    onSelectionChange?.(false)
    if (inputRef.current) inputRef.current.value = ''
  }

  const input = (
    <input
      ref={inputRef}
      type="file"
      multiple
      className="hidden"
      accept=".pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.odp,.jpg,.jpeg,.png,.webp,.heic,.heif"
      onChange={(e) => pick(e.target.files)}
      aria-label={t('homepage.upload.choose')}
    />
  )

  if (!files.length) {
    return (
      <div
        role="button"
        tabIndex={0}
        onClick={() => inputRef.current?.click()}
        onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); inputRef.current?.click() } }}
        onDragOver={(e) => { e.preventDefault(); setDrag(true) }}
        onDragLeave={() => setDrag(false)}
        onDrop={(e) => { e.preventDefault(); setDrag(false); pick(e.dataTransfer.files) }}
        className={`cursor-pointer border-2 border-dashed rounded-2xl text-center transition-colors ${
          drag ? 'border-blue-500 bg-blue-50' : 'border-blue-200 bg-blue-50/40 hover:border-blue-400 hover:bg-blue-50'
        } ${compact ? 'p-4 flex items-center gap-3 text-left' : 'p-5 mb-4'}`}
      >
        {input}
        <div className={`w-10 h-10 bg-gradient-to-br from-blue-500 to-sky-400 rounded-xl flex items-center justify-center shadow-sm flex-shrink-0 ${compact ? '' : 'mx-auto mb-3'}`}>
          <Upload className="w-5 h-5 text-white" />
        </div>
        <div>
          <p className={`font-semibold text-gray-700 mb-0.5 ${compact ? 'text-sm' : 'text-xs'}`}>
            {compact
              ? t('homepage.upload.choose')
              : t('homepage.upload.drop')}
          </p>
          <p className="text-[10px] text-gray-400">
            {compact ? 'PDF, DOCX, JPG, PNG, XLSX…' : t('homepage.upload.browse')}
          </p>
        </div>
      </div>
    )
  }

  return (
    <div className={`border-2 border-blue-200 rounded-2xl bg-white ${compact ? 'p-4' : 'p-4 mb-4'}`}>
      {input}
      <div className="flex items-center gap-2.5 bg-gray-50 rounded-lg px-3 py-2 mb-3">
        <FileText className="w-4 h-4 text-red-500 flex-shrink-0" />
        <span className="text-xs font-medium text-gray-800 flex-1 truncate">
          {files.length > 1 ? `${files[0].name} +${files.length - 1}` : files[0].name}
        </span>
        <span className="text-[10px] text-gray-400 flex-shrink-0">{sizeLabel}</span>
        <button type="button" onClick={reset} className="p-0.5 text-gray-400 hover:text-gray-700" aria-label={t('homepage.upload.remove')}>
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      {skipped.length > 0 && (
        <p role="alert" className="mb-3 break-words rounded-lg bg-amber-50 p-3 text-xs text-amber-950">
          {t('homepage.upload.skipped', { count: skipped.length })}{' '}
          {skipped.slice(0, 3).map(f => f.name).join(', ')}{skipped.length > 3 && '…'}
        </p>
      )}
      {singleTool ? (
        <fieldset>
          <legend className="mb-2 text-sm font-semibold">
            {t(choices.find(([href]) => href === singleTool)[1])} · {t('homepage.upload.choose')}
          </legend>
          {files.map((file, i) => (
            <button key={i} type="button" className="block w-full break-all rounded-lg p-3 text-start text-sm hover:bg-blue-50"
              onClick={() => openToolWithFiles(router, singleTool, [file])}>
              {i + 1}. {file.name}
            </button>
          ))}
          <button type="button" className="mt-2 text-sm underline" onClick={() => setSingleTool(null)}>
            {t('homepage.upload.action')}
          </button>
        </fieldset>
      ) : tools.length ? (
        <>
          <p className="text-[11px] font-semibold text-gray-500 uppercase tracking-wider mb-2">
            {t('homepage.upload.action')}
          </p>
          <div className="flex flex-wrap gap-1.5">
            {tools.map(([href, key], i) => (
              <button
                key={href}
                type="button"
                onClick={() => chooseTool(href)}
                className={`inline-flex items-center gap-1 rounded-lg px-3 py-2 text-xs font-semibold transition-colors ${
                  i === 0 ? 'bg-gray-950 text-white hover:bg-gray-800' : 'bg-gray-100 text-gray-800 hover:bg-gray-200'
                }`}
              >
                {t(key)}
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            ))}
          </div>
        </>
      ) : (
        <p className="text-xs text-red-600">
          {t('homepage.upload.unsupported')}
        </p>
      )}
    </div>
  )
}
