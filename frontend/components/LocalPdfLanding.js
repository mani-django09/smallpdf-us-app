import { useKoreanCopy } from '../lib/i18n'
import { openToolPreview } from '../lib/previewSelection'
import Link from 'next/link'
import { useRef, useState } from 'react'
import { Upload, Stamp, Layers, PenLine, ShieldCheck, FileText, ArrowRight, X, ChevronDown, Type, Image as Picture, CheckCircle2 } from 'lucide-react'
import PlanLimitsNote from './PlanLimitsNote'
import { useFileSizeGuard } from '../hooks/useFileSizeGuard'
import Layout from './Layout'
import SEOHead from './SEOHead'
import HeaderAd from './HeaderAd'
import RelatedTools from './RelatedTools'
import { useNamespaceMessages } from '../lib/i18n'
import { useLocalizedRouter } from '../lib/useLocalizedRouter'


const primary = 'inline-flex items-center justify-center gap-2 bg-[#14130F] text-white px-6 py-3 rounded-lg font-bold hover:bg-[#2B5BFF] transition-colors shadow-lg'
const sectionTitle = 'text-2xl sm:text-3xl font-extrabold tracking-tight text-center mb-8'


export default function LocalPdfLanding({ tool, namespace, store }) {
  const ui = useKoreanCopy()
  const m = useNamespaceMessages(namespace)
  const { checkFiles, PremiumGateModal } = useFileSizeGuard(tool)
  const isWatermark = tool === 'add-watermark-pdf'
  const HeroIcon = isWatermark ? Stamp : PenLine
  const methods = isWatermark ? [Type, Picture, Layers] : [PenLine, Type, Picture]
  const labels = isWatermark ? [m.text, m.logo, m.repeat] : [m.draw, m.type, m.photo]
  const router = useLocalizedRouter()
  const [file, setFile] = useState(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [drag, setDrag] = useState(false)
  const input = useRef(null)
  const steps = [m.one, m.two, m.three]
  const faq = Array.from({ length: 8 }, (_, i) => [m['q' + (i + 1)], m['a' + (i + 1)]]).filter(([q]) => q)
  const structuredData = {
    '@context': 'https://schema.org',
    '@graph': [
      { '@type': 'WebApplication', name: m.heading, description: m.intro, applicationCategory: 'UtilitiesApplication', operatingSystem: 'Web' },
      { '@type': 'HowTo', name: m.how, step: steps.map((text, i) => ({ '@type': 'HowToStep', position: i + 1, text })) },
      { '@type': 'FAQPage', mainEntity: faq.map(([name, text]) => ({ '@type': 'Question', name, acceptedAnswer: { '@type': 'Answer', text } })) },
    ],
  }
  function choose(files) {
    const f = files?.[0]
    if (!f) return
    setFile(null)
    if (files.length > 1) return setError(m.single)
    if (!f.size || (!/\.pdf$/i.test(f.name) && f.type !== 'application/pdf')) return setError(m.error)
    if (f.size > 100 * 1024 * 1024) return setError(m.large)
    setError('')
    if (!checkFiles([f])) return
    setFile(f)
    proceed(f)
  }
  async function proceed(file) {
    if (!file || busy || !checkFiles([file])) return
    setBusy(true)
    store.reset()
    store.file = file
    try { await openToolPreview(router, tool, store) }
    catch { setError(m.error) }
    finally { setBusy(false) }
  }
  return <Layout title={ui(m.title)} description={m.intro}>
    <SEOHead title={m.title + ' | SmallPDF.us'} description={m.intro} keywords={m.heading} structuredData={structuredData} />
    <div data-homelook-wrap className="min-h-full bg-[#F7F5F0] text-[#14130F]" style={{ fontFamily: "'Sora','Instrument Sans',system-ui,sans-serif" }}>
      <div className="px-4 pt-5"><div className="max-w-4xl mx-auto">{process.env.NODE_ENV === 'production' && <HeaderAd />}</div></div>
      <section id="local-pdf-upload" className="max-w-4xl mx-auto px-4 pt-5 pb-12 text-center">
        <h1 className="text-3xl md:text-4xl font-extrabold tracking-tight mb-3"><span className="text-[#2B5BFF]">{['hi','ja','tr'].includes(router.locale) && m.online + ' '}</span>{ui(m.heading)}{!['hi','ja','tr'].includes(router.locale) && <span className="text-[#2B5BFF]"> {m.online}</span>}</h1>
        <p className="text-base text-slate-600 max-w-2xl mx-auto mb-6">{m.intro}</p>
        <div className="bg-white rounded-2xl shadow-xl border-2 border-slate-100 p-4 sm:p-6 max-w-2xl mx-auto">
          <input ref={input} hidden type="file" accept=".pdf,application/pdf" onChange={e => { choose(e.target.files); e.target.value = '' }} />
          {file ? <div>
            <div className="flex items-center gap-3 text-start pb-5 mb-5 border-b border-slate-200">
              <FileText className="shrink-0 text-blue-600" size={32}/>
              <div className="flex-1 min-w-0"><p className="font-bold truncate" dir="auto">{file.name}</p><p className="text-sm text-slate-600">{Math.max(1, Math.round(file.size / 1024))} KB · PDF</p></div>
              <button aria-label={m.remove} disabled={busy} className="p-2 rounded-lg text-red-700 hover:bg-red-50" onClick={() => setFile(null)}><X size={19}/></button>
            </div>
            <button className={primary} disabled={busy} onClick={() => proceed(file)}>{busy ? m.loading : m.review}<ArrowRight size={19}/></button>
          </div> : <div className={'border-2 border-dashed rounded-xl p-6 sm:p-10 transition-colors ' + (drag ? 'border-blue-600 bg-blue-50' : 'border-slate-300 bg-[#F7F5F0] hover:border-[#14130F]')}
            onDragOver={e => { e.preventDefault(); setDrag(true) }} onDragLeave={() => setDrag(false)}
            onDrop={e => { e.preventDefault(); setDrag(false); choose(e.dataTransfer.files) }}>
            <div className="mx-auto w-16 h-16 rounded-xl bg-[#14130F] text-white flex items-center justify-center shadow-lg mb-4"><HeroIcon size={32}/></div>
            <h2 className="text-xl font-bold mb-2">{m.dropTitle}</h2>
            <PlanLimitsNote tool={tool} />
            <button className={primary} onClick={() => input.current.click()}><Upload size={20}/>{m.choose}</button>
            <div className="flex flex-wrap justify-center mt-5 gap-4 text-xs font-medium text-slate-600">
              {labels.map((item,i) => { const Icon = methods[i]; return <span key={item} className="inline-flex items-center gap-1"><Icon size={15}/>{item}</span> })}
            </div>
          </div>}
          <p className="flex justify-center items-center gap-2 text-sm mt-4 text-emerald-800"><ShieldCheck size={17}/>{m.local}</p>
          {error && <p role="alert" className="text-red-700 mt-3">{ui(error, 'Request failed')}</p>}
        </div>
      </section>
      <section className="bg-white px-4 py-14">
        <div className="max-w-5xl mx-auto">
          <h2 className={sectionTitle}>{m.how}</h2>
          <ol className="grid md:grid-cols-3 gap-5">
            {steps.map((step,i) => <li className="rounded-2xl border border-slate-200 p-6" key={i}>
              <span className="w-10 h-10 grid place-items-center rounded-xl font-bold bg-[#14130F] text-white mb-4">{i+1}</span>
              <h3 className="font-bold mb-2">{[m.choose,m.add,m.save][i]}</h3><p className="leading-7 text-slate-600">{step}</p>
            </li>)}
          </ol>
        </div>
      </section>
      <section className="px-4 py-14 max-w-6xl mx-auto">
        <h2 className={sectionTitle}>{m.methods}</h2>
        <div className="grid md:grid-cols-3 gap-5">
          {methods.map((Icon,i) => <article className="bg-white rounded-2xl border border-slate-200 p-6" key={i}>
            <Icon className="text-[#2B5BFF] mb-4" size={27}/><h3 className="font-bold text-xl mb-2">{labels[i]}</h3>
            <p className="text-slate-600 leading-7">{[m.byHand,m.byName,m.byImage][i]}</p>
          </article>)}
        </div>
        <aside className="mt-5 p-6 rounded-2xl bg-[#E5EBFF]"><h3 className="font-bold text-lg mb-1">{ui(m.tip)}</h3><p className="leading-7">{m.advice}</p></aside>
      </section>
      <section className="bg-white px-4 py-14">
        <div className="max-w-4xl mx-auto">
          <h2 className={sectionTitle}>{m.check}</h2>
          <ul className="space-y-4">{[m.line,m.details,m.checkCopy].map(text => <li className="flex gap-3 leading-7" key={text}><CheckCircle2 className="text-emerald-700 shrink-0 mt-1" size={20}/><span>{text}</span></li>)}</ul>
          {m.example && <article className="mt-7 rounded-xl bg-[#F7F5F0] p-6"><h3 className="font-bold text-lg mb-2">{m.example}</h3><p className="leading-7 text-slate-700">{m.story}</p></article>}
        </div>
      </section>
      <section className="bg-white px-4 pb-12">
        <div className="max-w-4xl mx-auto">
          <h2 className={sectionTitle}>{m.prepare}</h2>
          <div className="divide-y divide-slate-200 border-y border-slate-200">
            {['rotate-pdf','edit-pdf','merge-pdf'].map((tool,i) => (
              <article key={tool} className="grid sm:grid-cols-3 gap-3 py-5">
                <h3 className="font-bold">{m['issue'+i]}</h3>
                <div className="sm:col-span-2"><p className="leading-7 text-slate-600 mb-2">{m['fix'+i]}</p>
                  <Link href={router.href('/'+tool)} locale={false} className="inline-flex gap-2 items-center text-blue-700 font-semibold hover:underline">{m['link'+i]} <ArrowRight size={16}/></Link>
                </div>
              </article>
            ))}
          </div>
        </div>
      </section>
      <section className="max-w-4xl mx-auto py-14 px-4">
        <h2 className={sectionTitle}>{m.questions}</h2>
        {faq.map(([q,a]) => <details key={q} className="bg-white rounded-xl border border-slate-200 mb-3 group">
          <summary className="cursor-pointer p-5 font-bold flex justify-between items-center gap-4">{q}<ChevronDown size={18} className="shrink-0 group-open:rotate-180"/></summary>
          <p className="px-5 pb-5 leading-7 text-slate-600">{a}</p>
        </details>)}
      </section>
      <section className="bg-[#14130F] text-center py-12 px-4">
        <h2 className="text-2xl text-white font-bold mb-5">{ui(m.title)}</h2>
        <button className="inline-flex items-center gap-2 bg-white px-6 py-3 font-bold rounded-xl" onClick={() => { if (file) proceed(file); else { document.getElementById('local-pdf-upload').scrollIntoView(); input.current.click() } }}><Upload size={18}/>{file ? m.review : m.choose}</button>
      </section>
      <RelatedTools current={tool} look="home"/>
    </div>
    {PremiumGateModal}
  </Layout>
}
