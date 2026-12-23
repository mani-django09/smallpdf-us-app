import { useKoreanCopy } from '../lib/i18n'
import { useEffect, useState } from 'react'
import { useAuth } from '../context/AuthContext'
import { getApiUrl } from '../lib/getApiUrl'

const base = () => getApiUrl() + '/api/keys'

function BatchRow({ batch, download, onRetry }) {
  const ui = useKoreanCopy()
  const { authFetch } = useAuth()
  const [open, setOpen] = useState(false)
  const [detail, setDetail] = useState(null)
  const [error, setError] = useState(false)
  useEffect(() => {
    if (!open) return
    const controller = new AbortController()
    authFetch(base() + '/batches/' + batch.batch_id, { signal: controller.signal, cache: 'no-store' })
      .then(res => { if (!res.ok) throw Error(); return res.json() })
      .then(info => { if (!controller.signal.aborted) { setDetail(info); setError(false) } })
      .catch(() => { if (!controller.signal.aborted) setError(true) })
    return () => controller.abort()
  }, [open, batch, authFetch])
  return <article className="border rounded-xl p-4 space-y-2 text-sm">
    <div className="flex flex-wrap items-center gap-2">
      <strong>{batch.sandbox && ui('Sandbox · ')}{batch.endpoint}</strong>
      <span className="capitalize">{ui(batch.status)}</span>
      <span className="ml-auto">{batch.progress}%</span>
    </div>
    <div className="h-1.5 flex overflow-hidden bg-gray-100 rounded-full">
      <div className="bg-emerald-600" style={{ width: (100 * batch.completed / batch.total) + '%' }} />
      <div className="bg-rose-500" style={{ width: (100 * batch.failed / batch.total) + '%' }} />
    </div>
    <p>{batch.total} {ui("items ·")} {batch.completed} {ui("completed ·")} {batch.failed} {ui("failed")}</p>
    <p className="break-all text-xs text-gray-500">{batch.batch_id} {ui("· Expires")} {new Date(batch.expires_at).toLocaleTimeString()}
      {batch.webhook && ' · Webhook ' + batch.webhook}</p>
    <div className="flex flex-wrap gap-4 text-emerald-700 font-medium">
      <button aria-expanded={open} onClick={() => setOpen(v => !v)}>{open ? ui('Hide items') : ui('View items')}</button>
      {batch.zip_url && <button onClick={() => download(batch, 'zip')}>{ui("Download ZIP")}</button>}
      <button onClick={() => download(batch, 'csv')}>{ui("CSV report")}</button>
    </div>
    {open && (error ? <p role="alert">{ui("Could not load batch details.")}</p> : !detail ? <p>{ui("Loading…")}</p> : <>
      <ol className="max-h-60 overflow-auto divide-y">
        {detail.items.map(item => <li key={item.job_id} className="py-2 flex flex-wrap gap-2">
          <span>#{item.index} · {item.inputs} {ui("input(s)")}</span>
          <span>{ui(item.status)} {item.code}</span>
          {item.download_url && <button className="ml-auto text-emerald-700" onClick={() => download(item)}>{ui("Download #")}{item.index}</button>}
        </li>)}
      </ol>
      {!!detail.finished_at && detail.failed > 0 && <button className="text-emerald-700 font-semibold" onClick={() => onRetry(detail)}>{ui("Retry failed items")}</button>}
    </>)}
  </article>
}

