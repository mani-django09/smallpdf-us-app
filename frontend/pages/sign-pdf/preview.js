import { useKoreanCopy } from '../../lib/i18n'
import withPreviewSelection from '../../components/withPreviewSelection'
import { discardPreview } from '../../lib/previewSelection'
import NextImage from 'next/image'
import { recordConversion } from '../../lib/usage.mjs'
import { useEffect, useRef, useState } from 'react'
import { ArrowDownToLine, ArrowLeft, ArrowRight, PenLine, ShieldCheck, X } from 'lucide-react'
import ToolProgress from '../../components/ToolProgress'
import useLocalPdfUsage from '../../hooks/useLocalPdfUsage'
import Layout from '../../components/Layout'
import SEOHead from '../../components/SEOHead'
import HeaderAd from '../../components/HeaderAd'
import { useLocalizedRouter } from '../../lib/useLocalizedRouter'
import { useNamespaceMessages } from '../../lib/i18n'
import { getPageMessages } from '../../lib/i18nLoader'
import { makeCopy, signing, fit, openPdf, trimInk } from '../../lib/signPdf'
import s from './sign.module.css'

export async function getStaticProps({ locale }) {
  return { props: { messages: getPageMessages(locale, ['signPdf']) } }
}

function Ink({ labels: m, add, disabled }) {
  const pad = useRef(null)
  const stroke = useRef(null)
  const [mode, setMode] = useState('draw')
  const [name, setName] = useState('')
  const [photo, setPhoto] = useState(null)
  const [error, setError] = useState(false)
  function draw(e) {
    const canvas = pad.current
    const box = canvas.getBoundingClientRect()
    const point = [(e.clientX - box.left) * canvas.width / box.width, (e.clientY - box.top) * canvas.height / box.height]
    if (e.type === 'pointerdown') {
      canvas.setPointerCapture(e.pointerId)
      stroke.current = point
      setError(false)
    }
    if (!canvas.hasPointerCapture(e.pointerId) || !stroke.current) return
    const pen = canvas.getContext('2d')
    pen.lineWidth = 6
    pen.strokeStyle = '#152c59'
    pen.lineCap = 'round'
    pen.beginPath()
    pen.moveTo(...stroke.current)
    pen.lineTo(...point)
    pen.stroke()
    stroke.current = point
  }
  async function image(file) {
    setPhoto(null)
    setError(false)
    if (!file) return
    try {
      if (!['image/jpeg', 'image/png'].includes(file.type)) throw new Error()
      const bitmap = await createImageBitmap(file)
      const canvas = document.createElement('canvas')
      const scale = Math.min(1, 1400 / Math.max(bitmap.width, bitmap.height))
      canvas.width = bitmap.width * scale
      canvas.height = bitmap.height * scale
      canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height)
      bitmap.close()
      setPhoto(trimInk(canvas))
    } catch { setError(true) }
  }
  function place() {
    try {
      if (mode === 'draw') add(trimInk(pad.current))
      if (mode === 'photo') add(photo)
      if (mode === 'type') {
        const canvas = document.createElement('canvas')
        canvas.width = 1600
        canvas.height = 260
        const ctx = canvas.getContext('2d')
        ctx.fillStyle = '#152c59'
        ctx.font = document.documentElement.lang.toLowerCase() === 'zh-cn'
          ? 'italic 140px Georgia, "PingFang SC", "Microsoft YaHei", "SmallPDF SC", serif'
          : 'italic 140px Georgia, "PingFang TC", "Microsoft JhengHei", "SmallPDF TC", serif'
        ctx.textBaseline = 'middle'
        ctx.textAlign = 'center'
        ctx.fillText(name.trim(), 800, 130, 1580)
        add(trimInk(canvas))
      }
      setError(false)
    } catch { setError(true) }
  }
  return <div className={s.ink}>
    <div className={s.tabs}>{['draw', 'type', 'photo'].map(key =>
      <button key={key} aria-pressed={mode === key} onClick={() => { setMode(key); setError(false) }}>{m[key]}</button>
    )}</div>
    <div hidden={mode !== 'draw'}>
      <canvas ref={pad} className={s.pad} width="900" height="360" aria-label={m.draw}
        onPointerDown={draw} onPointerMove={draw} onLostPointerCapture={() => { stroke.current = null }} />
      <button onClick={() => { pad.current.width = 900; setError(false) }}>{m.clear}</button>
    </div>
    {mode === 'type' && <input type="text" maxLength={48} dir="auto" placeholder={m.name} aria-label={m.name}
      value={name} onChange={e => setName(e.target.value)} />}
    {mode === 'photo' && <>
      <input type="file" aria-label={m.photo} accept="image/jpeg,image/png" onChange={e => image(e.target.files[0])} />
      {photo && <NextImage unoptimized width={0} height={0} className={s.thumb} style={{width: "auto", height: "auto"}} alt={m.photo} src={photo.src} />}
    </>}
    {error && <p role="alert">{m.empty}</p>}
    <button className={s.primary} onClick={place} disabled={disabled || (mode === 'type' && !name.trim()) || (mode === 'photo' && !photo)}>
      <PenLine size={18} />{m.add}
    </button>
  </div>
}

