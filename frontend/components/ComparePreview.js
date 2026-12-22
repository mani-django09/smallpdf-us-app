import { useKoreanCopy } from '../lib/i18n'
import NextImage from 'next/image'
import { useEffect, useRef, useState } from 'react'
import { useTranslations } from '../lib/i18n'
import { openPdf } from '../lib/signPdf'

// Read signatures rather than trusting a generic download MIME type. Never
// open active HTML/SVG, Office archives, or a batch ZIP as a document.
async function kind(blob, text) {
  const head = String.fromCharCode(...new Uint8Array(await blob.slice(0, 12).arrayBuffer()))
  if (head.startsWith('%PDF-')) return 'pdf'
  if (head.startsWith('\x89PNG') || head.startsWith('\xff\xd8\xff') ||
      (head.startsWith('RIFF') && head.endsWith('WEBP'))) return 'image'
  return text && !head.startsWith('PK') ? 'text' : null
}

function Pane({ label, file, startPage, text, choose }) {
  const ui = useKoreanCopy()
  const { t } = useTranslations()
  const canvas = useRef(null)
  const [page, setPage] = useState(startPage || 1)
  const [view, setView] = useState(null)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    let disposed = false, doc, url
    setFailed(false)
    setView(null)
    if (!file) return
    async function load() {
      const type = await kind(file, text)
      if (disposed) return
      if (type === 'pdf') {
        doc = await openPdf(file)
        if (disposed) return doc.destroy()
        setPage(Math.min(startPage || 1, doc.numPages))
        setView({ doc })
      } else if (type === 'image') {
        url = URL.createObjectURL(file)
        setView({ url })
      } else if (type === 'text') {
        const content = await file.slice(0, 65536).text()
        if (!disposed) setView({ content: content + (file.size > 65536 ? '…' : '') })
      } else setFailed(true)
    }
    load().catch(() => { if (!disposed) setFailed(true) })
    return () => {
      disposed = true
      doc?.destroy()
      if (url) URL.revokeObjectURL(url)
    }
  }, [file, text, startPage])

  useEffect(() => {
    if (!view?.doc) return
    let disposed = false, task
    async function render() {
      const sheet = await view.doc.getPage(page)
      if (disposed) return
      const base = sheet.getViewport({ scale: 1 })
      const viewport = sheet.getViewport({ scale: Math.min(960 / base.width, 1440 / base.height) })
      const el = canvas.current
      el.width = Math.ceil(viewport.width)
      el.height = Math.ceil(viewport.height)
      task = sheet.render({ canvasContext: el.getContext('2d'), viewport })
      await task.promise
    }
    render().catch(() => { if (!disposed) setFailed(true) })
    return () => { disposed = true; task?.cancel() }
  }, [view, page])

  return <figure className="min-w-0 rounded-xl border border-slate-200 bg-white p-2">
    <figcaption className="mb-2 flex flex-wrap items-center justify-center gap-2 text-xs font-bold">
      {ui(label)}
      {file && <bdi dir="ltr" className="font-normal">{(file.size / 1024).toFixed(1)} KB</bdi>}
    </figcaption>
    {failed ? <p role="status">{t('resultTools.unavailable')}</p>
      : view?.url ? <NextImage unoptimized width={0} height={0} src={view.url} alt={ui(label)} className="w-auto h-auto mx-auto max-h-96 object-contain" onError={() => setFailed(true)} />
      : view?.doc ? <>
        <canvas ref={canvas} aria-label={ui(label)} className="mx-auto max-h-96 max-w-full" />
        {view.doc.numPages > 1 && <div dir="ltr" className="flex items-center justify-center gap-2 text-xs">
          <button type="button" className="p-2 text-lg disabled:opacity-30" disabled={page === 1} onClick={() => setPage(page - 1)}>‹</button>
          {page} / {view.doc.numPages}
          <button type="button" className="p-2 text-lg disabled:opacity-30" disabled={page === view.doc.numPages} onClick={() => setPage(page + 1)}>›</button>
        </div>}
      </> : view ? <pre dir="auto" className="max-h-96 overflow-auto whitespace-pre-wrap break-words text-start text-xs">{view.content}</pre>
      : file ? <span role="status">…</span> : null}
    {choose && <label className="my-3 inline-block cursor-pointer rounded-lg bg-slate-100 p-3 text-xs font-semibold focus-within:ring-2">
      {t('resultTools.chooseOriginal')}
      <input type="file" className="sr-only" accept=".pdf,.jpg,.jpeg,.png,.webp" onChange={e => {
        if (e.target.files[0]) choose(e.target.files[0])
        e.target.value = ''
      }} />
    </label>}
  </figure>
}

export default function ComparePreview({ before, after, startPage, text = false }) {
  const { t } = useTranslations()
  const [open, setOpen] = useState(false)
  const [picked, setPicked] = useState(null)
  const [supported, setSupported] = useState(null)
  useEffect(() => {
    let active = true
    setPicked(null)
    setOpen(false)
    kind(after, text).then(type => { if (active) setSupported(type ? after : null) }).catch(() => {})
    return () => { active = false }
  }, [after, text])
  if (supported !== after) return null
  return <div className="my-4 text-center text-sm text-slate-900" data-clarity-mask="true">
    <button type="button" aria-expanded={open} className="rounded-xl border border-blue-200 bg-blue-50 px-4 py-2 font-semibold text-blue-800 hover:bg-blue-100"
      onClick={() => setOpen(!open)}>
      {t('resultTools.preview')} · {t('resultTools.before')} / {t('resultTools.after')} {open ? '−' : '+'}
    </button>
    {open && <div className="mt-3 grid gap-3 sm:grid-cols-2">
      <Pane label={t('resultTools.before')} file={before || picked} startPage={startPage} choose={before ? null : setPicked} />
      <Pane label={t('resultTools.after')} file={after} text={text} startPage={startPage} />
    </div>}
  </div>
}
