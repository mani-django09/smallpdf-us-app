import { useKoreanCopy } from '../lib/i18n'
import { useEffect, useState } from 'react'
import { Activity, ArrowDownToLine, RefreshCw } from 'lucide-react'
import { useAuth } from '../context/AuthContext'
import { getApiUrl } from '../lib/getApiUrl'

const panel = 'rounded-2xl border border-gray-200 bg-white p-5'
const number = n => n.toLocaleString()
const percent = (n, total) => total ? (100 * n / total).toFixed(1) + '%' : '—'
const clock = ms => new Date(ms).toLocaleTimeString()

function exportDaily(days) {
  const csv = ['Date (UTC),Requests,Successful,Failed', ...days.map(d =>
    [d.date, d.total, d.ok, d.total - d.ok].join(','))].join('\r\n')
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }))
  a.download = 'api-usage-' + days[0].date + '.csv'
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 1000)
}

function Ranking({ title, rows, label }) {
  const ui = useKoreanCopy()
  return <section className={panel}>
    <h3 className="font-bold mb-3">{ui(title)}</h3>
    <div className="max-h-52 overflow-auto">
      <div className="flex text-xs text-gray-500 mb-2"><span className="flex-1">{ui("Source")}</span>{ui("Requests / Failed")}</div>
      {rows.map(row => <div key={row.name} className="mb-3">
        <div className="flex gap-3 text-sm">
          <span className="truncate flex-1 font-mono" title={label(row.name)}>{label(row.name)}</span>
          <span>{number(row.total)} / {number(row.total - row.ok)}</span>
        </div>
        <div className="mt-1 h-1 bg-gray-100 rounded-full">
          <div className="h-full bg-emerald-500 rounded-full" style={{ width: percent(row.total, rows[0].total) }} />
        </div>
      </div>)}
    </div>
  </section>
}

function RequestSearch({ authFetch }) {
  const ui = useKoreanCopy()
  const [id, setId] = useState('')
  const [rows, setRows] = useState([])
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  async function search(event) {
    event.preventDefault()
    setBusy(true)
    setRows([])
    setMessage('')
    try {
      const response = await authFetch(getApiUrl() + '/api/keys/requests/' + encodeURIComponent(id.trim()), { cache: 'no-store' })
      const result = await response.json()
      if (!response.ok) throw new Error(result.error || 'Search failed.')
      setRows(result.rows)
    } catch (error) {
      setMessage(ui(error.message, 'Request failed'))
    } finally {
      setBusy(false)
    }
  }
  return <section className={panel}>
    <form onSubmit={search} className="flex flex-wrap items-end gap-3">
      <label className="font-semibold">{ui("Find a request by ID")}
        <input className="block mt-2 rounded border px-3 py-2 font-mono text-sm" value={id} required
          placeholder="X-Request-Id" disabled={busy} onChange={e => { setId(e.target.value); setRows([]); setMessage('') }} />
      </label>
      <button disabled={busy || !id.trim()} className="rounded bg-emerald-700 px-4 py-2 text-white disabled:opacity-50">
        {busy ? ui('Searching…') : ui('Search')}
      </button>
    </form>
    <div role="status" className="mt-2 text-sm">{ui(message)}
      {rows.map((r, i) => <p key={i}>{r.endpoint} · HTTP {r.status} {r.error_code} · {r.duration_ms} ms · {new Date(r.finished_at).toLocaleString()}</p>)}
    </div>
  </section>
}

function Chart({ daily }) {
  const ui = useKoreanCopy()
  const [selected, select] = useState(null)
  const day = daily.find(d => d.date === selected) || daily[daily.length - 1]
  const max = Math.max(1, ...daily.map(d => d.total))
  const summary = d => d.date + ' · ' + number(d.ok) + ' successful · ' + number(d.total - d.ok) + ' failed'
  return <section className={panel}>
    <div className="flex flex-wrap justify-between gap-2">
      <h3 className="font-bold">{ui("Daily requests")} <span className="text-xs font-normal text-gray-500">UTC</span></h3>
      <button onClick={() => exportDaily(daily)} className="flex items-center gap-1 text-sm font-medium text-emerald-700">
        <ArrowDownToLine size={15} /> {ui("Export daily CSV")}
      </button>
    </div>
    <div className="flex gap-4 text-xs mt-3">
      <span className="text-emerald-700">{ui("● Successful")}</span><span className="text-rose-600">{ui("● Failed")}</span>
    </div>
    <p className="text-xs mt-2 text-gray-600">{summary(day)}</p>
    <div className="overflow-x-auto">
      <div style={{ minWidth: daily.length * 8 }}>
        <div className="flex items-end h-40 border-b border-gray-200 mt-3">
          {daily.map(d => <button key={d.date} aria-label={summary(d)} title={summary(d)}
            onFocus={() => select(d.date)} onMouseEnter={() => select(d.date)} onClick={() => select(d.date)}
            className={'flex-1 flex flex-col justify-end items-center h-full ' + (day === d ? 'bg-gray-100' : 'hover:bg-gray-50')}>
            <span className="bg-rose-400 w-3/4 max-w-12 rounded-t" style={{ height: percent(d.total - d.ok, max) }} />
            <span className="bg-emerald-500 w-3/4 max-w-12" style={{ height: percent(d.ok, max) }} />
          </button>)}
        </div>
        <div className="flex justify-between text-xs text-gray-500 pt-2">
          {[0, Math.floor(daily.length / 2), daily.length - 1].map(i => <span key={i}>{daily[i].date.slice(5)}</span>)}
        </div>
      </div>
    </div>
  </section>
}

