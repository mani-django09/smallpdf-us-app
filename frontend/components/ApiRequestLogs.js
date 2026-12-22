import { useKoreanCopy } from '../lib/i18n'
import { useEffect, useState } from 'react'
import { FileText } from 'lucide-react'
import { useAuth } from '../context/AuthContext'
import { getApiUrl } from '../lib/getApiUrl'
import { operations } from '../lib/playground'

const field = 'mt-1 block w-full min-w-0 rounded-lg border bg-white px-2 py-2 text-sm font-normal'
const button = 'rounded-lg border px-3 py-2 font-medium hover:bg-slate-50 disabled:opacity-50'
const time = ms => new Date(ms).toISOString().replace('T', ' ').slice(0, 19)

function exportPage(rows) {
  const columns = ['finished_at','environment','key_id','endpoint','status','duration_ms','error_code','request_id']
  const quote = value => '"' + String(value ?? '').replace(/^[=+@-]/, "'$&").replaceAll('"', '""') + '"'
  const lines = rows.map(row => columns.map(k => quote(k === 'finished_at' ? time(row[k]) : row[k])).join(','))
  const link = document.createElement('a')
  link.href = URL.createObjectURL(new Blob([[columns.join(','), ...lines].join('\r\n')], { type: 'text/csv' }))
  link.download = 'api-requests-utc.csv'
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 30000)
}

export default function ApiRequestLogs({ keys, revision }) {
  const ui = useKoreanCopy()
  const { authFetch } = useAuth()
  const [query, setQuery] = useState({ filters: '', pages: [] })
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const { pages } = query
  useEffect(() => {
    const controller = new AbortController()
    const params = new URLSearchParams(query.filters)
    if (pages.length) params.set('before', pages[pages.length - 1])
    setError('')
    setData(null)
    async function load() {
      try {
        const res = await authFetch(getApiUrl() + '/api/keys/requests?' + params, { signal: controller.signal, cache: 'no-store' })
        const result = await res.json()
        if (!res.ok) throw Error(result.error || 'Could not load logs.')
        if (!controller.signal.aborted) setData(result)
      } catch (err) {
        if (!controller.signal.aborted) setError(err.message || 'Could not load logs.')
      }
    }
    load()
    return () => controller.abort()
  }, [query, pages, revision, authFetch])

  return <section id="logs" className="mb-6 min-w-0 rounded-xl border bg-white p-4 text-sm sm:p-6">
    <h2 className="flex items-center gap-2 text-lg font-bold"><FileText size={18}/>{ui("Request logs")}</h2>
    <p className="mt-1 text-xs text-slate-600">{ui("Last 90 days · UTC · Up to 50 records per page. Batch items share a request ID.")}</p>
    {data?.sandbox && <p className="mt-3 text-xs font-semibold text-indigo-700">{ui("Sandbox ·")} {data.sandbox.remaining} of {data.sandbox.limit} {ui("attempts remaining today · Resets at midnight UTC")}</p>}
    <form onSubmit={e => {
      e.preventDefault()
      const params = new URLSearchParams()
      for (const [name, value] of new FormData(e.currentTarget)) if (value.trim()) params.set(name, value.trim())
      setQuery({ filters: params.toString(), pages: [] })
    }} onReset={() => setQuery({ filters: '', pages: [] })} className="my-5">
      <div className="grid grid-cols-2 gap-3 text-xs font-medium lg:grid-cols-4 [&_label]:min-w-0">
        <label>{ui("Log environment")}<select name="environment" className={field}>
          <option value="">{ui("All traffic")}</option><option value="live">{ui("Live")}</option><option value="sandbox">{ui("Sandbox")}</option>
        </select></label>
        <label>{ui("API key")}<select name="key" className={field}><option value="">{ui("All keys")}</option>
          {keys.map(k => <option key={k.id} value={k.id}>{k.name} · #{k.id}</option>)}</select></label>
        <label>{ui("Endpoint")}<select name="endpoint" className={field}><option value="">{ui("All endpoints")}</option>
          {operations.map(op => <option key={op.id} value={'/' + op.id}>{ui(op.title)}</option>)}
          <option value="/workflows">{ui("Workflow")}</option>
          <option value="/batches/:operation">{ui("Batch submissions")}</option></select></label>
        <label>{ui("HTTP status")}<select name="status" className={field}>
          <option value="">{ui("All responses")}</option><option value="ok">{ui("Success")}</option><option value="error">{ui("Errors")}</option>
          {[200,400,401,402,403,404,409,413,422,429,499,500,503].map(n => <option key={n} value={n}>HTTP {n}</option>)}
        </select></label>
        <label>{ui("From")}<input type="date" name="from" className={field}/></label>
        <label>{ui("Through")}<input type="date" name="to" className={field}/></label>
        <label>{ui("Minimum ms")}<input type="number" min="0" name="minMs" className={field}/></label>
        <label>{ui("Request ID")}<input name="request" placeholder={ui("Full UUID")} className={field}/></label>
      </div>
      <div className="mt-4 flex flex-wrap gap-2">
        <button className="rounded-lg bg-emerald-700 px-4 py-2 font-semibold text-white">{ui("Apply filters")}</button>
        <button type="reset" className={button}>{ui("Clear filters")}</button>
        <button type="button" className={button} disabled={!data?.rows.length} onClick={() => exportPage(data.rows)}>{ui("Export page CSV")}</button>
      </div>
    </form>
    {error ? <p role="alert" className="text-rose-700">{ui(error, 'Request failed')}</p> : !data ? <p>{ui("Loading logs…")}</p> :
      !data.rows.length ? <p>{ui("No matching requests.")}</p> : data.rows.map(row =>
        <details key={row.id} className="border-t py-3">
          <summary className="cursor-pointer text-xs">
            <strong className={row.status >= 300 ? 'text-rose-700' : 'text-emerald-700'}>HTTP {row.status}</strong>
            <code className="mx-2 break-all">{row.endpoint}</code>
            <span className="text-slate-600">{row.duration_ms} ms · {row.environment} · #{row.key_id} · {time(row.finished_at)}</span>
          </summary>
          <p className="mt-2 break-all rounded bg-slate-50 p-3 font-mono text-xs">{row.error_code && <strong>{row.error_code} · </strong>}{ui("Request ID")} {row.request_id || 'unavailable'}</p>
        </details>)}
    <div className="mt-3 flex items-center gap-3">
      <button className={button} disabled={!pages.length} onClick={() => setQuery({ ...query, pages: pages.slice(0,-1) })}>{ui("Previous")}</button>
      {ui("Page")} {pages.length + 1}
      <button className={button} disabled={!data?.next} onClick={() => setQuery({ ...query, pages: [...pages,data.next] })}>{ui("Next")}</button>
    </div>
  </section>
}
