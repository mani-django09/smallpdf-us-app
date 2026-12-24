import { useKoreanCopy } from '../../lib/i18n'
import withPreviewSelection from '../../components/withPreviewSelection'
import { discardPreview } from '../../lib/previewSelection'
import NextImage from 'next/image'
import { recordConversion } from '../../lib/usage.mjs'
import { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowLeft, ArrowRight, Layers, ShieldCheck } from 'lucide-react'
import ToolProgress from '../../components/ToolProgress'
import useLocalPdfUsage from '../../hooks/useLocalPdfUsage'
import Layout from '../../components/Layout'
import HeaderAd from '../../components/HeaderAd'
import SEOHead from '../../components/SEOHead'
import { getPageMessages } from '../../lib/i18nLoader'
import { useNamespaceMessages } from '../../lib/i18n'
import { useLocalizedRouter } from '../../lib/useLocalizedRouter'
import { openPdf } from '../../lib/signPdf'
import { watermark, artwork, boxes, pageSet, readLogo, applyWatermark } from '../../lib/watermark'

export async function getStaticProps({ locale }) {
  return { props: { messages: getPageMessages(locale, ['watermark']) } }
}

const button = 'rounded-xl px-3 py-2 font-semibold text-sm border border-slate-200 hover:border-blue-500 disabled:opacity-40'
const input = 'mt-1 w-full min-w-0 rounded-lg border border-slate-300 bg-white px-3 py-2 text-base font-normal'
const primary = 'flex items-center justify-center gap-2 rounded-xl bg-[#14130F] text-white font-bold p-4 hover:bg-[#2B5BFF] disabled:opacity-40'

function Sheet({ doc, page, art, options, included, m }) {
  const ui = useKoreanCopy()
  const ref = useRef(null)
  const [ratio, setRatio] = useState(0)
  useEffect(() => {
    let task, canceled = false
    doc.getPage(page).then(async p => {
      if (canceled) return
      const v = p.getViewport({ scale: 1 })
      const viewport = p.getViewport({ scale: 1700 / Math.max(v.width, v.height) })
      const canvas = ref.current
      canvas.width = Math.round(viewport.width)
      canvas.height = Math.round(viewport.height)
      task = p.render({ canvasContext: canvas.getContext('2d'), viewport })
      await task.promise
      if (!canceled) setRatio(v.width / v.height)
    }).catch(() => { if (!canceled) setRatio(-1) })
    return () => { canceled = true; task?.cancel() }
  }, [doc, page])
  return <>
    {ratio <= 0 && <p role="status" className="p-6">{ratio ? ui(m.error) : m.loading}</p>}
    <div className="relative mx-auto shadow-lg bg-white" hidden={ratio <= 0} style={{ maxWidth: ratio > 0 ? ratio * 790 : undefined }}>
      <canvas ref={ref} className="block w-full"/>
      {included && ratio > 0 && boxes(options, art, ratio).map((b, i) =>
        <NextImage unoptimized width={1000} height={Math.max(1, Math.round(1000 * art.ratio))} alt="" draggable="false" src={art.src} key={i} className="absolute pointer-events-none"
          style={{ top: b.y * 100 + '%', left: b.x * 100 + '%', width: b.w * 100 + '%', height: b.h * 100 + '%', opacity: options.opacity / 100 }}/>)}
    </div>
  </>
}