function Editor({ doc, file, close, m }) {
  const ui = useKoreanCopy()
  const { countExport, DailyLimitGate, setCopy, fallback } = useLocalPdfUsage('sign-pdf')
  const router = useLocalizedRouter()
  const [page, setPage] = useState(signing.page)
  const [ready, setReady] = useState(0)
  const [marks, setMarks] = useState(signing.marks)
  const [selected, select] = useState(signing.marks.at(-1)?.id ?? null)
  const [status, setStatus] = useState('')
  const canvas = useRef(null)
  const sheet = useRef(null)
  const drag = useRef(null)
  const active = marks.find(item => item.id === selected && item.page === page)
  const nextId = useRef(signing.marks.at(-1)?.id || 0)
  useEffect(() => {
    if (signing.file === file) Object.assign(signing, { marks, page })
  }, [marks, page, file])
  const [completed, setCompleted] = useState(0)
  const busy = status === 'saving'
  useEffect(() => {
    let stopped = false, task
    setReady(0)
    setStatus('')
    doc.getPage(page).then(async pdfPage => {
      if (stopped) return
      const unit = pdfPage.getViewport({ scale: 1 })
      const viewport = pdfPage.getViewport({ scale: 1800 / Math.max(unit.width, unit.height) })
      const el = canvas.current
      el.width = Math.round(viewport.width)
      el.height = Math.round(viewport.height)
      task = pdfPage.render({ canvasContext: el.getContext('2d'), viewport })
      await task.promise
      if (!stopped) setReady(page)
    }).catch(() => { if (!stopped) setStatus('error') })
    return () => { stopped = true; task?.cancel() }
  }, [doc, page])
  function add({ src, aspect }) {
    const ratio = aspect * canvas.current.width / canvas.current.height
    const id = ++nextId.current
    const n = marks.filter(item => item.page === page).length
    const mark = fit({ id, src, page, ratio, x: .32, y: .62 - (n % 5) * .11 }, .32)
    setMarks(prev => [...prev, mark])
    select(id)
    setStatus('')
    if (window.innerWidth < 800) sheet.current.scrollIntoView({ block: 'center' })
  }
  function update(mark) {
    setMarks(prev => prev.map(item => item.id === mark.id ? mark : item))
    setStatus('')
  }
  function move(e) {
    if (busy || !drag.current || !e.currentTarget.hasPointerCapture(e.pointerId)) return
    const { mark, x, y } = drag.current
    const rect = sheet.current.getBoundingClientRect()
    update(fit(mark, mark.w, mark.x + (e.clientX - x) / rect.width, mark.y + (e.clientY - y) / rect.height))
  }
  function nudge(e, mark) {
    const delta = { ArrowLeft: [-1,0], ArrowRight: [1,0], ArrowUp: [0,-1], ArrowDown: [0,1] }[e.key]
    if (!delta) return
    e.preventDefault()
    update(fit(mark, mark.w, mark.x + delta[0] * .005, mark.y + delta[1] * .005))
  }
  async function save() {
    if (busy || !marks.length || ready !== page) return
    setCompleted(0)
    setStatus('saving')
    try {
      const started = performance.now()
      const result = await makeCopy(file, doc, marks, setCompleted)
      if (signing.file !== file) return
      const elapsed = performance.now() - started
      if (!await countExport(save)) {
        setStatus('')
        return
      }
      if (signing.file !== file) return
      signing.elapsed = elapsed
      signing.result = result
      setCopy(result)
      recordConversion()
      discardPreview()
      await router.push('/sign-pdf/download')
    }
    catch { setStatus('error') }
  }
  return <section className={s.editor} data-clarity-mask="true">
    {DailyLimitGate}
    {fallback(m.save)}
    <div className={s.toolbar}>
      <strong dir="auto">{file.name}</strong>
      <button onClick={() => { if (!marks.length || window.confirm(m.confirm)) close() }} disabled={busy}><X size={16}/>{m.reset}</button>
    </div>
    <div className={s.columns}>
      <aside>
        <Ink labels={m} add={add} disabled={ready !== page || busy} />
        <p>{m.drag}</p>
        {active && <div className={s.controls}>
          <label>{m.size}<input type="range" min="1" max="100" value={Math.round(active.w * 100)}
            disabled={busy} onChange={e => update(fit(active, +e.target.value / 100))} /></label>
          <button disabled={busy} onClick={() => { setMarks(marks.filter(item => item !== active)); select(null); setStatus('') }}>{m.remove}</button>
        </div>}
        {busy && <ToolProgress label={completed < marks.length ? m.apply : undefined}
          progress={completed < marks.length ? { phase: 'signing', fraction: completed / marks.length } : { phase: 'saving' }} />}
        <button className={s.save} onClick={save} disabled={!marks.length || busy || ready !== page}>
          <ArrowDownToLine size={18}/>{busy ? '…' : m.apply}
        </button>

        {status === 'error' && <p role="alert">{ui(m.error)}</p>}
      </aside>
      <div className={s.stage}>
        <div className={s.pages} dir="ltr">
          <button aria-label={m.prev} disabled={page === 1 || busy} onClick={() => setPage(page - 1)}><ArrowLeft size={18}/></button>
          <span>{page} / {doc.numPages}</span>
          <button aria-label={m.next} disabled={page === doc.numPages || busy} onClick={() => setPage(page + 1)}><ArrowRight size={18}/></button>
        </div>
        {ready !== page && <p role="status">{status === 'error' ? ui(m.error) : m.loading}</p>}
        <div className={s.sheet} ref={sheet} hidden={ready !== page}>
          <canvas ref={canvas} />
          {marks.filter(mark => mark.page === page).map(mark =>
            <button key={mark.id} className={s.mark} aria-label={m.add + ' ' + mark.id} aria-pressed={selected === mark.id}
              disabled={busy} style={{ left: mark.x * 100 + '%', top: mark.y * 100 + '%', width: mark.w * 100 + '%', height: mark.h * 100 + '%' }}
              onFocus={() => select(mark.id)} onKeyDown={e => nudge(e, mark)}
              onPointerDown={e => {
                select(mark.id)
                e.currentTarget.setPointerCapture(e.pointerId)
                drag.current = { mark, x: e.clientX, y: e.clientY }
              }} onPointerMove={move} onLostPointerCapture={() => { drag.current = null }}>
              <NextImage unoptimized fill alt="" draggable="false" src={mark.src}/>
            </button>
          )}
        </div>
      </div>
    </div>
  </section>
}

