import { useEffect, useRef, useState } from 'react'
import { ArrowDownToLine, ArrowLeft, ArrowRight, Check, ChevronDown, FilePlus2, PenLine, ShieldCheck, X } from 'lucide-react'
import Layout from '../../components/Layout'
import SEOHead from '../../components/SEOHead'
import RelatedTools from '../../components/RelatedTools'
import { useNamespaceMessages } from '../../lib/i18n'
import { getPageMessages } from '../../lib/i18nLoader'
import { downloadCopy, fit, openPdf, trimInk } from '../../lib/signPdf'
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
        ctx.font = 'italic 140px Georgia, serif'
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
      {photo && <img className={s.thumb} alt={m.photo} src={photo.src} />}
    </>}
    {error && <p role="alert">{m.empty}</p>}
    <button className={s.primary} onClick={place} disabled={disabled || (mode === 'type' && !name.trim()) || (mode === 'photo' && !photo)}>
      <PenLine size={18} />{m.add}
    </button>
  </div>
}

function Editor({ doc, file, close, m }) {
  const [page, setPage] = useState(1)
  const [ready, setReady] = useState(0)
  const [marks, setMarks] = useState([])
  const [selected, select] = useState(null)
  const [status, setStatus] = useState('')
  const canvas = useRef(null)
  const sheet = useRef(null)
  const drag = useRef(null)
  const active = marks.find(item => item.id === selected && item.page === page)
  const nextId = useRef(0)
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
    setStatus('saving')
    try { await downloadCopy(file, doc, marks); setStatus('done') }
    catch { setStatus('error') }
  }
  return <section className={s.editor} data-clarity-mask="true">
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
        <button className={s.save} onClick={save} disabled={!marks.length || busy || ready !== page}>
          <ArrowDownToLine size={18}/>{busy ? '…' : m.save}
        </button>
        {status === 'done' && <p role="status">{m.done}</p>}
        {status === 'error' && <p role="alert">{m.error}</p>}
      </aside>
      <div className={s.stage}>
        <div className={s.pages} dir="ltr">
          <button aria-label={m.prev} disabled={page === 1 || busy} onClick={() => setPage(page - 1)}><ArrowLeft size={18}/></button>
          <span>{page} / {doc.numPages}</span>
          <button aria-label={m.next} disabled={page === doc.numPages || busy} onClick={() => setPage(page + 1)}><ArrowRight size={18}/></button>
        </div>
        {ready !== page && <p role="status">{status === 'error' ? m.error : m.loading}</p>}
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
              <img alt="" draggable="false" src={mark.src}/>
            </button>
          )}
        </div>
      </div>
    </div>
  </section>
}

export default function SignPdf() {
  const m = useNamespaceMessages('signPdf')
  const [result, setResult] = useState(null)
  const [drag, setDrag] = useState(false)
  const [status, setStatus] = useState('')
  const picker = useRef(null)
  useEffect(() => () => { result?.doc.destroy() }, [result])
  async function open(file) {
    if (!file || status === 'loading') return
    if (!/\.pdf$/i.test(file.name) && file.type !== 'application/pdf') return setStatus('error')
    if (file.size > 100 * 1024 * 1024) return setStatus('large')
    setStatus('loading')
    try { setResult({ file, doc: await openPdf(file) }); setStatus('') }
    catch (e) { setStatus(e.name === 'PasswordException' ? 'locked' : 'error') }
  }
  return <Layout title={m.title} description={m.intro}>
    <SEOHead title={m.title + ' | SmallPDF.us'} description={m.intro} keywords={m.heading} />
    <div className={s.root}>
      <div className={s.shell}>
        {result ? <Editor {...result} close={() => setResult(null)} m={m} /> :
          <section className={s.hero}>
            <div>
              <div className={s.badge}><ShieldCheck size={17}/>{m.local}</div>
              <h1>{m.heading}</h1>
              <p>{m.intro}</p>
              <div className={s.methods}>{[m.draw,m.type,m.photo].map(label => <span key={label}><Check size={16}/>{label}</span>)}</div>
            </div>
            <div className={s.drop} data-drag={drag} onDragOver={e => { e.preventDefault(); setDrag(true) }}
              onDragLeave={() => setDrag(false)} onDrop={e => { e.preventDefault(); setDrag(false); open(e.dataTransfer.files[0]) }}>
              <svg width="142" height="112" viewBox="0 0 142 112" aria-hidden="true">
                <rect x="33" y="12" width="76" height="94" rx="10" fill="#cbd9ff" transform="rotate(-11 71 59)"/>
                <rect x="38" y="6" width="76" height="94" rx="10" fill="white" stroke="#182036" strokeWidth="2"/>
                <path d="M51 23h25M51 34h48M51 43h39M51 84h49" stroke="#bac2d3" strokeWidth="4" strokeLinecap="round"/>
                <path d="M46 73C73 62 82 46 69 51S45 85 65 71S80 54 74 69S87 61 87 69S101 66 117 67" stroke="#2855f5" strokeWidth="3" fill="none" strokeLinecap="round"/>
                <path d="m97 58 4-14 28-28q6-5 11 6l-29 29Z" fill="#c6f432" stroke="#182036" strokeWidth="2"/>
              </svg>
              <input ref={picker} hidden type="file" accept=".pdf,application/pdf" onChange={e => { open(e.target.files[0]); e.target.value = '' }} />
              <button className={s.primary} disabled={status === 'loading'} onClick={() => picker.current.click()}>
                <FilePlus2 size={21}/>{status === 'loading' ? m.loading : m.choose}
              </button>
              <small>{m.drop} · 100 MB</small>
              {status && status !== 'loading' && <p role="alert">{m[status]}</p>}
            </div>
          </section>}
        <section className={s.guide}>
          <h2>{m.how}</h2>
          <ol>{[m.one,m.two,m.three].map((text,i) => <li key={i}><b>0{i+1}</b>{text}</li>)}</ol>
          <article><PenLine size={23}/><div><h3>{m.tip}</h3><p>{m.advice}</p></div></article>
          <h2>{m.questions}</h2>
          {[1,2,3,4].map(i => <details key={i}><summary>{m['q'+i]}<ChevronDown size={19}/></summary><p>{m['a'+i]}</p></details>)}
        </section>
      </div>
    </div>
    <RelatedTools current="sign-pdf" look="home" />
  </Layout>
}