function Studio({ doc, m }) {
  const ui = useKoreanCopy()
  const { countExport, DailyLimitGate, setCopy, fallback } = useLocalPdfUsage('add-watermark-pdf')
  const router = useLocalizedRouter()
  const [page, setPage] = useState(watermark.page)
  const [o, setOptions] = useState(watermark.options || {
    mode: 'text', text: m.draft, color: '#b42338', logo: null, angle: -30,
    opacity: 26, size: 68, position: 4, repeat: false, range: '',
  })
  const [logoError, setLogoError] = useState(false)
  const [reading, setReading] = useState(false)
  const [progress, setProgress] = useState(null)
  const [error, setError] = useState(false)
  const busy = progress !== null
  const { mode, logo: logoImage, text, color, angle } = o
  const art = useMemo(() => artwork({ mode, logo: logoImage, text, color, angle }), [mode, logoImage, text, color, angle])
  const pages = useMemo(() => pageSet(o.range, doc.numPages), [o.range, doc.numPages])
  const patch = values => { setOptions(prev => ({ ...prev, ...values })); setError(false) }
  useEffect(() => { watermark.options = o; watermark.page = page }, [o, page])
  async function logo(file) {
    if (!file) return
    setReading(true)
    setLogoError(false)
    try { patch({ logo: await readLogo(file) }) }
    catch { setLogoError(true); patch({ logo: null }) }
    finally { setReading(false) }
  }
  async function save() {
    const file = watermark.file
    if (!pages || !art || !file || busy) return
    setError(false)
    setProgress(0)
    try {
      const started = performance.now()
      const result = await applyWatermark(file, doc, o, art, pages, setProgress)
      if (watermark.file !== file) return
      const elapsed = performance.now() - started
      if (!await countExport(save)) return
      if (watermark.file !== file) return
      watermark.elapsed = elapsed
      watermark.result = result
      setCopy(result)
      recordConversion()
      discardPreview()
      await router.push('/add-watermark-pdf/download')
    } catch { setError(true) }
    finally { setProgress(null) }
  }
  return <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_350px] items-start" data-clarity-mask="true">
    {DailyLimitGate}
    {fallback(m.save)}
    <section className="bg-[#E7EAF0] rounded-2xl p-3 sm:p-5 min-w-0 lg:sticky lg:top-4">
      <div className="flex items-center justify-between flex-wrap gap-3 mb-4">
        <span dir="auto" className="text-sm font-semibold truncate max-w-full">{watermark.file?.name}</span>
        <div className="flex gap-3 items-center mx-auto sm:mx-0" dir="ltr">
          <button className={button + ' bg-white'} aria-label={m.prev} onClick={() => setPage(page - 1)} disabled={page <= 1}><ArrowLeft size={17}/></button>
          <span className="text-sm font-bold">{page} / {doc.numPages}</span>
          <button className={button + ' bg-white'} aria-label={m.next} onClick={() => setPage(page + 1)} disabled={page >= doc.numPages}><ArrowRight size={17}/></button>
        </div>
      </div>
      {pages && !pages.has(page) && <p className="text-sm text-center mb-3">{m.excluded} <button className="underline font-bold" onClick={() => setPage(pages.values().next().value)}>{m.show}</button></p>}
      <Sheet key={page} doc={doc} page={page} art={art} options={o} included={pages?.has(page)} m={m}/>
    </section>
    <fieldset disabled={busy} className="min-w-0 bg-white border border-slate-200 shadow-sm rounded-2xl p-5 space-y-4 text-sm font-semibold">
      <div className="grid grid-cols-2 gap-2">
        {['text','logo'].map(mode => <button key={mode} className={button + (o.mode === mode ? ' bg-[#14130F] text-white' : '')}
          aria-pressed={o.mode === mode} onClick={() => { if (mode !== o.mode) patch({ mode, angle: mode === 'logo' ? 0 : -30 }) }}>{m[mode]}</button>)}
      </div>
      {o.mode === 'text' ? <div className="flex items-center gap-2">
        <input aria-label={m.text} className={input} maxLength={100} dir="auto" value={o.text} onChange={e => patch({ text: e.target.value })}/>
        <input type="color" className="mt-1 w-12 h-10 shrink-0 cursor-pointer" aria-label={m.color} value={o.color} onChange={e => patch({ color: e.target.value })}/>
      </div> : <label className="block">PNG / JPG · 10 MB
        <input className={input} disabled={reading} type="file" accept="image/png,image/jpeg" onChange={e => logo(e.target.files[0])}/>
        {logoError && <span role="alert" className="text-red-700">{m.logoError}</span>}
      </label>}
      {[['opacity',5,100,'%'],['size',8,94,'%'],['angle',-90,90,'°']].map(([key,min,max,unit]) =>
        <label key={key} className="block">{m[key]} <bdi dir="ltr" className="text-blue-700">{o[key]}{unit}</bdi>
          <input type="range" className="w-full block mt-2 accent-[#2B5BFF]" min={min} max={max} value={o[key]} onChange={e => patch({ [key]: +e.target.value })}/>
        </label>)}
      <label className="flex gap-2 items-center"><input type="checkbox" checked={o.repeat} onChange={e => patch({ repeat: e.target.checked })}/>{m.repeat}</label>
      {!o.repeat && <div className="flex items-center justify-between gap-3"><span>{m.position}</span>
        <div className="grid grid-cols-3 gap-1" dir="ltr">{Array.from({length:9},(_,i) =>
          <button key={i} className={'grid place-items-center w-9 h-8 border rounded-md ' + (o.position === i ? 'bg-blue-600 text-white' : 'bg-slate-50')}
            aria-label={m.position + ' ' + (i+1)} aria-pressed={o.position === i} onClick={() => patch({ position: i })}>{'↖↑↗←•→↙↓↘'[i]}</button>)}</div></div>}
      <label className="block">{m.pages}
        <input dir="ltr" className={input} maxLength={240} placeholder="1, 3-5" value={o.range} onChange={e => patch({ range:e.target.value })}/>
        <span className="block mt-1 text-xs font-normal text-slate-600">{ui(m.hint)}</span>
      </label>
      {!pages && <p className="text-red-700" role="alert">{m.invalid}</p>}
      {error && <p className="text-red-700" role="alert">{ui(m.error)}</p>}
      {busy && pages && <ToolProgress label={progress < pages.size ? m.apply : undefined}
        progress={progress < pages.size ? { phase: 'watermark', fraction: progress / pages.size } : { phase: 'saving' }} />}
      <button className={primary + ' w-full'} disabled={!art || !pages || reading || busy} onClick={save}>
        <Layers size={18}/>{m.apply} {pages && <bdi dir="ltr">({busy ? progress + '/' : ''}{pages.size})</bdi>}
      </button>
      <p className="text-xs font-normal text-center text-slate-600">{m.local}</p>
    </fieldset>
  </div>
}

