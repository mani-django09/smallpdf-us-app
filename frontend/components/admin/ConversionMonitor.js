import { useState } from "react"
import { Cpu, Database, Layers, RotateCcw } from "lucide-react"
import { Badge, Card, ErrorNote, Skeleton, fmtNum, fmtBytes, useAdminData } from "./adminUi"
import { formatIST } from "../../lib/adminTime"

const tones = {
  online: "green", ready: "green", idle: "green", busy: "blue",
  offline: "red", paused: "amber", degraded: "amber", unavailable: "red",
}

function Service({ icon: Icon, label, state, detail }) {
  return (
    <div className="min-w-0 rounded-xl border border-slate-200 px-3 py-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="flex items-center gap-1.5 text-xs font-semibold text-slate-700">
          <Icon aria-hidden="true" className="h-4 w-4 text-slate-400" />{label}
        </span>
        <Badge tone={tones[state]}>{state[0].toUpperCase() + state.slice(1)}</Badge>
      </div>
      {detail && <p className="mt-1 text-xs text-slate-500">{detail}</p>}
    </div>
  )
}

function FailureHistory({ api, token, onUnauthorized }) {
  const path = "/conversion-failures"
  const { data, error, reload } = useAdminData(api, path, token, { interval: 10000, onUnauthorized })
  const [busy, setBusy] = useState("")
  const [notice, setNotice] = useState("")
  const [page, setPage] = useState(0)
  async function retry(row) {
    if (busy || !window.confirm(`Retry ${row.files.length} file(s) with ${row.tool}? This runs a diagnostic conversion. No result will be sent to the user.`)) return
    setBusy(row.id)
    setNotice("")
    try {
      const res = await fetch(`${api}/api/admin/dash${path}/${row.id}/retry`, {
        method: "POST", headers: { Authorization: `Bearer ${token}` },
      })
      if (res.status === 401) return onUnauthorized?.()
      const result = await res.json()
      setNotice(result.message || result.error || `HTTP ${res.status}`)
    } catch { setNotice("Connection lost. Check retry status before trying again.") }
    finally { setBusy(""); reload() }
  }
  if (error) return <ErrorNote error={error} onRetry={reload} />
  if (!data) return <Skeleton className="h-20" />
  const start = Math.min(page, Math.max(0, Math.ceil(data.rows.length / 5) - 1)) * 5
  return <div className="mt-3 space-y-3 text-xs text-slate-600">
    <p>Latest 100 retained batches within 24 hours, including upload errors. Queue counters reset on API restart. Retry runs a diagnostic conversion only.</p>
    {notice && <p role="status" className="font-semibold">{notice}</p>}
    {!data.rows.length && <p>No retained failures in the last 24 hours.</p>}
    {data.rows.slice(start, start + 5).map(row => (
      <div key={row.id} className="grid gap-3 rounded-xl border border-slate-200 p-3 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_12rem]">
        <div className="min-w-0">
          <div className="font-semibold text-slate-800">{row.tool} · {row.files.length} file(s)</div>
          <div className="my-1 text-slate-500">{formatIST(row.time)} IST</div>
          <ul className="max-h-28 overflow-auto">{row.files.map((file, i) =>
            <li className="break-all" key={i}><bdi>{file.name}</bdi> · {fmtBytes(file.size)}</li>)}</ul>
        </div>
        <div className="break-words"><Badge tone="red">{row.partial ? "Skipped" : row.status ? `HTTP ${row.status}` : "Interrupted"}</Badge>
          <p className="mt-2">{row.reason}</p></div>
        <div>
          {row.retry && <p className="mb-2" role="status">Retry · {row.retry}</p>}
          {row.blocked ? <p>{row.blocked}</p> :
            <button disabled={!!busy} onClick={() => retry(row)} className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-3 py-2 font-semibold text-white disabled:opacity-50">
              <RotateCcw className="h-3.5 w-3.5" />{busy === row.id ? "Retrying…" : "Retry"}
            </button>}
        </div>
      </div>
    ))}
    {data.rows.length > 5 && <div className="flex items-center gap-4">
      <button disabled={!start} onClick={() => setPage(start / 5 - 1)}>Previous</button>
      <span>{start + 1}–{Math.min(start + 5, data.rows.length)} of {data.rows.length}</span>
      <button disabled={start + 5 >= data.rows.length} onClick={() => setPage(start / 5 + 1)}>Next</button>
    </div>}
  </div>
}

export function QueueSnapshot({ data, children }) {
  const { workers, files, jobs, redis, bullmq, since, generatedAt } = data
  const live = data.engine === "bullmq"
  const metrics = [
    ["Files queued", files.waiting, jobs.waiting, "text-slate-900"],
    ["Files processing", files.running, jobs.running, "text-blue-600"],
    ["Files failed", files.failed, jobs.failed, files.failed ? "text-red-600" : "text-slate-900"],
  ]
  return (
    <Card title="Conversion queue" subtitle={`Every 5 seconds · Checked ${formatIST(generatedAt)} IST`}
      action={<Badge tone={live && bullmq === "ready" && workers.every(w => ["idle","busy"].includes(w.state)) ? "green" : "amber"}>
        {live ? `${workers.filter(w => ["idle","busy"].includes(w.state)).length} / ${workers.length} online` : "In-process"}
      </Badge>}>
      <div className="grid grid-cols-3 divide-x divide-slate-200">
        {metrics.map(([label, value, count, color], i) => (
          <div key={label} className={i ? "pl-3 sm:pl-6" : "pr-2"}>
            <div className="text-xs font-medium text-slate-500">{label}</div>
            <div className={`mt-1 text-2xl font-bold tabular-nums ${color}`}>{fmtNum(value)}</div>
            <div className="text-xs text-slate-500">{fmtNum(count)} {count === 1 ? "job" : "jobs"}{i === 2 ? " failed" : ""}</div>
          </div>
        ))}
      </div>
      {live && <div className="mt-4 grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
        <Service icon={Database} label="Redis" state={redis} />
        <Service icon={Layers} label="BullMQ" state={bullmq} />
        {workers.map(w => <Service key={w.id} icon={Cpu} label={`Worker ${w.id}`} state={w.state}
          detail={w.state === "busy" ? `${fmtNum(w.files)} input file${w.files === 1 ? "" : "s"}` : null} />)}
      </div>}
      <p className="mt-3 text-xs leading-5 text-slate-500">
        File counts include every input in a batch. Failures since {formatIST(since)} IST (API start), including skipped files.
        {" "}Rejected: {fmtNum(jobs.rejected)} · Timed out: {fmtNum(jobs.expired)} · Cancelled: {fmtNum(jobs.cancelled)} jobs.
      </p>
      {children}
    </Card>
  )
}

export default function ConversionMonitor({ api, token, onUnauthorized }) {
  const { data, error, reload } = useAdminData(api, "/conversion-queue", token, { interval: 5000, onUnauthorized })
  if (error) return <ErrorNote error={`Queue status unavailable · ${error}`} onRetry={reload} />
  return data ? <QueueSnapshot data={data}>
    <details className="mt-3 border-t border-slate-200 pt-3" open>
      <summary className="cursor-pointer text-sm font-semibold text-slate-800">Failed files · Last 24 hours</summary>
      <FailureHistory api={api} token={token} onUnauthorized={onUnauthorized} />
    </details>
  </QueueSnapshot> : <Skeleton className="h-56" />
}
