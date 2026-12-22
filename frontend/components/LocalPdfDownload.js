import useLocalPdfUsage from '../hooks/useLocalPdfUsage'
import { openPdf, makeCopy } from '../lib/signPdf'
import { artwork, applyWatermark, pageSet } from '../lib/watermark'
import { recordConversion } from '../lib/usage.mjs'
import useOutput from '../hooks/useOutput'
import { useEffect, useState } from 'react'
import { ArrowLeft, ArrowDownToLine, CheckCircle2, Printer, RotateCcw } from 'lucide-react'
import Layout from './Layout'
import SEOHead from './SEOHead'
import HeaderAd from './HeaderAd'
import SidebarAd from './SidebarAd'
import ResultTools from './ResultTools'
import ContinueWith from './ContinueWith'
import RelatedTools from './RelatedTools'
import { useNamespaceMessages, useTranslations } from '../lib/i18n'
import { useLocalizedRouter } from '../lib/useLocalizedRouter'
import { printBlob } from '../lib/fileActions'


export default function LocalPdfDownload({ tool, namespace, store }) {
  const output = useOutput()
  const { countExport, DailyLimitGate } = useLocalPdfUsage(tool)
  async function rebuild() {
    const file = store.file
    const started = performance.now()
    const doc = await openPdf(file)
    try {
      const o = store.options
      const copy = tool === 'sign-pdf'
        ? await makeCopy(file, doc, store.marks, () => {})
        : await applyWatermark(file, doc, o, artwork(o), pageSet(o.range, doc.numPages), () => {})
      const elapsed = performance.now() - started
      if (store.file !== file || !await countExport(rebuild) || store.file !== file) return
      recordConversion()
      const link = document.createElement('a')
      link.download = output.filename(copy.name)
      link.href = URL.createObjectURL(copy)
      link.click()
      setTimeout(() => URL.revokeObjectURL(link.href), 30000)
      return elapsed
    } finally { await doc.destroy() }
  }
  const router = useLocalizedRouter()
  const m = useNamespaceMessages(namespace)
  const { t } = useTranslations()
  const [result, setResult] = useState(null)
  const [url, setUrl] = useState('')
  const [saved, setSaved] = useState(false)
  useEffect(() => {
    if (!store.result) return
    const href = URL.createObjectURL(store.result)
    setUrl(href)
    setResult(store.result)
    return () => URL.revokeObjectURL(href)
  }, [store])
  function reset() {
    store.reset()
    setResult(null)
    router.replace('/' + tool)
  }
  return <Layout title={m.save} description={m.done}>
    <SEOHead noIndex title={m.save} description={m.done}/>
    <div data-homelook-wrap className="bg-[#F7F5F0] min-h-screen text-[#14130F]">
      <div className="bg-white py-4 px-4 border-b border-slate-200"><div className="max-w-4xl mx-auto">{process.env.NODE_ENV === 'production' && <HeaderAd />}</div></div>
      <div className="max-w-5xl mx-auto px-4 py-10 grid lg:grid-cols-3 gap-6">
        <section className="lg:col-span-2 rounded-2xl shadow-sm bg-white border border-slate-200 overflow-hidden">
          <div className="text-center p-6 bg-[#F7F5F0] border-b border-slate-200">
            {result && <CheckCircle2 className="mx-auto text-emerald-700 mb-3" size={46}/>}
            <h1 className="text-2xl font-extrabold">{result ? t('download.heading') : m.save}</h1>
          </div>
          <div className="p-6 sm:p-8" data-clarity-mask="true">
            {result ? <>
              <p className="font-bold break-all mb-4 text-center" dir="auto">{result.name}</p>
              <a href={url} download={output.filename(result.name)} onClick={() => setSaved(true)} className="flex gap-2 justify-center items-center bg-[#14130F] text-white rounded-xl p-4 hover:bg-[#2B5BFF] font-bold">
                <ArrowDownToLine size={22}/>{m.save}
              </a>
              <p className="text-center my-3 text-sm text-slate-600" role="status">{saved ? m.done : m.local}</p>
              <div className="flex flex-wrap gap-3 justify-center text-sm font-semibold">
                <button className="flex items-center gap-2 rounded-xl bg-slate-100 p-3" onClick={() => router.push('/' + tool + '/preview')}><ArrowLeft size={17}/>{m.review}</button>
                <button className="flex items-center gap-2 rounded-xl bg-slate-100 p-3" onClick={() => printBlob(result)}><Printer size={17}/>{t('fileActions.print')}</button>
                <button className="flex items-center gap-2 rounded-xl bg-red-50 text-red-700 p-3" onClick={() => { if (saved || window.confirm(m.confirm)) reset() }}><RotateCcw size={17}/>{m.reset}</button>
              </div>
              <ResultTools local={{ elapsed: store.elapsed, rebuild }} output={output} current={tool} blob={result} name={result.name} original={store.file} startPage={store.marks?.[0]?.page}/>
              <ContinueWith current={tool} blob={result} fileName={result.name}/>
            </> : <div className="text-center"><p>{m.expired}</p><button onClick={reset} className="mt-5 rounded-xl py-3 px-6 bg-black text-white font-bold">{m.choose}</button></div>}
          </div>
        </section>
        <aside className="space-y-5">
          <div className="p-5 bg-white rounded-2xl border border-slate-200"><h2 className="font-bold mb-3">{m.check}</h2>
            <p className="text-slate-600 leading-7">{m.checkCopy}</p>
          </div>
          <SidebarAd />
        </aside>
      </div>
      {DailyLimitGate}
      <RelatedTools current={tool}/>
    </div>
  </Layout>
}
