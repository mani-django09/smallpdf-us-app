import { useEffect, useState } from 'react'
import { loadStash, clearStash } from '../lib/fileStash'
import ComparePreview from './ComparePreview'
import { Check, ExternalLink, Share2, ThumbsDown, ThumbsUp } from 'lucide-react'
import { useTranslations } from '../lib/i18n'
import { useLocalizedRouter } from '../lib/useLocalizedRouter'
import { openToolWithFiles } from '../lib/pendingUpload'
import { toolLabel } from '../lib/toolLabel'

const reasons = ['quality', 'size', 'format', 'pages', 'download', 'slow']
const button = 'inline-flex min-h-10 items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-semibold text-slate-800 hover:border-blue-500 hover:text-blue-700 focus-visible:ring-2 focus-visible:ring-blue-600'
const office = {
  docx: ['word-to-pdf', 'wordprocessingml.document'],
  xlsx: ['excel-to-pdf', 'spreadsheetml.sheet'],
  pptx: ['ppt-to-pdf', 'presentationml.presentation'],
}

// Office documents and ZIP batches share the same header. Use the actual
// download name to distinguish them. Never fetch a one-use result URL twice.
async function identify(blob, name) {
  const head = String.fromCharCode(...new Uint8Array(await blob.slice(0, 12).arrayBuffer()))
  if (head.startsWith('%PDF-')) return ['pdf', 'application/pdf']
  if (head.startsWith('\x89PNG')) return ['png', 'image/png']
  if (head.startsWith('\xff\xd8\xff')) return ['jpg', 'image/jpeg']
  if (head.startsWith('RIFF') && head.endsWith('WEBP')) return ['webp', 'image/webp']
  if (head.startsWith('PK')) {
    const ext = name?.split('.').pop()?.toLowerCase()
    if (Object.hasOwn(office, ext) && blob.type !== 'application/zip') {
      return [ext, 'application/vnd.openxmlformats-officedocument.' + office[ext][1]]
    }
    return ['zip', 'application/zip']
  }
  return null
}

function FileActions({ blob, name, current }) {
  const { t, locale } = useTranslations()
  const router = useLocalizedRouter()
  const [data, setData] = useState(null)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    let active = true
    let url
    setFailed(false)
    setData(null)
    identify(blob, name).then(info => {
      if (!active || !info) return
      const [ext, type] = info
      const file = new File([blob], 'result.' + ext, { type })
      if (type === 'application/pdf' || type.startsWith('image/')) url = URL.createObjectURL(file)
      const share = Boolean(navigator.share && navigator.canShare?.({ files: [file] }))
      setData({ blob, file, url, share, ext })
    }).catch(() => {}) // Size and feedback remain usable without a preview.
    return () => {
      active = false
      if (url) URL.revokeObjectURL(url)
    }
  }, [blob, name])
  const result = data?.blob === blob ? data : null
  const next = office[result?.ext]?.[0] || (current === 'protect-pdf' && result?.ext === 'pdf' ? 'unlock-pdf' : null)
  const mb = blob.size >= 1048576
  const size = new Intl.NumberFormat(locale, { maximumFractionDigits: 2 }).format(blob.size / (mb ? 1048576 : 1024))
  async function share() {
    setFailed(false)
    try { await navigator.share({ files: [result.file] }) }
    catch (error) { if (error.name !== 'AbortError') setFailed(true) }
  }
  return (
    <div className="mb-3 flex flex-wrap items-center justify-center gap-2 border-b border-slate-200 pb-3">
      <span className="text-sm font-medium text-slate-700">{t('download.fileSize')} <bdi dir="ltr">{size} {mb ? 'MB' : 'KB'} {result?.ext.toUpperCase()}</bdi></span>
      {result?.url && current !== 'compress-pdf' && (
        <a className={button} href={result.url} target="_blank" rel="noopener noreferrer">
          <ExternalLink size={16} aria-hidden />{t('resultTools.preview')}
        </a>
      )}
      {result?.share && <button type="button" className={button} onClick={share}><Share2 size={16} aria-hidden />{t('resultTools.share')}</button>}
      {next && <button type="button" className={button} onClick={() => openToolWithFiles(router, '/' + next, [result.file])}>{t('resultTools.next')} · {toolLabel(t, next)}</button>}
      {failed && <p role="alert" className="w-full text-sm text-red-700">{t('resultTools.shareError')}</p>}
    </div>
  )
}

export default function ResultTools({ current, blob, name, original, startPage, previewKey }) {
  const { t } = useTranslations()
  const router = useLocalizedRouter()
  const [stage, setStage] = useState('ask')
  // A full navigation loses in-memory files. Consume the temporary browser
  // copy on arrival, even when the visitor never opens the comparison.
  const [source, setSource] = useState(null)
  useEffect(() => {
    if (!previewKey?.startsWith('compare:')) return
    let active = true
    loadStash(previewKey).then(files => {
      if (!active || !files?.length) return
      setSource({ key: previewKey, file: files[0] })
      clearStash(previewKey)
    })
    return () => { active = false }
  }, [previewKey])
  function vote(reason) {
    setStage('done')
    // Respect the site's analytics settings. Only send predefined categories.
    try {
      window.gtag?.('event', 'result_feedback', {
        tool: current, rating: reason === 'useful' ? 'positive' : 'negative', reason,
        page_location: window.location.origin + window.location.pathname,
      })
    } catch { /* Analytics must never interrupt a download. */ }
  }
  return (
    <section className="mt-4 rounded-2xl border border-slate-200 bg-slate-50 p-4 text-center text-slate-900">
      {blob && <FileActions blob={blob} name={name} current={current} />}
      {blob && !['protect-pdf', 'unlock-pdf', 'compress-pdf', 'redact-pdf'].includes(current) &&
        <ComparePreview before={original || (source?.key === previewKey ? source?.file : null)} after={blob} startPage={startPage} text={current === 'pdf-to-text'} />}
      {blob && current === 'pdf-to-text' && (
        <div className="mb-4 flex flex-wrap items-center justify-center gap-3 text-sm font-semibold">
          {t('resultTools.next')}
          {['ocr-pdf', 'pdf-to-word'].map(slug => <button key={slug} className={button} onClick={() => router.push('/' + slug)}>{toolLabel(t, slug)}</button>)}
        </div>
      )}
      <div aria-live="polite">
        {stage === 'done' ? (
          <p className="flex items-center justify-center gap-2 text-sm font-semibold text-emerald-800"><Check size={18} aria-hidden />{t('resultTools.thanks')}</p>
        ) : (
          <>
            <div className="flex flex-wrap items-center justify-center gap-2">
              <p className="text-sm font-semibold">{t('resultTools.question')}</p>
              <button type="button" className={button} onClick={() => vote('useful')}><ThumbsUp size={16} aria-hidden />{t('resultTools.yes')}</button>
              <button type="button" className={button} aria-expanded={stage === 'reason'} onClick={() => setStage(stage === 'ask' ? 'reason' : 'ask')}><ThumbsDown size={16} aria-hidden />{t('resultTools.no')}</button>
            </div>
            {stage === 'reason' && (
              <fieldset className="mt-3 flex min-w-0 flex-wrap justify-center gap-2">
                <legend className="mb-2 w-full text-sm font-medium">{t('resultTools.why')}</legend>
                {reasons.map(key => <button type="button" key={key} className={button} onClick={() => vote(key)}>{t('resultTools.' + key)}</button>)}
              </fieldset>
            )}
          </>
        )}
      </div>
    </section>
  )
}
