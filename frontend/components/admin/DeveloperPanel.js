import { useEffect, useRef, useState } from 'react'
import { Badge, Card, ErrorNote, Spinner, StatCard, fmtMoney, fmtNum, useAdminData, csvFromRows, triggerBlobDownload } from './adminUi'
import { formatIST } from '../../lib/adminTime'
import ApiOfferEditor from './ApiOfferEditor'

const tabs = { customers: 'Customers', payments: 'Revenue & payments', plans: 'Subscription plans', packs: 'Pack prices', review: 'Usage review', performance: 'Performance & costs', audit: 'Audit log' }
const actionNames = { credits: 'Adjust credits', price: 'Change price', limit: 'Set monthly limit', block: 'Key access' }
const btn = 'rounded-lg px-3 py-2 bg-blue-600 text-white text-xs font-semibold disabled:opacity-50'
const secondary = 'rounded-lg px-3 py-2 bg-slate-100 text-slate-700 text-xs font-semibold disabled:opacity-50'
const field = 'rounded-lg border border-slate-300 bg-white text-slate-800 px-3 py-2 min-w-0 text-sm'
const money = (minor, currency = 'INR') => fmtMoney(minor / 100, currency)
const date = ms => formatIST(ms, { seconds: false })

function display(action, value) {
  if (action === 'price') return money(value)
  if (action === 'block') return value ? 'Blocked' : 'Enabled'
  if (action === 'limit' && !value) return 'Plan default'
  return fmtNum(value)
}

function ChangeDialog({ api, token, onUnauthorized, edit, close, saved }) {
  const ref = useRef(null)
  const [requestId] = useState(() => crypto.randomUUID())
  const [input, setInput] = useState('')
  const [reason, setReason] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const { action, target, expected, label } = edit
  const value = action === 'block' ? 1 - expected : action === 'price' ? Math.round(Number(input) * 100) : Number(input)
  const updated = action === 'credits' ? expected + value : value
  useEffect(() => {
    const dialog = ref.current
    dialog.showModal()
    return () => dialog.close()
  }, [])
  async function submit(e) {
    e.preventDefault()
    if (busy) return
    setBusy(true)
    setError('')
    try {
      const response = await fetch(api + '/api/admin/dash/developer/changes', {
        method: 'POST', headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
        body: JSON.stringify({ requestId, action, target, value, expected, reason }),
      })
      if (response.status === 401) return onUnauthorized()
      const body = await response.json()
      if (!response.ok || !body.success) throw new Error(body.error || 'Check the audit log before retrying.')
      saved(actionNames[action] + ' · ' + label + ' · ' + display(action, updated))
    } catch (err) { setError(err.message + ' Check the audit log if the result is uncertain.') }
    finally { setBusy(false) }
  }
  return <dialog ref={ref} aria-labelledby="api-change" onCancel={e => { e.preventDefault(); if (!busy) close() }}
    className="m-auto w-full max-w-md rounded-2xl bg-white text-slate-800 p-6 backdrop:bg-slate-900/60">
    <form onSubmit={submit} className="space-y-4 text-sm">
      <h3 id="api-change" className="text-lg font-bold">{actionNames[action]}</h3>
      <p className="break-all">{label}</p>
      {action !== 'block' && <label className="block font-medium">
        {action === 'price' ? 'New pack price in INR' : action === 'limit' ? 'Monthly calls · 0 restores plan default' : 'Credit change · negative to deduct'}
        <input type="number" className={field + ' block w-full mt-2'} step={action === 'price' ? '0.01' : '1'}
          min={action === 'price' ? 1 : action === 'limit' ? 0 : -1000000}
          max={action === 'price' ? 100000 : action === 'limit' ? 10000000 : 1000000}
          required value={input} onChange={e => setInput(e.target.value)} />
      </label>}
      <p className="font-semibold rounded-xl bg-slate-50 p-3">{display(action, expected)} → {input || action === 'block' ? display(action, updated) : '…'}</p>
      <label className="block">Reason for audit log
        <textarea className={field + ' block w-full mt-2'} required minLength={3} maxLength={250} value={reason} onChange={e => setReason(e.target.value)} />
      </label>
      {error && <p role="alert" className="text-red-600">{error}</p>}
      <div className="flex justify-end gap-2">
        <button type="button" disabled={busy} className={secondary} onClick={close}>Cancel</button>
        <button className={btn} disabled={busy || updated === expected || reason.trim().length < 3}>{busy ? 'Saving…' : 'Confirm change'}</button>
      </div>
    </form>
  </dialog>
}

