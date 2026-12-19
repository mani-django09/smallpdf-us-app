import useDeveloperPlans from '../hooks/useDeveloperPlans'
import Link from 'next/link'
import Layout from '../components/Layout'
import ApiPlans from '../components/ApiPlans'
import { getPageMessages } from '../lib/i18nLoader'

export default function ApiPricing() {
  const data = useDeveloperPlans()
  return <Layout title="Developer API pricing">
    <div className="max-w-6xl mx-auto px-5 py-12 space-y-8">
      <div className="bg-slate-900 rounded-3xl p-7 sm:p-12 text-white">
        <Link href="/developers" className="text-emerald-300 font-semibold">Developer API</Link>
        <h1 className="text-3xl sm:text-4xl font-extrabold my-4">API plans &amp; pricing</h1>
        <p className="text-slate-200">Start with monthly calls or fund a shared credit wallet for your API keys.</p>
      </div>
      {data ? <ApiPlans data={data} /> : <p>{data === false ? 'Pricing unavailable. Please refresh.' : 'Loading current prices…'}</p>}
      <section className="rounded-2xl bg-emerald-50 text-emerald-950 p-6 space-y-3">
        <h2 className="text-lg font-bold">What does a conversion cost?</h2>
        <p>Credits per successful output, including individual batch outputs.</p>
        {data?.rates && <ul className="grid gap-1 sm:grid-cols-2">{Object.entries(data.rates).map(([path, cost]) =>
          <li key={path}><code>{path}</code> · {cost} {cost === 1 ? 'credit' : 'credits'}</li>)}</ul>}
        <Link className="font-bold underline" href="/account/api/#billing">View one-time packs and billing →</Link>
      </section>
    </div>
  </Layout>
}
export async function getStaticProps({ locale }) {
  return { props: { messages: getPageMessages(locale, []) }, revalidate: 86400 }
}
