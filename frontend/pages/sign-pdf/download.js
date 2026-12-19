import { useEffect, useState } from 'react'
import { ArrowLeft, ArrowDownToLine, CheckCircle2, Printer, RotateCcw } from 'lucide-react'
import Layout from '../../components/Layout'
import SEOHead from '../../components/SEOHead'
import HeaderAd from '../../components/HeaderAd'
import SidebarAd from '../../components/SidebarAd'
import ResultTools from '../../components/ResultTools'
import ContinueWith from '../../components/ContinueWith'
import RelatedTools from '../../components/RelatedTools'
import { useNamespaceMessages, useTranslations } from '../../lib/i18n'
import { getPageMessages } from '../../lib/i18nLoader'
import { useLocalizedRouter } from '../../lib/useLocalizedRouter'
import { signing } from '../../lib/signPdf'
import { printBlob } from '../../lib/fileActions'

export async function getStaticProps({ locale }) {
  return { props: { messages: getPageMessages(locale, ['signPdf']) } }
}

export default function SignedDownload() {
  const router = useLocalizedRouter()
  const m = useNamespaceMessages('signPdf')
  const { t } = useTranslations()
  const [result, setResult] = useState(null)
  const [url, setUrl] = useState('')
  const [saved, setSaved] = useState(false)
  useEffect(() => {
    if (!signing.result) return
    const href = URL.createObjectURL(signing.result)
    setUrl(href)
    setResult(signing.result)
    return () => URL.revokeObjectURL(href)
  }, [])
  function reset() {
    signing.reset()
    setResult(null)
    router.replace('/sign-pdf')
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
              <a href={url} download={result.name} onClick={() => setSaved(true)} className="flex gap-2 justify-center items-center bg-[#14130F] text-white rounded-xl p-4 hover:bg-[#2B5BFF] font-bold">
                <ArrowDownToLine size={22}/>{m.save}
              </a>
              <p className="text-center my-3 text-sm text-slate-600" role="status">{saved ? m.done : m.local}</p>
              <div className="flex flex-wrap gap-3 justify-center text-sm font-semibold">
                <button className="flex items-center gap-2 rounded-xl bg-slate-100 p-3" onClick={() => router.push('/sign-pdf/preview')}><ArrowLeft size={17}/>{m.review}</button>
                <button className="flex items-center gap-2 rounded-xl bg-slate-100 p-3" onClick={() => printBlob(result)}><Printer size={17}/>{t('fileActions.print')}</button>
                <button className="flex items-center gap-2 rounded-xl bg-red-50 text-red-700 p-3" onClick={() => { if (saved || window.confirm(m.confirm)) reset() }}><RotateCcw size={17}/>{m.reset}</button>
              </div>
              <ResultTools current="sign-pdf" blob={result} name={result.name}/>
              <ContinueWith current="sign-pdf" blob={result} fileName={result.name}/>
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
      <RelatedTools current="sign-pdf"/>
    </div>
  </Layout>
}