function WatermarkPreview() {
  const m = useNamespaceMessages('watermark')
  const router = useLocalizedRouter()
  const [doc, setDoc] = useState(null)
  const [error, setError] = useState('')
  useEffect(() => {
    if (!watermark.file) { setError(m.expired); return }
    let disposed = false, current
    openPdf(watermark.file).then(pdf => {
      if (disposed) { pdf.destroy(); return }
      current = pdf
      setDoc(pdf)
    }).catch(e => { if (!disposed) setError(e.name === 'PasswordException' ? m.locked : m.error) })
    return () => { disposed = true; current?.destroy() }
  }, [m])
  return <Layout title={m.review} description={m.intro}>
    <SEOHead title={m.review} description={m.intro} noIndex/>
    <div className="bg-[#F7F5F0] px-4 py-6 min-h-screen text-[#14130F]">
      <div className="max-w-6xl mx-auto">
        <header className="flex flex-wrap items-center gap-4 mb-5">
          <button className={button} onClick={() => { watermark.reset(); router.replace('/add-watermark-pdf') }}>{m.reset}</button>
          <h1 className="text-2xl font-extrabold">{m.review}</h1>
          <span className="hidden md:flex items-center gap-2 text-sm font-semibold text-emerald-800"><ShieldCheck size={16}/>{m.local}</span>
        </header>
        {process.env.NODE_ENV === 'production' && <HeaderAd/>}
        {doc ? <Studio doc={doc} m={m}/> : <div className="p-10 text-center bg-white rounded-xl">
          <p role="status">{error || m.loading}</p>
          {error && <button className={primary + ' mx-auto mt-5'} onClick={() => router.replace('/add-watermark-pdf')}>{m.choose}</button>}
        </div>}
      </div>
    </div>
  </Layout>
}

export default withPreviewSelection(WatermarkPreview, 'add-watermark-pdf', watermark)