function Preview() {
  const router = useLocalizedRouter()
  const m = useNamespaceMessages('signPdf')
  const [doc, setDoc] = useState(null)
  const [error, setError] = useState('')
  useEffect(() => {
    if (!signing.file) { setError(m.expired); return }
    let disposed = false, current
    openPdf(signing.file).then(pdf => {
      if (disposed) { pdf.destroy(); return }
      current = pdf
      setDoc(pdf)
    }).catch(e => { if (!disposed) setError(e.name === 'PasswordException' ? m.locked : m.error) })
    return () => { disposed = true; current?.destroy() }
  }, [m])
  function close() {
    signing.reset()
    setDoc(null)
    router.replace('/sign-pdf')
  }
  return <Layout title={m.review} description={m.drag}>
    <SEOHead title={m.review} description={m.drag} noIndex />
    <div data-homelook-wrap className={s.root}>
      <div className={s.shell}>
        <header className="flex items-center justify-between mb-4 gap-3">
          <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight">{m.review}</h1>
          <span className="hidden sm:flex items-center gap-2 bg-white border border-slate-200 px-3 py-2 rounded-full text-sm"><ShieldCheck size={16}/>{m.local}</span>
        </header>
        <div className="mb-4">{process.env.NODE_ENV === 'production' && <HeaderAd />}</div>
        {doc && signing.file ? <Editor doc={doc} file={signing.file} close={close} m={m}/> :
          <div className="bg-white rounded-2xl p-10 text-center">
            <p role="status">{error || m.loading}</p>
            {error && <button className={s.primary} onClick={close}>{m.choose}</button>}
          </div>}
      </div>
    </div>
  </Layout>
}

export default withPreviewSelection(Preview, 'sign-pdf', signing)