function Customer({ data, edit }) {
  const { user, wallet, keys, ledger, used, quota, period } = data
  return <>
    <Card title={'#' + user.id + ' · ' + user.name} subtitle={user.email} className="break-all">
      <div className="flex flex-wrap items-center gap-3 mb-4">
        <Badge tone={user.is_banned ? 'red' : 'blue'}>{user.is_banned ? 'Suspended' : user.plan}</Badge>
        <button className={btn} onClick={() => edit({ action: 'credits', target: user.id, label: user.email, expected: wallet.balance })}>Adjust credits</button>
      </div>
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <StatCard label="Wallet balance" value={fmtNum(wallet.balance)} />
        <StatCard label="Available" value={fmtNum(wallet.available)} />
        <StatCard label="Reserved" value={fmtNum(wallet.held)} sub={fmtNum(wallet.reserve || 0) + ' in top-up reserve'} />
        <StatCard label={'Plan calls · ' + period} value={fmtNum(used)} sub={'Default limit ' + fmtNum(quota)} />
      </div>
    </Card>
    <Card title="API keys" subtitle="Monthly limits use the account’s shared call count. Prepaid requests use wallet credits. Revoked keys cannot be restored.">
      {keys.length === 0 && <p>No keys issued.</p>}
      {keys.map(k => {
        const label = '#' + k.id + ' · ' + k.key_prefix + ' · ' + user.email
        return <div key={k.id} className="flex flex-wrap items-center justify-between gap-3 py-3 border-b last:border-0">
          <div className="min-w-0 break-all">
            <strong>{k.name} · #{k.id}</strong> <code>{k.key_prefix}</code>{' '}
            <Badge tone={k.revoked ? 'slate' : k.blocked ? 'red' : 'green'}>{k.revoked ? 'Revoked' : k.blocked ? 'Blocked' : 'Enabled'}</Badge>
            <p className="text-xs text-slate-500 mt-1">{k.prepaid ? 'Prepaid' : 'Monthly'} · Plan limit {fmtNum(k.quota_override || quota)} · Last used {k.last_used_at ? date(k.last_used_at) : 'never'}</p>
          </div>
          {!k.revoked && <div className="flex gap-2">
            <button className={secondary} onClick={() => edit({ action: 'limit', target: k.id, label, expected: k.quota_override || 0 })}>Set limit</button>
            <button className={secondary} onClick={() => edit({ action: 'block', target: k.id, label, expected: k.blocked })}>{k.blocked ? 'Unblock key' : 'Block key'}</button>
          </div>}
        </div>
      })}
    </Card>
    <Card title="Recent wallet activity" subtitle="Latest 15 entries">
      {!ledger.length && <p>No activity yet.</p>}
      {ledger.map(row => <div key={row.id} className="flex flex-wrap justify-between py-2 gap-2 border-b">
        <span>{date(row.created_at)} · {row.kind} {row.endpoint}</span><strong>{row.delta > 0 && '+'}{fmtNum(row.delta)}</strong>
      </div>)}
    </Card>
  </>
}

