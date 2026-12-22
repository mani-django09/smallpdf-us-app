import { useKoreanCopy } from '../lib/i18n'
import useDeveloperPlans from '../hooks/useDeveloperPlans'
import Link from 'next/link'
import DeveloperShell from '../components/DeveloperShell'
import { useEffect } from 'react'
import Head from 'next/head'
import ApiCostCalculator from '../components/ApiCostCalculator'
import ApiPlans from '../components/ApiPlans'
import { getPageMessages } from '../lib/i18nLoader'

export default function ApiPricing() {
  const ui = useKoreanCopy()
  const data = useDeveloperPlans()
  useEffect(() => {
    if (data && window.location.hash === '#calculator') {
      document.getElementById('calculator')?.scrollIntoView()
    }
  }, [data])
  return <DeveloperShell>
    <Head><title>{ui("API plans & pricing | SmallPDF.us")}</title></Head>
    <div className="max-w-6xl mx-auto px-5 py-12 space-y-8">
      <div className="bg-slate-900 rounded-3xl p-7 sm:p-12 text-white">
        <Link href="/developers" className="text-emerald-300 font-semibold">{ui("Developer API")}</Link>
        <h1 className="text-3xl sm:text-4xl font-extrabold my-4">{ui("API plans & pricing")}</h1>
        <p className="max-w-2xl text-slate-200">{ui("Test for free, then go live with")} {data?.includedCalls ?? data?.monthlyCalls?.free} {ui("included calls per month. Scale with an API subscription or buy credits once. No paid PDF tools membership required.")}</p>
        <a className="mt-4 inline-block font-semibold text-emerald-300" href="#calculator">{ui("Estimate monthly costs ↓")}</a>
      </div>
      <section aria-label={ui("API billing modes")} className="grid gap-4 md:grid-cols-3">
        {[
          ['Sandbox', 'Test key', '10 attempts per UTC day. Test conversions, background jobs and batches with up to three files of 2 MiB each, free of charge.', '/developers/console/#overview', 'Set up a test key'],
          ['Monthly calls', 'Default for live keys', 'Live keys share a monthly allowance. Existing website benefits still apply. Calls stop at the limit and never switch to paid credits automatically.', '/developers/docs/usage/#quota', 'Check included calls'],
          ['Prepaid credits', 'Opt in per live key', 'API subscriptions and one-time packs fund one wallet. Each successful output costs credits based on the operation. Monthly calls stay untouched.', '/developers/console/#billing', 'Manage wallet'],
        ].map(([name, label, description, href, action]) =>
          <div key={name} className="flex flex-col rounded-2xl border p-5">
            <p className="text-xs font-semibold uppercase tracking-wider text-emerald-700">{ui(label)}</p>
            <h2 className="mt-2 text-xl font-bold">{ui(name)}</h2>
            <p className="my-3 flex-1 text-sm leading-6 text-slate-600">{ui(description)}</p>
            <Link href={href} className="text-sm font-semibold text-emerald-800 hover:underline">{ui(action)} →</Link>
          </div>)}
      </section>
      {data ? <ApiPlans data={data} /> : <p>{data === false ? ui('Pricing unavailable. Please refresh.') : ui('Loading current prices…')}</p>}
      <div id="calculator" className="scroll-mt-24">{data && <ApiCostCalculator data={data} />}</div>
    </div>
  </DeveloperShell>
}
export async function getStaticProps({ locale }) {
  return { props: { messages: getPageMessages(locale, [], 'api-pricing') }, revalidate: 86400 }
}
