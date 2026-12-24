import { useEffect, useRef, useState } from 'react'
import { ArrowLeft, ArrowRight, Copy, RotateCw, Trash2, Undo2, GripVertical } from 'lucide-react'
import { openPdf } from '../lib/signPdf'
import { useTranslations } from '../lib/i18n'

function Thumbnail({ pdf, number, angle, fallback }) {
  const canvas = useRef(null)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    const el = canvas.current
    let task, disposed = false
    const observer = new IntersectionObserver(async ([entry]) => {
      if (!entry.isIntersecting || disposed) return
      observer.disconnect()
      try {
        const page = await pdf.getPage(number + 1)
        if (disposed) return
        const box = page.getViewport({ scale: 1 })
        const viewport = page.getViewport({ scale: 360 / Math.max(box.width, box.height) })
        el.width = viewport.width
        el.height = viewport.height
        task = page.render({ canvasContext: el.getContext('2d'), viewport })
        await task.promise
      } catch {
        if (!disposed) setFailed(true)
      }
    }, { rootMargin: '300px' })
    observer.observe(el)
    return () => {
      disposed = true
      observer.disconnect()
      task?.cancel()
    }
  }, [pdf, number])
  return failed ? <span className="text-xs text-red-700">{fallback}</span> :
    <canvas ref={canvas} className="max-w-full max-h-full shadow transition-transform bg-white"
      style={{ transform: 'rotate(' + angle + 'deg)' }} />
}

export default function OrganizePages({ files, onSave }) {
  const { t } = useTranslations()
  const tr = key => t('organizePdf.' + key)
  const [docs, setDocs] = useState([])
  const [active, setActive] = useState(0)
  const [error, setError] = useState('')
  const [target, setTarget] = useState(null)
  const drag = useRef(null)
  const serial = useRef(0)

  useEffect(() => {
    let cancelled = false
    const opened = []
    async function load() {
      for (const file of files) {
        try {
          const pdf = await openPdf(file)
          if (cancelled) return pdf.destroy()
          opened.push(pdf)
          if (!pdf.numPages) throw new Error()
          const pages = Array.from({ length: pdf.numPages }, (_, number) =>
            ({ id: serial.current++, number, angle: 0 }))
          setDocs(prev => [...prev, { pdf, pages, history: [] }])
        } catch (e) {
          if (!cancelled) setError(t(e.name === 'PasswordException'
            ? 'toolErrors.passwordProtected' : 'toolErrors.corrupt', { name: file.name }))
          return
        }
      }
    }
    load()
    return () => {
      cancelled = true
      opened.forEach(pdf => pdf.destroy())
    }
  }, [files, t])

  if (error) return <p role="alert" className="text-red-700 break-all">{error}</p>
  if (docs.length !== files.length) return <p role="status">{tr('loadingPreview')} {docs.length}/{files.length}</p>
  const { pdf, pages, history } = docs[active]
  function update(next, undo = false) {
    const newHistory = undo ? history.slice(0, -1) : [...history.slice(-29), pages]
    setDocs(docs.map((doc, i) => i === active ? { pdf, pages: next, history: newHistory } : doc))
  }
  function move(from, to) {
    if (from == null || from === to) return
    const next = pages.slice()
    next.splice(to, 0, ...next.splice(from, 1))
    update(next)
  }
  function duplicate(index) {
    const next = pages.slice()
    next.splice(index + 1, 0, { ...pages[index], id: serial.current++ })
    update(next)
  }
  return <>
    <div className="flex flex-wrap items-center gap-3 mb-4">
      {files.length > 1 ?
        <select aria-label={tr('chooseButton')} className="max-w-full rounded-lg border p-2" value={active}
          onChange={e => setActive(Number(e.target.value))}>
          {files.map((file, i) => <option key={i} value={i}>{i+1}. {file.name} ({docs[i].pages.length})</option>)}
        </select> : <strong className="truncate">{files[0].name}</strong>}
      <span aria-live="polite" className="text-sm">{tr('download.pagesLabel')} · {pages.length}</span>
      <button data-operation="undo" disabled={!history.length} onClick={() => update(history.at(-1), true)}
        className="flex items-center gap-2 text-sm disabled:opacity-40 p-2"><Undo2 size={17}/>{tr('undo')}</button>
      <button className="ms-auto w-full sm:w-auto bg-[#14130F] hover:bg-[#2B5BFF] text-white font-bold px-5 py-3 rounded-xl"
        onClick={() => onSave(docs.map(doc => doc.pages.map(p => [p.number, p.angle])))}>{tr('action')}</button>
    </div>
    <ol className="grid gap-3 grid-cols-1 min-[390px]:grid-cols-2 md:grid-cols-3 lg:grid-cols-4">
      {pages.map((page, i) => (
        <li key={page.id} draggable className={'min-w-0 p-2 rounded-xl border ' +
          (target === i ? 'border-blue-600 bg-blue-50' : 'border-slate-200 bg-[#F7F5F0]')}
          onDragStart={e => { drag.current = i; e.dataTransfer.setData('text/plain', String(i)) }}
          onDragOver={e => { e.preventDefault(); if (drag.current != null) setTarget(i) }}
          onDragEnd={() => { drag.current = null; setTarget(null) }}
          onDrop={e => { e.preventDefault(); move(drag.current, i); drag.current = null; setTarget(null) }}>
          <div className="flex items-center gap-2 text-xs cursor-grab">
            <GripVertical size={16}/><b>{i + 1}</b>
            <span className="ms-auto">{tr('original')} {page.number + 1}</span>
          </div>
          <div className="mx-auto aspect-square max-w-52 p-2 flex items-center justify-center cursor-grab">
            <Thumbnail pdf={pdf} number={page.number} angle={page.angle} fallback={tr('errorGeneric')} />
          </div>
          <div className="flex justify-around bg-white rounded-lg">
            {[
              ['earlier', ArrowLeft, () => move(i, i - 1), i === 0],
              ['later', ArrowRight, () => move(i, i + 1), i === pages.length - 1],
              ['rotate', RotateCw, () => update(pages.map(p => p === page ? { ...p, angle: (p.angle + 90) % 360 } : p))],
              ['duplicate', Copy, () => duplicate(i), pages.length >= pdf.numPages + 1000],
              ['remove', Trash2, () => update(pages.filter(p => p !== page)), pages.length === 1],
            ].map(([name, Icon, action, disabled]) =>
              <button key={name} data-operation={name} disabled={disabled} title={tr(name)} aria-label={tr(name) + ' ' + (i + 1)}
                onClick={action} className="flex flex-1 items-center justify-center h-11 rounded-lg hover:bg-blue-100 disabled:opacity-25">
                <Icon size={17} className={name === 'remove' ? 'text-red-700' : name === 'earlier' || name === 'later' ? 'rtl:rotate-180' : ''}/>
              </button>)}
          </div>
        </li>
      ))}
    </ol>
  </>
}
