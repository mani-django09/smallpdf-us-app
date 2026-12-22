import { useKoreanCopy } from '../lib/i18n'
import { removalPages } from '../lib/removalPages.mjs'
import NextImage from 'next/image'
// components/CompressVerify.js
// "Check your result" card on the Compress PDF result page:
//   1. original -> final size per file and whether the target KB limit passed
//   2. a readable preview of the compressed PDF (page by page, zoomable)
//   3. when the limit is missed (or the user wants another size): change the
//      target or remove pages, and compress again right here.
// Compressing again uses the ORIGINAL files kept in this browser (lib/fileStash);
// nothing is re-uploaded unless the user presses the button.
import ComparePreview from './ComparePreview'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Check, X, ChevronLeft, ChevronRight, ZoomIn, ZoomOut, ExternalLink, RefreshCw, Loader2, Trash2 } from 'lucide-react'
import { zipFiles } from '../lib/zipFiles.mjs'
import Link from 'next/link'
import { useTranslations } from '../lib/i18n'
import { openPdf } from '../lib/signPdf'
import { getApiUrl } from '../lib/getApiUrl'
import { stashFiles } from '../lib/fileStash'
import { goToDownload } from '../lib/fullPageNav'
import { useLocalizedRouter } from '../lib/useLocalizedRouter'

import ToolProgress from './ToolProgress'
import { postWithProgress } from '../lib/postWithProgress'
import PdfTargetPicker, { PDF_TARGETS, targetKB } from './PdfTargetPicker'

