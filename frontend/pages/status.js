import { useKoreanCopy } from '../lib/i18n'
import { useCallback, useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/router'
import Head from 'next/head'
import { Activity, RefreshCw } from 'lucide-react'
import Layout from '../components/Layout'
import { getApiUrl } from '../lib/getApiUrl'
import { getPageMessages } from '../lib/i18nLoader'

const components = {
  api: ['API gateway', 'Local HTTP check of the v1 OpenAPI document'],
  database: ['Database', 'Monitoring reads and writes'],
  queue: ['Conversion queue', 'Capacity and worker availability'],
  conversions: ['Conversions', 'Server errors over the past 5 minutes · minimum 5 results'],
  jobs: ['Async & batch processing', 'Unfinished jobs older than 15 minutes'],
  webhooks: ['Webhook dispatch', 'Scheduled attempts overdue by more than 2 minutes'],
}
const labels = { operational: 'Operational', degraded: 'Degraded', outage: 'Outage', idle: 'Insufficient data', unknown: 'Unknown' }
const colors = { operational: 'bg-emerald-500', degraded: 'bg-amber-400', outage: 'bg-rose-500', idle: 'bg-slate-300', unknown: 'bg-slate-300' }
const headlines = { operational: 'No issues detected', degraded: 'Some services are degraded', outage: 'Service disruption', unknown: 'Current status unavailable' }
const timestamp = ms => new Date(ms).toISOString().slice(0, 19).replace('T', ' ') + ' UTC'
const dayState = d => !d.checks ? 'unknown' : d.outages ? 'outage' : d.degraded ? 'degraded' : 'operational'
const describeDay = (d, ui) => d.date + ' · ' + (d.checks ? d.checks + ui(' checks') + ' · ' + d.outages + ui(' outage') + ' · ' + d.degraded + ui(' degraded') : ui('No checks'))

function History({ data }) {
  const ui = useKoreanCopy()
  const [date, setDate] = useState('')
  const selected = data.daily.find(d => d.date === date) || data.daily.at(-1)
  return <section className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-7">
    <div className="flex flex-wrap justify-between items-center gap-3">
      <h2 className="font-bold text-lg">{ui("Observed uptime · 30 days")}</h2>
      <strong className="text-2xl tabular-nums">{data.uptime == null ? '—' : data.uptime.toFixed(3) + '%'}</strong>
    </div>
    <div className="flex gap-1 mt-5 mb-2">
      {data.daily.map(d => <button key={d.date} title={describeDay(d, ui)} aria-label={describeDay(d, ui)} aria-pressed={selected.date === d.date}
        className={'flex-1 h-12 rounded-sm hover:opacity-70 focus-visible:outline-offset-2 ' + colors[dayState(d)] +
          (selected.date === d.date ? ' ring-1 ring-slate-700 ring-offset-1' : '')}
        onClick={() => setDate(d.date)} />)}
    </div>
    <div className="flex justify-between text-xs text-slate-500"><span>{data.daily[0].date}</span><span>{ui("Today · UTC")}</span></div>
    <p className="mt-3 text-sm font-medium" aria-live="polite">{describeDay(selected, ui)}</p>
    <div className="flex flex-wrap gap-4 mt-4 text-xs text-slate-600">
      {['operational','degraded','outage','unknown'].map(s => <span className="flex items-center gap-2" key={s}>
        <span className={'h-2 w-2 rounded-full ' + colors[s]} />{s === 'unknown' ? ui('No checks') : ui(labels[s])}</span>)}
    </div>
    <p className="mt-3 text-xs text-slate-500 leading-5">{ui("Based on")} {data.checks.toLocaleString()} {ui("recorded checks. Each bar shows the worst state that day. Degraded checks count as available. Missing checks, including when the monitor is offline, are excluded.")}</p>
  </section>
}

function Latency({ rows, at }) {
  const ui = useKoreanCopy()
  const points = new Map(rows.map(row => [Math.floor(row.at / 60000), row.latency]))
  const max = Math.max(1, ...rows.map(row => row.latency || 0))
  return <div className="mt-4">
    <div className="flex h-12 gap-px items-end" role="img" aria-label={'Last 60 minutes. Peak response time ' + (rows.some(row => row.latency != null) ? max + ' milliseconds' : 'unavailable')}>
      {Array.from({ length: 60 }, (_, i) => {
        const minute = Math.floor(at / 60000) + i - 59
        const ms = points.get(minute)
        return <span key={minute} className={'flex-1 rounded-t-sm ' + (ms == null ? 'bg-slate-500' : 'bg-emerald-400')}
          title={timestamp(minute * 60000) + ' · ' + (ms == null ? 'No result' : ms + ' ms')}
          style={{ height: ms == null ? '2px' : Math.max(10, ms * 100 / max) + '%' }} />
      })}
    </div>
    <p className="text-xs mt-2 text-slate-300">{ui("Local HTTP probe · Last 60 minutes")}</p>
  </div>
}

export default function StatusPage() {
  const { locale } = useRouter()
  const ui = useKoreanCopy()
  const [data, setData] = useState(null)
  const [error, setError] = useState(false)
  const [loading, setLoading] = useState(true)
  const active = useRef(null)
  const refresh = useCallback(async () => {
    if (active.current) return
    const controller = new AbortController()
    active.current = controller
    const timeout = setTimeout(() => controller.abort(), 10000)
    setLoading(true)
    try {
      const response = await fetch(getApiUrl() + '/api/status', { cache: 'no-store', signal: controller.signal })
      if (!response.ok) throw new Error()
      const value = await response.json()
      if (!Array.isArray(value.daily) || value.daily.length !== 30 || !headlines[value.status]) throw new Error()
      if (active.current === controller) { setData(value); setError(false) }
    } catch {
      if (active.current === controller) setError(true)
    } finally {
      clearTimeout(timeout)
      if (active.current === controller) { active.current = null; setLoading(false) }
    }
  }, [])
  useEffect(() => {
    const update = () => { if (!document.hidden) refresh() }
    update()
    const timer = setInterval(update, 30000)
    document.addEventListener('visibilitychange', update)
    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', update)
      active.current?.abort()
      active.current = null
    }
  }, [refresh])

  const state = error || !data ? 'unknown' : data.status
  const current = state !== 'unknown'
  return <Layout title={ui("API Status")}>
    <Head><link rel="canonical" href={locale === 'en' ? 'https://smallpdf.us/status/' : `https://smallpdf.us/${locale}/status/`} /><title>{ui("API Status & Uptime | SmallPDF.us")}</title></Head>
    <div className="max-w-4xl mx-auto px-4 py-10 text-slate-900 space-y-5">
      <div className="flex items-center justify-between gap-3">
        <div><Link href="/developers" className="text-sm font-semibold text-emerald-700">{ui("Developer API")}</Link>
          <h1 className="text-3xl font-extrabold tracking-tight mt-1">{ui("Service status")}</h1></div>
        <button disabled={loading} onClick={refresh} className="rounded-lg border bg-white p-2.5 flex gap-2 items-center text-sm font-medium">
          <RefreshCw size={16} className={loading ? 'animate-spin' : ''} />{ui("Refresh")}</button>
      </div>
      <section className="rounded-2xl bg-slate-900 text-white p-6 sm:p-8 grid sm:grid-cols-5 gap-6 items-center">
        <div className="sm:col-span-3">
          <div className="flex items-center gap-2 text-xs uppercase tracking-widest text-slate-300">
            <span className={'h-3 w-3 rounded-full ' + colors[state]} /> {ui("Minute checks")}</div>
          <h2 role="status" className="my-3 text-2xl font-bold">{!data && loading ? ui('Checking services…') : ui(headlines[state])}</h2>
          <p className="text-xs text-slate-300">{data?.checkedAt ? ui('Last check ') + timestamp(data.checkedAt) : ui('Waiting for a sample')}</p>
          <p className="text-xs text-slate-300 mt-1">{ui("Refreshes every 30 seconds")}</p>
          {error && <p className="text-sm text-amber-200 mt-3">{ui("Could not reach the status feed. Any history shown is from the last update.")}</p>}
        </div>
        <div className="sm:col-span-2">
          <div className="flex items-center gap-2 text-sm"><Activity size={17} />{ui("API response")}
            <strong className="ml-auto">{current && data.latencyMs != null ? data.latencyMs + ' ms' : '—'}</strong></div>
          {data?.checkedAt && <Latency rows={data.hourly} at={data.checkedAt} />}
        </div>
      </section>
      {data && <History data={data} />}
      <section className="rounded-2xl border bg-white px-5 sm:px-7 divide-y">
        <h2 className="font-bold text-lg py-5">{ui("Services")}</h2>
        {Object.entries(components).map(([key, [name, detail]]) => {
          const status = current && data.services[key] || 'unknown'
          return <div key={key} className="py-4 flex flex-wrap items-center gap-2 justify-between">
            <div><h3 className="font-semibold">{ui(name)}</h3><p className="text-xs text-slate-500 mt-1">{ui(detail)}</p></div>
            <span className="inline-flex gap-2 items-center text-sm"><span className={'h-2.5 w-2.5 rounded-full ' + colors[status]} />{ui(labels[status])}</span>
          </div>
        })}
      </section>
      {data && <section className="rounded-2xl bg-white border p-5 sm:p-7">
        <h2 className="font-bold text-lg mb-3">{ui("Recent incidents")}</h2>
        {data.incidents.length === 0 && <p className="text-sm text-slate-600">{ui("No incidents recorded in this window.")}</p>}
        {data.incidents.map(event => <article key={event.started} className="border-t py-4">
          <div className="text-sm font-semibold">{ui(labels[event.status])} · {event.affected.map(key => ui(components[key][0])).join(', ')}</div>
          <p className="text-xs mt-2 text-slate-600">{ui("First observed")} {timestamp(event.started)}</p>
          <p className="text-xs mt-1 text-slate-600">{event.resolved ? ui('Recovered ') + timestamp(event.resolved)
            : event.interrupted || !current ? ui('Monitoring gap · Last observed ') + timestamp(event.last) : ui('Ongoing')}</p>
        </article>)}
      </section>}
      <div className="flex flex-wrap gap-5 text-sm text-emerald-700 font-semibold">
        <Link href="/developers">{ui("API documentation →")}</Link><Link href="/account/api">{ui("Developer dashboard →")}</Link>
      </div>
    </div>
  </Layout>
}

export async function getStaticProps({ locale }) {
  return { props: { messages: getPageMessages(locale, [], false, 'status') }, revalidate: 86400 }
}