export default function ApiJobs({ revision, onRetry, onReceivers }) {
  const ui = useKoreanCopy()
  const { authFetch } = useAuth()
  const [data, setData] = useState(null)
  const [url, setUrl] = useState('')
  const [test, setTest] = useState(null)
  const [scenario, setScenario] = useState('ping')
  const [secret, setSecret] = useState('')
  const [error, setError] = useState('')
  const [stale, setStale] = useState(false)
  const [busy, setBusy] = useState(false)
  const [refresh, setRefresh] = useState(0)

  useEffect(() => {
    const controller = new AbortController()
    let timer, loading = false
    async function load() {
      if (loading || document.hidden) return
      loading = true
      clearTimeout(timer)
      let delay = 15000
      try {
        const res = await authFetch(base() + '/jobs', { signal: controller.signal, cache: 'no-store' })
        if (!res.ok) throw Error()
        const report = await res.json()
        if (controller.signal.aborted) return
        setData(report)
        onReceivers?.(report.receivers || [])
        setStale(false)
        if ([...report.jobs, ...(report.batches || [])].some(j => !j.finished_at || j.webhook === 'pending')) delay = 2500
      } catch {
        if (!controller.signal.aborted) setStale(true)
      } finally {
        loading = false
        if (!controller.signal.aborted) timer = setTimeout(load, delay)
      }
    }
    load()
    document.addEventListener('visibilitychange', load)
    return () => {
      controller.abort()
      clearTimeout(timer)
      document.removeEventListener('visibilitychange', load)
    }
  }, [authFetch, revision, refresh, onReceivers])

  async function sendTest(target) {
    const url = target?.url || data.webhook
    setBusy(true)
    setError('')
    setTest(null)
    try {
      const res = await authFetch(base() + '/webhook/test', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ url, webhook_id: target?.id, scenario: target || scenario === 'ping' ? undefined : scenario }),
      })
      const result = await res.json()
      if (!res.ok) return setError(result.error || 'Could not send test.')
      setTest({ ...result, url, receiver: target?.id })
    } catch { setError(ui('Delivery status unknown. Check your receiver logs.')) }
    finally { setBusy(false) }
  }

  async function named(form, id) {
    if (id && !confirm(ui('Remove this receiver? Pending deliveries to it will be cancelled.'))) return
    setBusy(true)
    setError('')
    try {
      const response = await authFetch(base() + '/webhooks' + (id ? '/' + id : ''), id ? { method: 'DELETE' } : {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(Object.fromEntries(new FormData(form))),
      })
      if (!response.ok) return setError((await response.json()).error || 'Receiver unavailable.')
      if (!id) {
        const result = await response.json()
        setSecret(result.secret)
        form.reset()
      }
      setRefresh(n => n + 1)
    } catch { setError(ui('Could not confirm the change. Refresh jobs.')) }
    finally { setBusy(false) }
  }

  async function update(remove) {
    if (data?.webhook && !confirm(remove ? 'Disable webhook deliveries?' : 'Replace this webhook and signing secret? Pending deliveries will be cancelled.')) return
    setBusy(true)
    setError('')
    try {
      const res = await authFetch(base() + '/webhook', remove ? { method: 'DELETE' } : {
        method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ url }),
      })
      const result = remove ? {} : await res.json()
      if (!res.ok) return setError(result.error || 'Could not update webhook.')
      setTest(null)
      setSecret(result.secret || '')
      setUrl('')
      setData(prev => ({ ...prev, webhook: result.url || null }))
      setRefresh(n => n + 1)
    } catch { setError(ui('Could not update webhook.')) }
    finally { setBusy(false) }
  }

  async function download(job, format) {
    setError('')
    try {
      const url = format ? '/batches/' + job.batch_id + (format === 'csv' ? '/report.csv' : '/result') : '/jobs/' + job.job_id + '/result'
      const res = await authFetch(base() + url)
      if (!res.ok) throw Error()
      const a = document.createElement('a')
      a.href = URL.createObjectURL(await res.blob())
      a.download = format ? 'batch-' + job.batch_id + '.' + format : job.filename
      a.click()
      setTimeout(() => URL.revokeObjectURL(a.href), 30000)
    } catch { setError(ui('Could not download. The result may have expired.')) }
  }

  return <section id="jobs" className="mb-8 scroll-mt-24 text-gray-900 bg-white border rounded-2xl p-5 space-y-4">
    <div className="flex justify-between items-center">
      <h2 className="font-bold text-lg">{ui("Async jobs")}</h2>
      <button className="text-emerald-700 text-sm" onClick={() => setRefresh(n => n + 1)}>{ui("Refresh jobs")}</button>
    </div>
    <p className="text-sm text-gray-500">{ui("Latest 30 jobs · Results expire 55 minutes after processing.")}</p>
    {stale && <p role="status">{ui("Could not refresh jobs. Retrying automatically.")}</p>}
    {error && <p role="alert" className="text-rose-700">{ui(error, 'Request failed')}</p>}
    {data?.batches?.length > 0 && <div className="space-y-3">
      <h3 className="font-semibold">{ui("Batches")}</h3>
      <div className="space-y-3 max-h-[36rem] overflow-auto">
        {data.batches.map(batch => <BatchRow key={batch.batch_id} batch={batch} download={download} onRetry={onRetry} />)}
      </div>
    </div>}
    {data?.jobs.length === 0 && !data.batches?.length && <p className="text-sm">{ui("Choose “Run in background” or “Batch conversion” in the playground to start.")}</p>}
    {data?.jobs.length > 0 && <div className="overflow-auto max-h-80">
      <table className="w-full text-left text-sm whitespace-nowrap">
        <thead><tr>{['Endpoint / Job ID', 'Status', 'Webhook', 'Expires', 'Result'].map(h => <th className="pr-4 py-2" key={h}>{h}</th>)}</tr></thead>
        <tbody>{data.jobs.map(j => <tr key={j.job_id} className="border-t">
          <td className="pr-4 py-2">{j.sandbox && ui('Sandbox · ')}{j.endpoint}<div className="font-mono text-xs text-gray-500">{j.job_id}</div></td>
          <td className="pr-4">{ui(j.status)}{j.queue_position ? ' #' + j.queue_position : ''}{j.code && ' · ' + j.code}</td>
          <td className="pr-4">{j.webhook || '—'}{j.attempts > 0 && ' (' + j.attempts + ')'}</td>
          <td className="pr-4">{j.expires_at ? new Date(j.expires_at).toLocaleTimeString() : '—'}</td>
          <td>{j.deleted_at ? ui('Result deleted') : j.download_url && <button className="text-emerald-700" onClick={() => download(j)}>{ui("Download")}</button>}</td>
        </tr>)}</tbody>
      </table>
    </div>}
    <details className="border-t pt-3 text-sm">
      <summary className="cursor-pointer font-semibold">{ui("Webhook settings ·")} {data?.webhook ? ui('Configured') : ui('Off')}</summary>
      <p className="mt-3 text-gray-600">{ui("Use a public HTTPS URL that accepts signed POST events. Only jobs submitted with webhook=true send events.")}</p>
      {data?.webhook && <div className="mt-2 break-all">{data.webhook} <button disabled={busy} className="ml-2 text-rose-700" onClick={() => update(true)}>{ui("Disable")}</button></div>}
      <form onSubmit={e => { e.preventDefault(); update(false) }} className="flex flex-wrap gap-2 mt-3">
        <input aria-label={ui("Webhook URL")} type="url" required maxLength={1024} value={url} onChange={e => setUrl(e.target.value)}
          className="border rounded-lg p-2 min-w-0 flex-auto" placeholder="https://example.com/hooks/smallpdf" />
        <button disabled={!data || busy || !!secret} className="rounded-lg bg-emerald-700 text-white px-3 py-2">{data?.webhook ? ui('Replace webhook') : ui('Save webhook')}</button>
      </form>
      {data?.webhook && <div className="mt-4 rounded-xl border p-4">
        <p>{ui("Send a signed test to the saved URL. Simulated events have no downloadable result. No job, retry or charge. Wait 30 seconds between tests.")}</p>
        <select aria-label={ui("Webhook test scenario")} value={scenario} disabled={busy}
          className="mr-3 mt-3 max-w-full rounded-lg border bg-white p-2"
          onChange={e => { setScenario(e.target.value); setTest(null) }}>
          <option value="ping">{ui("Ping · webhook.test")}</option>
          <option value="completed">{ui("Sandbox · conversion completed")}</option>
          <option value="failed">{ui("Sandbox · conversion failed")}</option>
        </select>
        <button type="button" disabled={busy || stale} onClick={()=>sendTest()} className="mt-3 rounded-lg bg-slate-900 px-3 py-2 text-white disabled:opacity-50">{ui("Send test event")}</button>
        {test && !test.receiver && test.url === data.webhook && <div role="status" className="mt-3">
          <strong className={test.delivered ? 'text-emerald-700' : 'text-rose-700'}>{test.delivered ? ui('Delivered') : ui('Delivery failed')} · {test.status ? 'HTTP ' + test.status : ui('No response')} · {test.duration_ms} ms</strong>
          <pre className="mt-2 overflow-auto rounded-lg bg-slate-900 p-3 text-xs text-white">{JSON.stringify(test.event, null, 2)}</pre>
        </div>}
      </div>}
      <div className="mt-5 space-y-3 border-t pt-4">
        <h3 className="font-semibold">{ui("Additional receivers ·")} {data?.receivers?.length || 0}/5</h3>
        <p className="text-xs text-slate-600">{ui("Choose one destination per job. Send webhook=true with webhook_id to use a named receiver. Omitting the ID keeps the default destination.")}</p>
        {data?.receivers?.map(h => <div key={h.id} className="rounded-lg border p-3">
          <strong className="break-all">{h.name}</strong>
          <p className="break-all text-xs">{h.url}</p>
          <code className="block select-all break-all py-2 text-xs">{h.id}</code>
          <button disabled={busy || stale} onClick={()=>sendTest(h)} className="mr-4 text-emerald-700">{ui("Send ping")}</button>
          <button disabled={busy || stale} onClick={()=>named(null,h.id)} className="text-rose-700">{ui("Remove receiver")}</button>
          {test?.receiver === h.id && <p role="status">{test.delivered ? ui('Delivered') : ui('Delivery failed')} · {test.status || ui('No response')}</p>}
        </div>)}
        <form className="flex flex-wrap gap-2" onSubmit={e=>{e.preventDefault(); named(e.currentTarget)}}>
          <input name="name" aria-label={ui("Receiver name")} placeholder={ui("Receiver name")} required maxLength={60} className="min-w-0 rounded-lg border p-2"/>
          <input name="url" aria-label={ui("Receiver address")} placeholder="https://example.com/events" type="url" required maxLength={1024} className="min-w-0 flex-1 rounded-lg border p-2"/>
          <button disabled={busy || stale || !!secret || data?.receivers?.length >= 5} className="rounded-lg bg-slate-900 px-3 py-2 text-white disabled:opacity-50">{ui("Add receiver")}</button>
        </form>
        {secret && <p className="text-xs">{ui("Save and hide the current signing secret before adding another receiver.")}</p>}
      </div>
      {secret && <div className="bg-emerald-50 mt-3 p-3 rounded-xl">
        {ui("Save this signing secret now. It is shown only once.")}
        <code className="block my-2 break-all select-all">{secret}</code>
        <button className="text-emerald-800 underline" onClick={() => setSecret('')}>{ui("Hide secret")}</button>
      </div>}
    </details>
  </section>
}