function Payments({ data }) {
  const { totals, environment } = data
  return <>
    {(data.currencies?.length ? data.currencies : [totals]).map(total => <div key={total.currency || 'INR'} className="grid grid-cols-2 xl:grid-cols-4 gap-3">
      <StatCard label={(total.currency || 'INR') + ' paid orders'} value={fmtNum(total.paid)} />
      <StatCard label="Collected" value={money(total.gross, total.currency)} />
      <StatCard label="Refunds" value={money(total.refunds, total.currency)} />
      <StatCard label="After refunds" value={money(total.net, total.currency)} />
    </div>)}
    <div className="rounded-xl border bg-white p-4 text-slate-900">
      <h3 className="font-bold">Subscription run rate</h3>
      <p className="mt-1 text-xs text-slate-500">Current active plans, excluding scheduled cancellations from MRR. Annual plan price divided by 12. Amounts stay in their billing currency.</p>
      {!data.subscriptions?.length && <p className="mt-3 text-sm">No active subscriptions.</p>}
      {data.subscriptions?.map(s => <p key={s.currency} className="mt-3 text-sm"><strong>{s.currency} MRR · {money(s.mrr,s.currency)}</strong> · {s.active} active · {s.ending} ending</p>)}
    </div>
    {!!data.products?.length && <Card title="Revenue by product">
      <div className="overflow-auto"><table className="w-full whitespace-nowrap text-right text-sm">
        <thead><tr>{['Product','Orders','Buyers','Gross','Refunds','Net','Net per buyer'].map(h => <th className="p-2" key={h}>{h}</th>)}</tr></thead>
        <tbody>{data.products.map(p => <tr className="border-t" key={p.currency+p.pack}>
          <td className="p-2">{p.currency} · {p.pack}</td><td>{p.orders}</td><td>{p.buyers}</td>
          {[p.gross,p.refunds,p.net,Math.round(p.net / p.buyers)].map((v,i) => <td className="p-2" key={i}>{money(v,p.currency)}</td>)}
        </tr>)}</tbody>
      </table></div>
      <p className="mt-2 text-xs">Paid orders in this period, including subsequent refunds. Each buyer counts once per product and currency.</p>
    </Card>}
    {!!data.trend?.length && <div className="rounded-xl border bg-white p-4 text-slate-900">
      <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="font-bold">Monthly revenue · UTC</h3>
        <button className={secondary} onClick={() => {
          const fields = ['month','currency','orders','buyers','net','recurring']
          triggerBlobDownload(csvFromRows(fields,data.trend.map(r => fields.map(k=>r[k]))),'api-monthly-revenue-minor-units.csv')
        }}>Revenue CSV</button>
      </div>
      <div className="mt-3 overflow-auto"><table className="w-full whitespace-nowrap text-left text-sm">
        <thead><tr>{['Month','Orders','Buyers','Subscriptions','Packs','After refunds'].map(h=><th key={h} className="pr-4">{h}</th>)}</tr></thead>
        <tbody>{data.trend.map(r=><tr key={r.month+r.currency} className="border-t">
          {[r.month+' · '+r.currency,r.orders,r.buyers,money(r.recurring,r.currency),money(r.net-r.recurring,r.currency),money(r.net,r.currency)].map((v,i)=><td key={i} className="py-2 pr-4">{v}</td>)}
        </tr>)}</tbody>
      </table></div>
      <p className="text-xs text-slate-500">Selected date range only. First and last months may be partial. CSV amounts use minor units.</p>
    </div>}
    <p className="text-xs text-slate-500"><Badge tone={environment === 'live' ? 'green' : 'amber'}>{environment === 'test' ? 'Test payments' : environment === 'live' ? 'Live payments' : 'No checkout history'}</Badge>{' '}
      Totals cover all orders paid in this period and their cumulative refunds. Unconfirmed orders use creation date. Credits adjusted by admins are excluded.</p>
  </>
}

function Performance({ data }) {
  const [rate, setRate] = useState('')
  const total = data.rows.reduce((n, row) => n + row.ms, 0)
  const cost = ms => rate && Number(rate) >= 0 ? '$' + (ms * Number(rate) / 3600000).toFixed(5) : '—'
  return <Card title="API processing time & estimated cost">
    <p className="mb-3">Last {data.days} UTC days · Live and sandbox · Includes failed work and batch items. Each workflow counts once.</p>
    <div className="mb-4 flex flex-wrap gap-4 font-semibold">
      <span>{(total / 3600000).toFixed(3)} worker hours</span>
      <span>{(data.rss / 1048576).toFixed(1)} MiB API process memory</span>
      <span>{data.queue?.running ?? '—'} running · {data.queue?.waiting ?? '—'} waiting</span>
    </div>
    <label>USD per occupied worker hour <input className={field} type="number" min="0" step="any" value={rate} onChange={e => setRate(e.target.value)}/></label>
    <strong className="ml-3">Estimate {cost(total)}</strong>
    <p className="my-3 text-xs text-slate-500">Processing time × your rate. Excludes queue wait, idle capacity, storage and network. This estimate does not affect customer charges.</p>
    <div className="overflow-auto"><table className="w-full whitespace-nowrap text-right">
      <thead><tr>{['Operation','Runs','Failed','Mean ms','Peak ms','Input MiB','Worker seconds','Est. USD'].map(label => <th className="p-2" key={label}>{label}</th>)}</tr></thead>
      <tbody>{data.rows.map(r => <tr key={r.endpoint} className="border-t">
        {[r.endpoint, r.runs, r.failures, Math.round(r.ms / r.runs), r.peak, (r.bytes / 1048576).toFixed(2), (r.ms / 1000).toFixed(2), cost(r.ms)]
          .map((v,i) => <td key={i} className="p-2">{v}</td>)}
      </tr>)}</tbody>
    </table></div>
    {!data.rows.length && <p>No conversions recorded for this period.</p>}
  </Card>
}

