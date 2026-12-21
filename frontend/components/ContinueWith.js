// components/ContinueWith.js
// "Continue with this file" row on download pages: sends the result straight
// into the next tool, so the user doesn't have to download and re-upload it.
//
// Usage: <ContinueWith current="merge-pdf" blob={downloadedBlob}
//          getUrl={() => `${getApiUrl()}/api/...`} fileName="merged.pdf" />
//
// The file reaches the next tool through lib/pendingUpload (it fills that
// tool's own <input type="file">), so the tool's normal limits and checks run.
// ZIP results (several pages/images) are unpacked here and passed as a batch.
import { useState } from 'react'
import { ArrowRight, Loader2 } from 'lucide-react'
import { unzipSync } from 'fflate'
import { useLocalizedRouter } from '../lib/useLocalizedRouter'
import { useTranslations } from '../lib/i18n'
import { toolLabel } from '../lib/toolLabel'
import { openToolWithFiles } from '../lib/pendingUpload'
import { filenameFromDisposition } from '../lib/fileActions'
import { getApiUrl } from '../lib/getApiUrl'

const PDF_NEXT = ['compress-pdf', 'merge-pdf', 'protect-pdf', 'split-pdf', 'rotate-pdf', 'edit-pdf']
const JPG_NEXT = ['compress-image', 'compress-image-to-50kb', 'jpg-to-pdf']
const PNG_NEXT = ['compress-image', 'png-to-webp', 'png-to-pdf']

export const CHAIN = {
  'add-watermark-pdf': ['compress-pdf', 'protect-pdf', 'sign-pdf', 'merge-pdf', 'add-page-numbers'],
  'sign-pdf': ['compress-pdf', 'protect-pdf', 'merge-pdf', 'split-pdf', 'rotate-pdf', 'pdf-to-jpg'],
  'add-page-numbers': PDF_NEXT,
  'merge-pdf':   ['add-watermark-pdf', 'add-page-numbers', 'compress-pdf', 'split-pdf', 'rotate-pdf', 'protect-pdf', 'edit-pdf', 'pdf-to-word'],
  'compress-pdf':['merge-pdf', 'split-pdf', 'protect-pdf', 'pdf-to-word', 'pdf-to-jpg', 'edit-pdf'],
  'split-pdf':   ['compress-pdf', 'merge-pdf', 'rotate-pdf', 'pdf-to-word', 'pdf-to-jpg', 'protect-pdf'],
  'rotate-pdf':  ['compress-pdf', 'merge-pdf', 'split-pdf', 'protect-pdf', 'pdf-to-word', 'edit-pdf'],
  'edit-pdf':    ['add-watermark-pdf', 'sign-pdf', 'compress-pdf', 'protect-pdf', 'merge-pdf', 'redact-pdf', 'pdf-to-jpg', 'split-pdf'],
  'redact-pdf':  ['compress-pdf', 'protect-pdf', 'merge-pdf', 'pdf-to-jpg', 'split-pdf', 'edit-pdf'],
  'ocr-pdf':     ['pdf-to-text', 'pdf-to-word', 'pdf-to-excel', 'compress-pdf', 'redact-pdf', 'edit-pdf', 'merge-pdf'],
  'unlock-pdf':  ['edit-pdf', 'compress-pdf', 'merge-pdf', 'split-pdf', 'pdf-to-word', 'redact-pdf'],
  'word-to-pdf': PDF_NEXT, 'excel-to-pdf': PDF_NEXT, 'ppt-to-pdf': PDF_NEXT,
  'jpg-to-pdf':  PDF_NEXT, 'png-to-pdf': PDF_NEXT,
  'pdf-to-jpg':  JPG_NEXT, 'heic-to-jpg': JPG_NEXT,
  'pdf-to-png':  PNG_NEXT, 'heic-to-png': PNG_NEXT, 'webp-to-png': PNG_NEXT,
  'png-to-webp': ['compress-image', 'webp-to-png'],
  'compress-image': ['jpg-to-pdf', 'compress-image-to-50kb', 'compress-image-to-20kb'],
}

const MIME = { pdf: 'application/pdf', jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp' }
const extOf = (name) => (name.split('.').pop() || '').toLowerCase()

async function resultFiles(blob, url, fallbackName) {
  let name = fallbackName || 'file'
  if (!blob) {
    if (!url) throw new Error('no url')
    const res = await fetch(/^https?:/.test(url) ? url : `${getApiUrl()}${url}`)
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    name = filenameFromDisposition(res.headers.get('content-disposition'), name)
    blob = await res.blob()
  }
  const head = new Uint8Array(await blob.slice(0, 4).arrayBuffer())
  const isZip = head[0] === 0x50 && head[1] === 0x4b && head[2] === 0x03 && head[3] === 0x04
  if (!isZip) {
    const type = blob.type && blob.type !== 'application/octet-stream' ? blob.type : (MIME[extOf(name)] || '')
    return [new File([blob], name, { type })]
  }
  const entries = unzipSync(new Uint8Array(await blob.arrayBuffer()))
  return Object.keys(entries)
    .filter((p) => !p.endsWith('/') && MIME[extOf(p)])
    .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))
    .map((p) => new File([entries[p]], p.split('/').pop(), { type: MIME[extOf(p)] }))
}

export default function ContinueWith({ current, blob, getUrl, fileName }) {
  const router = useLocalizedRouter()
  const { t } = useTranslations()
  const [busy, setBusy] = useState(null)
  const [error, setError] = useState(false)
  const targets = CHAIN[current]?.filter(slug => {
    if (current !== 'compress-image' || !blob) return true
    if (slug === 'jpg-to-pdf') return blob.type === 'image/jpeg'
    return true
  })
  if (current === 'compress-image' && blob?.type === 'image/png') targets.unshift('png-to-pdf')
  if (!targets) return null
  const title = t('continueWith.title')
  const sub = t('continueWith.sub')
  const errText = t('continueWith.errText')

  const go = async (slug) => {
    setBusy(slug); setError(false)
    try {
      const files = await resultFiles(blob, getUrl && getUrl(), fileName)
      if (!files.length) throw new Error('empty')
      openToolWithFiles(router, `/${slug}`, files)
    } catch (err) {
      console.error('Continue with file failed:', err)
      setError(true); setBusy(null)
    }
  }

  return (
    <div className="mt-6 rounded-xl border border-slate-200 bg-slate-50 p-4 text-left">
      <p className="text-sm font-bold text-slate-900">{title}</p>
      <p className="mb-3 text-xs text-slate-600">{sub}</p>
      <div className="flex flex-wrap gap-2">
        {targets.map((slug, index) => (
          <button
            key={slug}
            type="button"
            onClick={() => go(slug)}
            disabled={!!busy}
            className={'inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-sm font-semibold transition disabled:opacity-60 ' +
              (index === 0 ? 'border-blue-700 bg-blue-700 text-white hover:bg-blue-800' : 'border-slate-300 bg-white text-slate-800 hover:border-slate-900 hover:bg-slate-900 hover:text-white')}
          >
            {index === 0 && <span>{t('resultTools.next')} ·</span>}
            {toolLabel(t, slug.replace('compress-image-to-', 'compress-image-'))}
            {busy === slug
              ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              : <ArrowRight className="h-4 w-4 rtl:rotate-180" aria-hidden="true" />}
          </button>
        ))}
      </div>
      {error && <p className="mt-2 text-xs text-red-600" role="alert">{errText}</p>}
    </div>
  )
}
