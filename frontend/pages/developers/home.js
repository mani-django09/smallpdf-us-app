import { useKoreanCopy } from '../../lib/i18n'
import Head from 'next/head'
import { useState } from 'react'
import { ArrowRight, ArrowUpRight, Check, Copy, FileText, Layers, ScanLine, Terminal, Webhook, Menu, X, Download } from 'lucide-react'
import { example, operations, sdkDownloads } from '../../lib/playground'
import useDeveloperPlans from '../../hooks/useDeveloperPlans'
import { getPageMessages } from '../../lib/i18nLoader'

// Keep authenticated navigation on the origin that owns the existing login.
const site = 'https://smallpdf.us'
const docs = site + '/developers/docs/'
const consoleUrl = site + '/developers/console/'
const pricing = site + '/api-pricing/'
const links = [['Products', '#products'], ['Docs', docs + 'start/'], ['API reference', docs + 'reference/'], ['Pricing', pricing], ['Status', site + '/status/']]
const samples = [
  ['compress', 'Compress', { target_kb: '100' }, 'Shrink a PDF to a target size.'],
  ['merge', 'Merge', {}, 'Combine two PDFs in upload order.'],
  ['html-to-pdf', 'HTML to PDF', {}, 'Render an HTML file as a PDF.'],
]
const features = [
  [FileText, 'Generate documents', 'Create invoices, receipts and certificates from JSON or your own HTML.', 'Explore templates', site + '/developers/templates/'],
  [ScanLine, 'Read scanned PDFs', 'Run OCR on scanned pages, then extract text for search or indexing.', 'View OCR parameters', docs + 'reference/#ocr-pdf'],
  [Layers, 'Chain operations', 'Watermark and compress a PDF in one request. Save the workflow for the next file.', 'Build a workflow', docs + 'automation/#workflows'],
  [Webhook, 'Process in the background', 'Submit a batch, track each job and receive a signed webhook when it finishes.', 'See async jobs', docs + 'automation/#async'],
]
const wrap = 'mx-auto max-w-7xl px-5 sm:px-10'
const primary = 'inline-flex items-center justify-center gap-3 rounded-lg bg-emerald-300 px-5 py-3 font-semibold text-slate-950 hover:bg-emerald-200'

function Brand() {
  return <a href="#top" className="inline-flex items-center gap-2 text-lg font-bold tracking-tight">
    <Terminal className="rounded-lg bg-emerald-300 p-1.5 text-slate-950" size={32}/>SmallPDF.us
    <span className="border-l border-white/25 pl-2 font-mono text-sm font-medium text-emerald-300">API</span>
  </a>
}

function Sample() {
  const ui = useKoreanCopy()
  const [index, select] = useState(0)
  const [lang, language] = useState('cURL')
  const [feedback, setFeedback] = useState('')
  const [id,, params, description] = samples[index]
  const code = example(operations.find(op => op.id === id), params, [], lang)
  async function copy() {
    try { await navigator.clipboard.writeText(code); setFeedback(ui('Copied')) }
    catch { setFeedback(ui('Select code manually')) }
    setTimeout(() => setFeedback(''), 2000)
  }
  return <div className="min-w-0 rounded-2xl border border-white/20 bg-[#0b1525] shadow-2xl">
    <div className="flex flex-wrap gap-1 rounded-t-2xl border-b border-white/10 bg-white/5 p-2 text-sm">
      {samples.map(([key, label], i) => <button key={key} aria-pressed={index === i}
        className={'rounded-lg px-3 py-2 font-semibold ' + (index === i ? 'bg-white/10 text-white' : 'text-slate-400 hover:text-white')}
        onClick={() => { select(i); setFeedback('') }}>{ui(label)}</button>)}
    </div>
    <div className="px-4 pb-5 sm:px-6">
      <div className="flex flex-wrap items-center justify-between gap-3 py-5 text-xs">
        <div className="flex gap-4">{['cURL', 'Python SDK', 'Node SDK'].map(l =>
          <button key={l} aria-pressed={lang === l} onClick={() => { language(l); setFeedback('') }}
            className={lang === l ? 'font-bold text-emerald-300' : 'text-slate-300 hover:text-white'}>{l}</button>)}</div>
        <button onClick={copy} aria-live="polite" className="inline-flex items-center gap-2 text-slate-300 hover:text-white"><Copy size={14}/>{feedback || ui('Copy')}</button>
      </div>
      <div className="font-mono text-sm"><b className="mr-2 text-emerald-300">POST</b>/api/v1/{id}</div>
      <pre tabIndex={0} aria-label={ui("Request example")} className="my-4 min-h-40 overflow-x-auto text-xs leading-6 text-sky-100 sm:text-sm sm:leading-6"><code>{code.split(/("[^"]*")/g).map((part,i) =>
        <span key={i} className={i % 2 ? 'text-emerald-200' : ''}>{part}</span>)}</code></pre>
      <div className="border-t border-white/10 pt-4 text-sm text-slate-300">
        {index === 0 ? <><div className="flex flex-wrap items-center justify-between gap-2 text-xs">{ui("Sample files · 100 KB target")}<span className="flex items-center gap-1 text-emerald-300"><Check size={14}/>{ui("68% smaller")}</span></div>
          <div className="mt-3 flex items-center gap-3 font-mono"><a download href="/demos/input.pdf" className="underline">166.9 KB</a><ArrowRight size={16}/><a download href="/demos/signal-report-100kb.pdf" className="flex items-center gap-2 text-emerald-300 underline">53.6 KB<Download size={15}/></a></div></> :
          <a className="block underline" href={docs + 'reference/#' + id}>{ui(description)} {ui("View parameters →")}</a>}
      </div>
    </div>
  </div>
}

