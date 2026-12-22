import { getPageMessages } from '../../lib/i18nLoader'
import { useKoreanCopy } from '../../lib/i18n'
import Head from 'next/head'
import Link from 'next/link'
import { useState } from 'react'
import DeveloperShell from '../../components/DeveloperShell'
import { apiBase } from '../../lib/playground'

const samples = {
  invoice: ['Invoice', {number:'INV-1024',date:'20 Dec 2026',customer:'Acme Studio',amount:'USD 250.00'}],
  receipt: ['Payment receipt', {customer:'Acme Studio',amount:'USD 250.00',date:'20 Dec 2026'}],
  certificate: ['Certificate of completion', {recipient:'Alex Chen',course:'Design systems',date:'20 Dec 2026'}],
}

export default function Templates() {
  const ui = useKoreanCopy()
  const [id, setId] = useState('invoice')
  const [title,data] = samples[id]
  const payload = JSON.stringify({template_id:id,data},null,2)
  const curl = ['curl --fail "'+apiBase+'/templates/render"', '-H "X-API-Key: $SMALLPDF_API_KEY"',
    '-H "Content-Type: application/json"', "-d '"+payload+"'", '-o document.pdf'].join(' \\\n  ')
  return <DeveloperShell>
    <Head>
      <title>{ui("PDF Template API for invoices, receipts and certificates | SmallPDF.us")}</title>
      <meta name="description" content={ui("Generate one-page PDFs from JSON. Choose a template, send your data and download the PDF. Includes a sandbox, n8n node and Zapier app source.")}/>
    </Head>
    <div className="mx-auto max-w-6xl px-5 py-12 sm:py-20">
      <section className="grid items-center gap-10 lg:grid-cols-2">
        <div>
          <div className="mb-5 text-xs font-bold uppercase tracking-widest text-emerald-700">{ui("PDF Template API · v1")}</div>
          <h1 className="text-4xl font-bold tracking-tight sm:text-6xl">{ui("Turn JSON into a finished PDF.")}</h1>
          <p className="my-6 text-lg leading-8 text-slate-600">{ui("Generate invoices, receipts and certificates from your application. Save a reusable layout and send fresh values for each document.")}</p>
          <div className="flex flex-wrap gap-3">
            <Link className="rounded-lg bg-emerald-700 px-5 py-3 font-semibold text-white" href="/developers/console/#templates">{ui("Build a template →")}</Link>
            <a href="#guide" className="rounded-lg border px-5 py-3 font-semibold">{ui("Read the guide")}</a>
          </div>
          <p className="mt-5 text-sm text-slate-600">{ui("One monthly call or one prepaid credit per successful PDF. Sandbox attempts use a separate daily limit.")}</p>
        </div>
        <div className="min-w-0 rounded-3xl bg-emerald-50 p-5 sm:p-8">
          <div className="mb-5 flex flex-wrap gap-2">{Object.keys(samples).map(k=><button key={k} aria-pressed={id===k} onClick={()=>setId(k)}
            className={'rounded-full px-4 py-2 text-sm font-semibold capitalize '+(k===id?'bg-slate-900 text-white':'bg-white')}>{ui(k)}</button>)}</div>
          <div className="min-h-72 rounded bg-white p-7 shadow-lg">
            <div className="mb-5 h-1 w-12 bg-emerald-700"/>
            <h2 className="mb-5 border-b border-emerald-700 pb-4 text-2xl font-bold">{ui(title)}</h2>
            {Object.entries(data).map(([k,v])=><div key={k} className="flex flex-wrap justify-between gap-2 py-2 text-sm"><span className="capitalize text-slate-500">{ui(k)}</span><strong>{v}</strong></div>)}
          </div>
          <p className="mt-4 text-xs text-emerald-900">{ui("Sample data · Select a design to update the request below.")}</p>
        </div>
      </section>
      <section id="guide" className="mt-16 scroll-mt-24 space-y-5 leading-7">
        <h2 className="text-3xl font-bold">{ui("Generate your first PDF")}</h2>
        <p>{ui("1. Create a sandbox key with Render PDF templates access. Set SMALLPDF_API_KEY in your server environment. Keep the key out of client code.")}</p>
        <p>{ui("2. Choose a design above. Run this command in a POSIX shell. A successful request writes document.pdf.")}</p>
        <pre className="overflow-auto rounded-xl bg-slate-950 p-5 text-sm text-emerald-200">{curl}</pre>
        <p>{ui("3. To use your own layout, save a title and text such as")} <code>{'Order for {{customer}}'}</code> {ui("in the console. Copy its template_id and supply exactly the fields in your layout. Personal keys can use saved designs. Project keys can use built-in designs.")}</p>
        <p>{ui("Use printable ASCII and a single A4 page. Field names start with a letter and can contain letters, numbers and underscores. Use up to 24 fields with numbers or strings of up to 240 characters. Templates are plain text. Values are inserted once.")}</p>
        <p>{ui("GET /api/v1/templates lists built-in designs. Rendering is synchronous. Append")} <code>?format=json</code> {ui("for Base64. HTTP 400 indicates invalid fields or page overflow, 403 indicates a key permission issue and 404 means the design is unavailable.")}</p>
        <Link className="inline-block font-semibold text-emerald-700 underline" href="/developers/docs/libraries#integrations">{ui("Connect n8n or Zapier →")}</Link>
      </section>
    </div>
  </DeveloperShell>
}

export function getStaticProps({ locale }) {
  return { props: { messages: getPageMessages(locale, [], 'developers/templates') } }
}