function fmt(bytes) {
  if (bytes >= 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(2)} MB`
  return `${(bytes / 1024).toFixed(1)} KB`
}

export default function CompressVerify({ result, jobId, originals, originalsChecked }) {
  const ui = useKoreanCopy()
  const { t } = useTranslations()
  const router = useLocalizedRouter()


  const files = result?.files?.length ? result.files : []
  const target = Number(result?.targetSizeKB) || 0
  const targetBytes = target * 1024
  const total = Number(result?.compressedSize) || 0
  const hasTarget = target > 0
  const passed = hasTarget && files.length
    ? files.every((f) => f.compressedSize <= targetBytes)
    : hasTarget ? total <= targetBytes : null
  const overBy = hasTarget ? Math.max(0, Math.max(...(files.length ? files.map((f) => f.compressedSize) : [total])) - targetBytes) : 0

  // ── Preview ────────────────────────────────────────────────────────────────
  const [pdfEntries, setPdfEntries] = useState([]) // [{ name, blob }]
  const [entryIdx, setEntryIdx] = useState(0)
  const [pdfDoc, setPdfDoc] = useState(null)
  const [page, setPage] = useState(1)
  const [zoom, setZoom] = useState(1)
  const [thumbs, setThumbs] = useState([])
  const [loadErr, setLoadErr] = useState(false)
  const canvasRef = useRef(null)

  useEffect(() => {
    if (!jobId) return
    const controller = new AbortController()
    let dead = false
    ;(async () => {
      try {
        const res = await fetch(`${getApiUrl()}/api/download-compressed/${jobId}`, { signal: controller.signal })
        if (!res.ok) throw new Error(String(res.status))
        const blob = await res.blob()
        const head = new Uint8Array(await blob.slice(0, 4).arrayBuffer())
        const isZip = head[0] === 0x50 && head[1] === 0x4b
        let list = [{ name: files[0]?.originalName || 'compressed.pdf', blob }]
        if (isZip) {
          const entries = await zipFiles(blob, name => name.toLowerCase().endsWith('.pdf') && 'application/pdf', controller.signal)
          list = entries.map(file => ({ name: file.name, blob: file }))
        }
        if (!dead) setPdfEntries(list)
      } catch (_) { if (!dead) setLoadErr(true) }
    })()
    return () => { dead = true; controller.abort() }
  }, [jobId]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const entry = pdfEntries[entryIdx]
    if (!entry) return
    let dead = false
    let doc
    setPdfDoc(null); setThumbs([]); setPage(1)
    ;(async () => {
      try {
        doc = await openPdf(entry.blob)
        if (dead) { await doc.destroy(); return }
        setPdfDoc(doc)
        // small thumbnails (also used to pick pages to remove); capped for very long files
        const out = []
        for (let n = 1; n <= Math.min(doc.numPages, 150); n++) {
          const pg = await doc.getPage(n)
          const vp0 = pg.getViewport({ scale: 1 })
          const vp = pg.getViewport({ scale: 110 / vp0.width })
          const c = document.createElement('canvas')
          c.width = Math.round(vp.width); c.height = Math.round(vp.height)
          await pg.render({ canvasContext: c.getContext('2d'), viewport: vp }).promise
          out.push(c.toDataURL('image/jpeg', 0.7))
          if (dead) return
          if (n % 6 === 0 || n === doc.numPages) setThumbs([...out])
        }
        if (!dead) setThumbs(out)
      } catch (_) { if (!dead) setLoadErr(true) }
    })()
    return () => { dead = true; doc?.destroy().catch(() => {}) }
  }, [pdfEntries, entryIdx])

  // main page, re-rendered for page / zoom changes
  useEffect(() => {
    if (!pdfDoc || !canvasRef.current) return
    let dead = false
    ;(async () => {
      const pg = await pdfDoc.getPage(page)
      const base = pg.getViewport({ scale: 1 })
      const box = canvasRef.current.parentElement
      const fit = Math.max(240, (box?.clientWidth || 640) - 28)
      const scale = Math.min(3, (fit / base.width) * zoom) * (window.devicePixelRatio > 1 ? 1.5 : 1)
      const vp = pg.getViewport({ scale })
      const c = canvasRef.current
      if (!c || dead) return
      c.width = Math.round(vp.width); c.height = Math.round(vp.height)
      c.style.width = `${Math.round(vp.width / (window.devicePixelRatio > 1 ? 1.5 : 1))}px`
      await pg.render({ canvasContext: c.getContext('2d'), viewport: vp }).promise
    })().catch(() => {})
    return () => { dead = true }
  }, [pdfDoc, page, zoom])

  const openFull = () => {
    const e = pdfEntries[entryIdx]
    if (e) window.open(URL.createObjectURL(e.blob), '_blank', 'noopener')
  }

  // ── Fix panel: new target / remove pages, then compress the originals again ──
  const [open, setOpen] = useState(false)
  const [choice, setChoice] = useState(() => !target || PDF_TARGETS.includes(target)
    ? target || 100
    : { value: String(target), unit: 'KB' })
  const kb = targetKB(choice)
  const [remove, setRemove] = useState([])
  const [progress, setProgress] = useState(0)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  useEffect(() => { if (passed === false) setOpen(true) }, [passed])

  const canRedo = !!originals?.length
  const singleFile = originals?.length === 1
  const invalidRemoval = remove.length > 0 && (!singleFile || !pdfDoc || remove.length >= pdfDoc.numPages)
  const toggleRemove = (n) => setRemove((r) => (r.includes(n) ? r.filter((x) => x !== n) : [...r, n]))

  const recompress = async () => {
    if (!canRedo || busy || invalidRemoval || kb === null) return
    setProgress(0); setBusy(true); setErr('')
    try {
      const fd = new FormData()
      originals.forEach((f) => fd.append('files', f, f.name))
      fd.append('targetSizeKB', String(kb))
      const removed = removalPages(result.removedPages, remove)
      if (removed.length) fd.append('removePages', removed.join(','))
      const res = await postWithProgress(`${getApiUrl()}/api/compress-pdf-batch`, { method: 'POST', body: fd }, setProgress)
      const body = await res.json().catch(() => null)
      if (!res.ok || !body?.jobId) throw new Error(body?.message || 'failed')
      sessionStorage.setItem('pdfCompressResult', JSON.stringify({
        ...body,
        fileCount: originals.length,
        fileName: originals[0]?.name,
        totalOriginalSize: originals.reduce((a, f) => a + f.size, 0),
        targetSizeKB: kb,
      }))
      await stashFiles(body.jobId, originals)
      goToDownload(router, `/compress-pdf/download?jobId=${body.jobId}`)
    } catch (e) {
      setErr(t('compressPdf.verification.failed')); setBusy(false)
    }
  }

  if (!result) return null
  return (
    <section className="mt-6 rounded-[20px] border-2 border-[#14130F]/10 p-4 sm:p-5" aria-label={t('compressPdf.verification.title')} data-testid="compress-verify">
      <h3 className="text-base font-bold text-[#14130F] mb-3">{t('compressPdf.verification.title')}</h3>

      {/* 1. sizes + limit check */}
      {hasTarget && (
        <div role="status" className={`mb-3 flex items-start gap-2 rounded-lg border px-3 py-2.5 text-sm font-semibold ${passed ? 'border-emerald-200 bg-emerald-50 text-emerald-800' : 'border-amber-300 bg-amber-50 text-amber-900'}`}>
          {passed ? <Check className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" /> : <X className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />}
          <span>
            {passed
              ? t('compressPdf.verification.pass', { size: fmt(Math.max(...(files.length ? files.map((f) => f.compressedSize) : [total]))), kb: target })
              : t('compressPdf.verification.fail', { size: fmt(Math.max(...(files.length ? files.map((f) => f.compressedSize) : [total]))), by: fmt(overBy), kb: target })}
          </span>
        </div>
      )}
      {passed === false && result?.minSizeKB > 0 && (
        <p className="-mt-1 mb-3 text-xs text-slate-600">{t('compressPdf.download.targetMissedMin', { kb: target, min: result.minSizeKB })}</p>
      )}
      {files.length > 0 && (
        <ul className="mb-4 divide-y divide-slate-100 rounded-lg border border-slate-100 text-sm">
          {files.map((f, i) => {
            const ok = !hasTarget || f.compressedSize <= targetBytes
            return (
              <li key={i} className="flex items-center gap-2 px-3 py-2">
                <span className="min-w-0 flex-1 truncate text-slate-700" title={f.originalName}>{f.originalName}</span>
                <span className="whitespace-nowrap text-slate-400 line-through">{fmt(f.originalSize)}</span>
                <span aria-hidden="true">→</span>
                <span className={`whitespace-nowrap font-bold ${ok ? 'text-emerald-600' : 'text-amber-600'}`}>{fmt(f.compressedSize)}</span>
                {hasTarget && (ok ? <Check className="h-4 w-4 text-emerald-600" aria-label="ok" /> : <X className="h-4 w-4 text-amber-600" aria-label={ui("over")} />)}
              </li>
            )
          })}
        </ul>
      )}

      {/* 2. readable preview */}
      <div className="mb-1 flex flex-wrap items-center gap-2">
        <span className="text-sm font-semibold text-slate-800">{t('compressPdf.verification.preview')}</span>
        {pdfEntries.length > 1 && (
          <select value={entryIdx} onChange={(e) => setEntryIdx(Number(e.target.value))} className="max-w-[12rem] truncate rounded border border-slate-300 px-1.5 py-1 text-xs">
            {pdfEntries.map((e, i) => <option key={i} value={i}>{e.name}</option>)}
          </select>
        )}
        <span className="flex-1" />
        {pdfDoc && (
          <>
            <button type="button" onClick={() => setPage((p) => Math.max(1, p - 1))} disabled={page <= 1} aria-label="‹" className="rounded border border-slate-300 p-1 disabled:opacity-40"><ChevronLeft className="h-4 w-4" /></button>
            <span className="text-xs tabular-nums text-slate-600">{t('compressPdf.verification.pageOf', { n: page, total: pdfDoc.numPages })}</span>
            <button type="button" onClick={() => setPage((p) => Math.min(pdfDoc.numPages, p + 1))} disabled={page >= pdfDoc.numPages} aria-label="›" className="rounded border border-slate-300 p-1 disabled:opacity-40"><ChevronRight className="h-4 w-4" /></button>
            <button type="button" onClick={() => setZoom((z) => Math.max(1, +(z - 0.5).toFixed(1)))} disabled={zoom <= 1} title={t('compressPdf.verification.zoomOut')} aria-label={t('compressPdf.verification.zoomOut')} className="rounded border border-slate-300 p-1 disabled:opacity-40"><ZoomOut className="h-4 w-4" /></button>
            <button type="button" onClick={() => setZoom((z) => Math.min(3, +(z + 0.5).toFixed(1)))} disabled={zoom >= 3} title={t('compressPdf.verification.zoomIn')} aria-label={t('compressPdf.verification.zoomIn')} className="rounded border border-slate-300 p-1 disabled:opacity-40"><ZoomIn className="h-4 w-4" /></button>
            <button type="button" onClick={openFull} title={t('compressPdf.verification.openFull')} aria-label={t('compressPdf.verification.openFull')} className="rounded border border-slate-300 p-1"><ExternalLink className="h-4 w-4" /></button>
          </>
        )}
      </div>
      <div className="max-h-[520px] overflow-auto rounded-lg border border-slate-200 bg-slate-100 p-2 text-center" style={{ minHeight: 160 }}>
        {loadErr ? null : !pdfDoc ? <Loader2 className="mx-auto my-12 h-6 w-6 animate-spin text-slate-400" aria-hidden="true" /> : <canvas ref={canvasRef} className="mx-auto bg-white shadow" />}
      </div>

      {pdfEntries[entryIdx] && <ComparePreview before={originals?.length === 1 ? originals[0] : null}
        after={pdfEntries[entryIdx].blob} startPage={page} />}

      {/* 3. fix it here */}
      <div className="mt-4 border-t border-slate-100 pt-3">
        <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} className="text-sm font-semibold text-[#14130F] underline underline-offset-2">
          {passed === false ? t('compressPdf.verification.fixTitle') : t('compressPdf.verification.changeTarget')}
        </button>
        {open && (
          <div className="mt-3 space-y-4">
            {!canRedo ? (
              <p className="text-sm text-slate-600">
                {originalsChecked ? t('compressPdf.verification.noOriginal') : '…'}{' '}
                {originalsChecked && <Link href="/compress-pdf" className="font-semibold underline">{t('compressPdf.verification.uploadAgain')}</Link>}
              </p>
            ) : (
              <>
                <div>
                  <div className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-slate-500">{t('compressPdf.verification.changeTarget')}</div>
                  <PdfTargetPicker choice={choice} onChange={setChoice}
                    largestBytes={originals.reduce((max, file) => Math.max(max, file.size), 0)} />
                </div>

                {singleFile && thumbs.length > 1 && (
                  <div>
                    <div className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-slate-500">{t('compressPdf.verification.removePages')}</div>
                    <p className="mb-2 text-xs text-slate-500">{t('compressPdf.verification.pickPages')}</p>
                    <ul className="grid max-h-56 grid-cols-4 gap-2 overflow-auto sm:grid-cols-6">
                      {thumbs.map((src, i) => {
                        const n = i + 1, on = remove.includes(n)
                        return (
                          <li key={n}>
                            <button type="button" onClick={() => toggleRemove(n)} aria-pressed={on} aria-label={`${n}`}
                              className={`relative block w-full overflow-hidden rounded border-2 ${on ? 'border-[#D6293E]' : 'border-slate-200'}`}>
                              <NextImage unoptimized width={0} height={0} src={src} alt="" className={`block w-full h-auto ${on ? 'opacity-40' : ''}`} />
                              <span className="absolute left-0.5 top-0.5 rounded bg-slate-900/70 px-1 text-[10px] font-bold text-white">{n}</span>
                              {on && <Trash2 className="absolute inset-0 m-auto h-5 w-5 text-[#D6293E]" aria-hidden="true" />}
                            </button>
                          </li>
                        )
                      })}
                    </ul>
                  </div>
                )}

                {invalidRemoval && <p role="alert" className="text-sm text-red-700">{t('recovery.keep')}</p>}
                {err && <p role="alert" className="text-sm font-medium text-red-700">{err}</p>}
                {busy && <ToolProgress progress={progress} />}
                <button type="button" onClick={recompress} disabled={busy || invalidRemoval || kb === null}
                  className="inline-flex items-center gap-2 rounded-full bg-[#14130F] px-5 py-2.5 text-sm font-bold text-white hover:bg-[#2B5BFF] disabled:opacity-60">
                  {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <RefreshCw className="h-4 w-4" aria-hidden="true" />}
                  {busy ? t('compressPdf.verification.working') : remove.length ? t('compressPdf.verification.removeBtn', { n: remove.length }) : t('compressPdf.verification.again')}
                </button>
              </>
            )}
          </div>
        )}
      </div>
    </section>
  )
}