function Report({ api, token, onUnauthorized, path, tab, detail, edit, open, page, setPage }) {
  const { data, error, reload } = useAdminData(api, '/developer/' + path, token, { onUnauthorized })
  if (error) return <ErrorNote error={error} onRetry={reload} />
  if (!data) return <Spinner />
  if (detail) return <Customer data={data} edit={edit} />
  if (tab === 'performance') return <Performance data={data}/>
  if (tab === 'plans') return <ApiOfferEditor {...{ api, token, onUnauthorized, data, reload }} />
  const { rows, more } = data
  function exportRows() {
    const columns = Object.keys(rows[0])
    triggerBlobDownload(csvFromRows(columns, rows.map(row => columns.map(key => row[key]))), 'api-' + tab + '-' + page + '.csv')
  }
  return <>
    {tab === 'payments' && <Payments data={data} />}
    <Card title={tabs[tab]} subtitle={{
      customers: 'Accounts with an API key, wallet or credit order. Plan calls are for the current UTC month.',
      review: 'Last 15 minutes · 300+ requests, 10+ quota or credit denials, or at least 50% client errors over 20+ requests. Review manually before blocking.',
      audit: 'Successful admin changes in IST. Credit adjustments show the balance before and after.',
      packs: 'One-time INR prices for new orders. Existing orders keep their original price.',
      payments: 'Order amounts in their billing currency. CSV exports use minor units and Unix milliseconds.',
    }[tab]} action={rows.length > 0 && ['payments','audit'].includes(tab) && <button className={secondary + ' shrink-0'} onClick={exportRows}>Page CSV</button>}>
      {!rows.length && <p className="text-slate-500 py-5 text-center">No matching records.</p>}
      {rows.map(r => <div key={r.id} className="flex flex-wrap items-center justify-between gap-3 border-b py-4 first:pt-0 last:border-0 break-words">
        {tab === 'customers' && <>
          <div className="min-w-0 break-all"><strong>#{r.id} · {r.name}</strong> <Badge>{r.plan}</Badge> {!!r.is_banned && <Badge tone="red">Suspended</Badge>}
            <p className="text-xs text-slate-500">{r.email}</p></div>
          <span>{r.active} active · {r.blocked} blocked</span>
          <span>{fmtNum(r.used)} calls · {fmtNum(r.balance)} credits</span>
          <button className={btn} onClick={() => open(r.id)}>Manage</button>
        </>}
        {tab === 'review' && <>
          <div className="break-all"><strong>{r.email}</strong> · {r.key_prefix} <Badge tone="amber">{r.revoked ? 'Revoked' : r.blocked ? 'Blocked' : 'Review'}</Badge>
            <p>{r.total} requests · {r.errors} client errors · {r.denied} quota or credit denials</p></div>
          <button className={secondary} onClick={() => open(r.user_id)}>Inspect customer</button>
        </>}
        {tab === 'packs' && <>
          <span className="font-semibold capitalize">{r.id} · {fmtNum(r.credits)} credits</span>
          <strong>{money(r.amount, r.currency)}</strong>
          <button className={secondary} onClick={() => edit({ action: 'price', target: r.id, label: r.id + ' · ' + r.credits + ' credits', expected: r.amount })}>Change price</button>
        </>}
        {tab === 'payments' && <>
          <div className="break-all"><strong>{r.email || '#' + r.user_id}</strong> · {r.pack} · {fmtNum(r.credits)} credits
            <p className="text-xs text-slate-500">{date(r.paid_at || r.created_at)} · {r.id} {r.payment_id}</p></div>
          <div><strong>{money(r.amount, r.currency)}</strong> · {r.paid_at ? 'Paid' : 'Unconfirmed'}
            {r.refunded > 0 && <p className="text-xs text-rose-600">{money(r.refunded, r.currency)} refunded · {r.reversed} credits reversed</p>}</div>
          <button className={secondary} onClick={() => open(r.user_id)}>Customer</button>
        </>}
        {tab === 'audit' && <div className="break-words min-w-0">
          <strong>{actionNames[r.action]}</strong> · {r.pack || 'Account #' + r.user_id} {r.key_id && '· Key #' + r.key_id} · {display(r.action, r.previous)} → {display(r.action, r.updated)}
          <p className="mt-1">{r.reason}</p><p className="text-xs text-slate-500">{date(r.created_at)} · {r.actor} · #{r.id}</p>
        </div>}
      </div>)}
      {(more || page > 1) && <div className="flex items-center justify-between mt-4">
        <button disabled={page === 1} className={secondary} onClick={() => setPage(page - 1)}>Previous</button>
        <span>Page {page}</span>
        <button disabled={!more} className={secondary} onClick={() => setPage(page + 1)}>Next</button>
      </div>}
    </Card>
  </>
}