export default function DeveloperHome() {
  const ui = useKoreanCopy()
  const [open, toggle] = useState(false)
  const data = useDeveloperPlans()
  const free = data?.includedCalls ?? data?.monthlyCalls?.free
  const title = 'PDF API for developers | SmallPDF.us'
  const description = 'Generate, compress and merge PDFs with a REST API. Explore working examples, SDKs, OCR, batch jobs and signed webhooks.'
  return <div id="top" lang="en" dir="ltr" className="bg-white text-slate-950" style={{colorScheme:'light'}}>
    <Head>
      <title>{ui(title)}</title><meta name="description" content={ui(description)}/>
      <link rel="canonical" href="https://developers.smallpdf.us/"/>
      <meta property="og:title" content={ui(title)}/><meta property="og:description" content={ui(description)}/>
      <meta property="og:url" content="https://developers.smallpdf.us/"/><meta property="og:type" content="website"/>
    </Head>
    <div className="bg-[#091423] text-white" style={{backgroundImage:'radial-gradient(ellipse at 82% 38%, #105052, transparent 55%)'}}>
      <header className="border-b border-white/10">
        <div className={wrap + ' relative flex h-20 items-center justify-between gap-2'}>
          <Brand/>
          <nav id="navigation" aria-label={ui("Developer navigation")} className={(open ? 'flex' : 'hidden') + ' absolute inset-x-0 top-full z-10 flex-col gap-5 bg-[#091423] p-6 text-sm font-medium text-slate-200 lg:static lg:flex lg:flex-row lg:gap-8 lg:bg-transparent lg:p-0'}>
            {links.map(([name,url]) => <a key={name} href={url} onClick={() => toggle(false)} className="hover:text-emerald-300">{ui(name)}</a>)}
          </nav>
          <div className="flex items-center gap-2"><a className="flex items-center gap-1 rounded-lg border border-white/25 px-3 py-2 text-sm hover:border-emerald-300" href={consoleUrl}>{ui("Console")} <ArrowUpRight size={15}/></a>
            <button className="lg:hidden" aria-controls="navigation" aria-expanded={open} aria-label={ui("Menu")} onClick={() => toggle(!open)}>{open ? <X/> : <Menu/>}</button></div>
        </div>
      </header>
      <main>
        <div className={wrap + ' grid items-center gap-10 py-14 lg:grid-cols-[0.94fr_1.06fr] lg:gap-16 lg:py-24'}>
          <div>
            <p className="mb-6 font-mono text-xs font-semibold uppercase tracking-widest text-emerald-300">REST API v1 &nbsp; / &nbsp; {operations.length} {ui("operations")}</p>
            <h1 className="text-5xl font-bold leading-[1.04] tracking-[-0.055em] sm:text-6xl xl:text-7xl">{ui("Build PDF tools")}<br/>{ui("into")} <span className="text-emerald-300">{ui("your app.")}</span></h1>
            <p className="mt-6 max-w-lg text-lg leading-8 text-slate-300">{ui("Turn HTML into invoices, shrink uploads and extract text from scans. Send a single request or process a batch in the background.")}</p>
            <div className="mt-8 flex flex-wrap gap-3 text-sm">
              <a href={consoleUrl + '#overview'} className={primary}>{ui("Get a free API key")} <ArrowRight size={17}/></a>
              <a href={docs + 'start/'} className="rounded-lg border border-white/25 px-5 py-3 font-semibold hover:border-emerald-300">{ui("Read the docs")}</a>
            </div>
            <p className="mt-5 text-sm text-slate-300">{free != null && free + ' free live calls per month · '}{ui("10 sandbox attempts per day")}</p>
          </div>
          <Sample/>
        </div>
        <div className="border-y border-white/10">
          <div className={wrap + ' flex flex-wrap items-center justify-between gap-5 py-6 text-sm'}>
            <span className="font-mono text-xs uppercase tracking-widest text-slate-400">{ui("Integrate with")}</span>
            {Object.entries(sdkDownloads).map(([name,sdk]) => <a className="flex items-center gap-2 hover:text-emerald-300" key={name} href={site + '/sdks/' + sdk.file}>{ui(name)}<Download size={14}/></a>)}
            {['PHP', 'Laravel', 'n8n', 'WordPress'].map(label => <a className="hover:text-emerald-300" key={label} href={docs + 'libraries/'}>{ui(label)} ↗</a>)}
          </div>
        </div>
        <section id="products" className="bg-white text-slate-950">
          <div className={wrap + ' py-16 lg:py-24'}>
            <h2 className="text-3xl font-bold tracking-tight sm:text-4xl">{ui("What are you building?")}</h2>
            <div className="mt-9 grid gap-8 sm:grid-cols-2 lg:grid-cols-4">
              {features.map(([Icon,name,body,action,url]) => <article key={name} className="flex flex-col items-start border-t border-slate-200 pt-6">
                <Icon className="mb-5 text-emerald-700" size={28}/><h3 className="text-lg font-bold">{ui(name)}</h3>
                <p className="mb-5 mt-2 text-sm leading-6 text-slate-600">{ui(body)}</p>
                <a className="mt-auto text-sm font-semibold text-emerald-800 hover:underline" href={url}>{ui(action)} →</a>
              </article>)}
            </div>
          </div>
        </section>
        <section className="bg-emerald-50 text-slate-950">
          <div className={wrap + ' grid items-center gap-8 py-14 md:grid-cols-2'}>
            <div><h2 className="text-3xl font-bold tracking-tight">{ui("Try it with a sample PDF")}</h2>
              <p className="my-4 max-w-md leading-7 text-slate-700">{ui("Create a sandbox key, load the demo file and check whether the compressed PDF fits a 100 KB upload limit.")}</p>
              <a className="font-semibold text-emerald-900 underline" href={consoleUrl + '?demo=100kb#playground'}>{ui("Open the playground →")}</a></div>
            <div className="rounded-2xl border border-emerald-900/10 bg-white p-6">
              <h3 className="text-xl font-bold">{ui("Plan your monthly usage")}</h3>
              <p className="my-3 text-sm leading-6 text-slate-600">{ui("Start with included calls. For higher volume, choose prepaid credits or an API subscription. Only keys you switch to credits use the wallet.")}</p>
              <a className="font-semibold text-emerald-800 hover:underline" href={pricing + '#calculator'}>{ui("Estimate costs →")}</a>
            </div>
          </div>
        </section>
      </main>
      <footer className={wrap + ' flex flex-wrap items-center justify-between gap-6 py-9 text-sm text-slate-300'}>
        <Brand/><a href={docs + 'changelog/'}>{ui("Changelog")}</a><a href={site + '/developers/'}>{ui("Full documentation")}</a><a href={site}>{ui("PDF tools ↗")}</a>
      </footer>
    </div>
  </div>
}

export function getStaticProps({ locale }) {
  return { props: { messages: getPageMessages(locale, [], 'developers/home') } }
}