function Performance({ days, authFetch }) {
  const ui = useKoreanCopy()
  const [report, setReport] = useState(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(false)
  async function load() {
    setBusy(true)
    setError(false)
    try {
      const response = await authFetch(getApiUrl() + '/api/keys/analytics/advanced?days=' + days, { cache: 'no-store' })
      if (!response.ok) throw Error()
      setReport(await response.json())
    } catch { setError(true) }
    finally { setBusy(false) }
  }
  return <section className={panel}>
    <div className="flex flex-wrap items-center justify-between gap-3">
      <h3 className="font-bold">{ui("Performance & errors")}</h3>
      <button onClick={load} disabled={busy} className="text-sm font-semibold text-emerald-700">{busy ? ui('Loading…') : report ? ui('Refresh metrics') : ui('Load advanced analytics')}</button>
    </div>
    {error && <p role="alert">{ui("Could not refresh metrics.")}</p>}
    {report && <div className="mt-4 space-y-4 text-sm">
      <p>{ui("Last")} {days} {ui("days · Successful conversion times in ms, including queue time. P95 means 95% finished within that time.")}</p>
      <div className="overflow-x-auto"><table className="w-full whitespace-nowrap text-left">
        <thead><tr>{['Endpoint','Successes','P50','P95','P99'].map(h => <th key={h} className="pr-4">{h}</th>)}</tr></thead>
        <tbody>{report.latency.map(row => <tr key={row.endpoint} className="border-t">
          {[row.endpoint,row.total,row.p50,row.p95,row.p99].map((v,i) => <td key={i} className="py-2 pr-4">{v}</td>)}
        </tr>)}</tbody>
      </table></div>
      {report.hours.length > 0 && <div>
        <p>{ui("Peak completion hour ·")} {String(report.hours[0].hour).padStart(2,'0')}:00 UTC · {report.hours[0].total} {ui("requests")}</p>
        <div className="mt-2 flex h-16 items-end gap-1" aria-label={ui("Completions by UTC hour")}>
          {Array.from({length:24},(_,hour) => {
            const n = report.hours.find(h => h.hour === hour)?.total || 0
            return <div key={hour} title={hour + ':00 UTC · ' + n} className="min-h-px flex-1 rounded-t bg-emerald-600" style={{height: 100*n/report.hours[0].total+'%'}}/>
          })}
        </div>
        <div className="flex justify-between text-xs text-slate-500"><span>00:00</span><span>12:00</span><span>23:00</span></div>
      </div>}
      <div><h4 className="font-semibold">{ui("Most frequent errors")}</h4>
        {!report.errors.length && <p>{ui("No recorded errors.")}</p>}
        {report.errors.map(row => <p key={row.status+'-'+row.error_code} className="break-all">HTTP {row.status} · {row.error_code || ui('Unclassified')} · {row.total}</p>)}
      </div>
    </div>}
  </section>
}

export default function ApiAnalytics({ keys, onUsage, revision }) {
  const ui = useKoreanCopy()
  const { authFetch } = useAuth()
  const [days, setDays] = useState(7)
  const [data, setData] = useState(null)
  const [failed, setFailed] = useState(false)
  const [refresh, setRefresh] = useState(0)
  useEffect(() => {
    const controller = new AbortController()
    let busy = false
    async function load() {
      if (document.hidden || busy) return
      busy = true
      try {
        const res = await authFetch(getApiUrl() + '/api/keys/analytics?days=' + days,
          { signal: controller.signal, cache: 'no-store' })
        if (!res.ok) throw new Error()
        const report = await res.json()
        if (!controller.signal.aborted) {
          setData(report)
          onUsage(report.usage)
          setFailed(false)
        }
      } catch {
        if (!controller.signal.aborted) setFailed(true)
      } finally { busy = false }
    }
    load()
    const timer = setInterval(load, 15000)
    document.addEventListener('visibilitychange', load)
    return () => {
      controller.abort()
      clearInterval(timer)
      document.removeEventListener('visibilitychange', load)
    }
  }, [days, refresh, authFetch, onUsage, revision])
  const keyName = id => {
    const key = keys.find(k => k.id === id)
    return key ? key.name + ' #' + id + (key.revoked ? ' (revoked)' : '') : 'Key #' + id
  }
  return <div className="space-y-4 mb-8 text-gray-900 tabular-nums">
    <div className="flex flex-wrap justify-between items-center gap-3">
      <div>
        <h2 className="font-bold text-lg flex items-center gap-2"><Activity size={18} /> {ui("Request analytics")}</h2>
        <p className="text-xs text-gray-500 mt-1" role="status">
          {failed ? ui('Refresh failed · retrying automatically') : data ? ui('Updates every 15s') : ui('Loading analytics…')}
          {data && ' · Last updated ' + clock(data.now)}
        </p>
      </div>
      <div className="flex gap-1 text-sm rounded-xl bg-gray-100 p-1">
        {[7, 30, 90].map(n => <button key={n} aria-pressed={days === n}
          className={'rounded-lg px-3 py-1.5 ' + (days === n ? 'bg-white shadow-sm font-semibold' : '')}
          onClick={() => { if (n !== days) { setDays(n); setData(null) } }}>{n}d</button>)}
        <button className="px-2" aria-label={ui("Refresh analytics")} onClick={() => setRefresh(r => r + 1)}><RefreshCw size={15} /></button>
      </div>
    </div>
    <RequestSearch authFetch={authFetch} />
    {data && <>
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        {[
          ['Requests', number(data.total)], ['Success rate', percent(data.ok, data.total)],
          ['Failed', number(data.total - data.ok)], ['Avg. response', data.total ? number(data.averageMs) + ' ms' : '—']
        ].map(([label, value]) => <div key={label} className={panel}>
          <div className="text-xs text-gray-500">{ui(label)}</div>
          <div className="text-xl sm:text-2xl font-bold mt-1">{value}</div>
        </div>)}
      </div>
      {data.total === 0 ? <div className={panel}>{ui("No requests in this period. Send a request with an API key to see it here.")}</div> : <>
        <Chart daily={data.daily} />
        <Performance key={days} days={days} authFetch={authFetch} />
        <div className="grid md:grid-cols-2 gap-4">
          <Ranking title={ui("By endpoint")} rows={data.endpoints} label={name => name} />
          <Ranking title={ui("By API key")} rows={data.keys} label={keyName} />
        </div>
        <section className={panel}>
          <h3 className="font-bold mb-3">{ui("Recent requests")} <span className="text-xs text-gray-500 font-normal">{ui("Latest 50")}</span></h3>
          <div className="overflow-auto max-h-80">
            <table className="w-full text-sm text-left whitespace-nowrap">
              <thead className="sticky top-0 bg-white text-xs text-gray-500"><tr>
                {['Local time', 'Endpoint', 'Key', 'Status', 'Duration', 'Request ID'].map(h => <th key={h} className="py-2 pr-4">{h}</th>)}
              </tr></thead>
              <tbody>{data.recent.map(r => <tr key={r.id} className="border-t border-gray-100">
                <td className="pr-4 py-3">{new Date(r.finished_at).toLocaleString()}</td>
                <td className="font-mono pr-4">{r.endpoint}</td>
                <td className="pr-4 max-w-44 truncate">{keyName(r.key_id)}</td>
                <td className={r.status >= 200 && r.status < 300 ? 'text-emerald-700' : 'text-rose-700'}>{r.status === 499 ? ui('499 · Disconnected') : r.status}</td>
                <td>{number(r.duration_ms)} ms</td>
                <td className="pl-4 font-mono">{r.request_id || "—"}</td>
              </tr>)}</tbody>
            </table>
          </div>
        </section>
      </>}
      <p className="text-xs text-gray-500">{ui("Includes failed requests with valid API keys. Monthly usage counts metered conversions only. Request history starts when tracking is enabled and covers up to 90 days.")}</p>
    </>}
  </div>
}
