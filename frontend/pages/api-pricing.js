import useDeveloperPlans from '../hooks/useDeveloperPlans'
import Link from 'next/link'
import DeveloperShell from '../components/DeveloperShell'
import { useEffect } from 'react'
import Head from 'next/head'
import ApiCostCalculator from '../components/ApiCostCalculator'
import ApiPlans from '../components/ApiPlans'
import { getPageMessages } from '../lib/i18nLoader'

export default function ApiPricing() {
  const data = useDeveloperPlans()
  useEffect(() => {
    if (data && window.location.hash === '#calculator') {
      document.getElementById('calculator')?.scrollIntoView()
    }
  }, [data])
  return <DeveloperShell>
    <Head><title>API plans &amp; pricing | SmallPDF.us</title></Head>
    <div className="max-w-6xl mx-auto px-5 py-12 space-y-8">
      <div className="bg-slate-900 rounded-3xl p-7 sm:p-12 text-white">
        <Link href="/developers" className="text-emerald-300 font-semibold">Developer API</Link>
        <h1 className="text-3xl sm:text-4xl font-extrabold my-4">API plans &amp; pricing</h1>
        <p className="text-slate-200">Website plans include monthly calls. API subscriptions and one-time packs add credits to a separate wallet shared by prepaid keys.</p>
        <a className="mt-4 inline-block font-semibold text-emerald-300" href="#calculator">Estimate monthly costs ↓</a>
      </div>
      {data ? <ApiPlans data={data} /> : <p>{data === false ? 'Pricing unavailable. Please refresh.' : 'Loading current prices…'}</p>}
      <div id="calculator" className="scroll-mt-24">{data && <ApiCostCalculator data={data} />}</div>
    </div>
  </DeveloperShell>
}
export async function getStaticProps({ locale }) {
  return { props: { messages: getPageMessages(locale, []) }, revalidate: 86400 }
}