export default function DeveloperPanel(props) {
  const [tab, setTab] = useState('customers')
  const [page, setPage] = useState(1)
  const [term, setTerm] = useState('')
  const [query, setQuery] = useState('')
  const [days, setDays] = useState('30')
  const [performanceDays, setPerformanceDays] = useState('7')
  const [filter, setFilter] = useState('paid')
  const [detail, setDetail] = useState(null)
  const [edit, setEdit] = useState(null)
  const [notice, setNotice] = useState('')
  const [revision, setRevision] = useState(0)
  const params = new URLSearchParams({ page })
  if (tab === 'customers') params.set('q', query)
  if (tab === 'performance') params.set('days', performanceDays)
  if (tab === 'payments') { params.set('days', days); params.set('filter', filter) }
  const path = detail ? 'customers/' + detail : tab + '?' + params
  const refresh = () => setRevision(n => n + 1)
  const select = key => { setPage(1); setDetail(null); setNotice(''); setTab(key) }
  return <div className="space-y-4 text-sm text-slate-800">
    <div className="flex flex-wrap gap-2">
      {Object.entries(tabs).map(([key, label]) =>
        <button key={key} aria-pressed={key === tab} className={key === tab ? btn : secondary} onClick={() => select(key)}>{label}</button>)}
      <button className={secondary + ' ml-auto'} onClick={refresh}>Refresh API data</button>
    </div>
    {detail ? <button className="font-semibold text-blue-600" onClick={() => { setDetail(null); setNotice('') }}>← Back to {tabs[tab]}</button>
      : tab === 'customers' ? <form className="flex gap-2" onSubmit={e => { e.preventDefault(); setPage(1); setQuery(term.trim()); refresh() }}>
        <input type="search" aria-label="Find API customer" placeholder="Name, email, account ID or key prefix" maxLength={120}
          className={field + ' flex-1 max-w-lg'} value={term} onChange={e => setTerm(e.target.value)} />
        <button className={btn}>Search</button>
      </form> : tab === 'payments' && <div className="flex flex-wrap gap-2">
        <select className={field} aria-label="Payment period" value={days} onChange={e => { setDays(e.target.value); setPage(1) }}>
          {[7,30,90,0].map(n => <option key={n} value={n}>{n ? 'Last ' + n + ' days' : 'All time'}</option>)}
        </select>
        <select className={field} aria-label="Order status" value={filter} onChange={e => { setFilter(e.target.value); setPage(1) }}>
          <option value="paid">All paid orders</option><option value="refunded">With refunds</option><option value="pending">Unconfirmed</option>
        </select>
      </div>}
    {notice && <p role="status" className="rounded-lg p-3 bg-emerald-50 text-emerald-800 break-all">Saved · {notice}</p>}
    {tab === 'performance' && <select aria-label="Performance period" className={field} value={performanceDays} onChange={e => setPerformanceDays(e.target.value)}>
      {[1,7,30,90].map(n => <option key={n} value={n}>{n} UTC days</option>)}
    </select>}
    <Report key={path + ':' + revision} {...props} path={path} detail={detail} edit={setEdit} tab={tab}
      open={setDetail} page={page} setPage={setPage} />
    {edit && <ChangeDialog {...props} edit={edit} close={() => setEdit(null)}
      saved={message => { setEdit(null); setNotice(message); refresh() }} />}
  </div>
}
