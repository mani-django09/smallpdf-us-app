// pages/account/api.js — Developer API dashboard: keys + usage.
import { useEffect, useState, useCallback } from "react"
import Head from "next/head"
import Link from "next/link"
import {
  KeyRound, Plus, Trash2, Copy, Check, Loader2, AlertCircle, Activity, Zap, LayoutDashboard, Terminal, Layers, CreditCard, Users, BookOpen, Wallet,
} from "lucide-react"
import DeveloperShell from "../../components/DeveloperShell"
import ApiRequestLogs from "../../components/ApiRequestLogs"
import ApiAnalytics from "../../components/ApiAnalytics"
import ApiPlayground from "../../components/ApiPlayground"
import ApiBilling from "../../components/ApiBilling"
import ApiWorkflow from "../../components/ApiWorkflow"
import ApiJobs from "../../components/ApiJobs"
import { useAuth } from "../../context/AuthContext"
import { useRouter } from "next/router"
import { getApiUrl } from "../../lib/getApiUrl"
import { getPageMessages } from "../../lib/i18nLoader"

function fmtDate(d) {
  if (!d) return "-"
  return new Date(d).toLocaleDateString("en-US", { year: "numeric", month: "short", day: "numeric" })
}

const sections = [
  ['overview', 'Overview', LayoutDashboard], ['analytics', 'Analytics', Activity],
  ['keys', 'API keys', KeyRound], ['playground', 'Playground', Terminal],
  ['workflows', 'Workflows', Layers], ['jobs', 'Jobs & webhooks', Layers], ['logs', 'Request logs', BookOpen], ['billing', 'Credits & billing', Wallet],
  ['subscriptions', 'Subscriptions', CreditCard],
]

function ConsoleNavigation() {
  const [current, setCurrent] = useState('overview')
  useEffect(() => {
    const update = () => {
      let section = 'overview'
      for (const [id] of sections) {
        if (document.getElementById(id)?.getBoundingClientRect().top <= 155) section = id
      }
      setCurrent(section)
    }
    update()
    window.addEventListener('scroll', update, { passive: true })
    return () => window.removeEventListener('scroll', update)
  }, [])
  return <nav aria-label="Console" className="sticky top-16 z-20 flex gap-1 overflow-x-auto border-b bg-white py-2 text-sm font-medium text-slate-600 lg:top-24 lg:block lg:space-y-1 lg:border-0 lg:bg-transparent">
    {sections.map(([id, label, Icon]) => <a key={id} href={'#' + id} aria-current={current === id ? 'location' : undefined}
      className={'flex shrink-0 items-center gap-3 rounded-lg px-3 py-2.5 ' + (current === id ? 'bg-emerald-100 text-emerald-900' : 'hover:bg-slate-100')}>
      <Icon size={17}/>{label}
    </a>)}
    <Link className="flex shrink-0 items-center gap-3 px-3 py-2.5 hover:text-emerald-700" href="/account/teams"><Users size={17}/>Teams &amp; projects</Link>
    <Link className="flex shrink-0 items-center gap-3 px-3 py-2.5 hover:text-emerald-700" href="/developers#quickstart"><BookOpen size={17}/>Documentation ↗</Link>
  </nav>
}

export default function ApiDashboard() {
  const router = useRouter()
  const { user, authFetch, loading: authLoading } = useAuth()
  const [keys, setKeys] = useState([])
  const [billing, setBilling] = useState(null)
  const [usage, setUsage] = useState(null)
  const [revision, setRevision] = useState(0)
  const [retry, setRetry] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState("")
  const [creating, setCreating] = useState(false)
  const [newKey, setNewKey] = useState(null)   // shown once
  const [demoKey, setDemoKey] = useState(null)
  const [copied, setCopied] = useState(false)
  const [busyId, setBusyId] = useState(null)

  const [sandbox, setSandbox] = useState(false)
  const [naming, setNaming] = useState(false)

  useEffect(() => {
    if (!router.isReady || authLoading || user) return
    const hash = window.location.hash
    const redirect = router.query.demo === '100kb' ? '/account/api?demo=100kb#playground'
      : '/account/api' + (sections.some(([id]) => '#' + id === hash) ? hash : '')
    router.replace({ pathname: '/auth/login', query: { redirect } })
  }, [user, authLoading, router])

  // The console mounts after authentication. Restore deep links once the relevant data has loaded.
  const [linked, setLinked] = useState(false)
  useEffect(() => {
    if (!user || loading || linked) return
    const id = window.location.hash.slice(1)
    if (id === 'subscriptions' && !billing) return
    document.getElementById(id || 'overview')?.scrollIntoView()
    setLinked(true)
  }, [user, loading, linked, billing])

  const load = useCallback(async () => {
    try {
      setLoading(true)
      const r = await authFetch(`${getApiUrl()}/api/keys`)
      const d = await r.json()
      if (d.success) { setKeys(d.keys); setUsage(d.usage); setError("") }
      else setError(d.error || "Could not load keys")
    } catch { setError("Could not load keys") }
    finally { setLoading(false) }
  }, [authFetch])

  useEffect(() => { if (user) load() }, [user, load])

  const createKey = async event => {
    event.preventDefault()
    const name = event.currentTarget.elements.keyName.value.trim()
    if (!name || creating) return
    try {
      setCreating(true); setError("")
      const r = await authFetch(`${getApiUrl()}/api/keys`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(sandbox ? { name, environment: "sandbox" } : { name }),
      })
      const d = await r.json()
      if (d.success) { setNaming(false); setCopied(false); setNewKey(d.key); setDemoKey(d.id); setRetry(null); load() }
      else setError(d.error || "Could not create key")
    } catch { setError("Could not create key") }
    finally { setCreating(false) }
  }

  const revokeKey = async (id) => {
    if (!confirm("Revoke this key? Apps using it will stop working immediately.")) return
    try {
      setBusyId(id)
      const r = await authFetch(`${getApiUrl()}/api/keys/${id}`, { method: "DELETE" })
      if (r.ok) {
        setKeys((p) => p.map(k => k.id === id ? { ...k, revoked: 1 } : k))
        setNewKey(null)
      } else setError("Could not revoke key")
    } catch { setError("Could not revoke key") }
    finally { setBusyId(null) }
  }

  const copyKey = async () => {
    try { await navigator.clipboard.writeText(newKey) }
    catch { setError("Select your new key and copy it manually."); return }
    setCopied(true); setTimeout(() => setCopied(false), 2000)
  }

  if (!user) return null
  const active = keys.filter(k => !k.revoked)
  const usable = active.filter(k => !k.blocked)
  const pct = usage ? Math.min(100, Math.round((usage.used / usage.quota) * 100)) : 0

  return (
    <DeveloperShell dashboard>
      <Head><title>Developer Dashboard | SmallPDF.us</title></Head>
      <div className="bg-slate-50">
      <div className="mx-auto max-w-7xl px-4 sm:px-8 lg:grid lg:grid-cols-[210px_minmax(0,1fr)] lg:items-start lg:gap-9 lg:py-8">
        <ConsoleNavigation />
        <div className="min-w-0 py-6 lg:py-0 [&_section]:scroll-mt-36 lg:[&_section]:scroll-mt-24 [&_#subscriptions]:scroll-mt-36 lg:[&_#subscriptions]:scroll-mt-24">
        <div id="overview" className="mb-6 flex scroll-mt-36 flex-wrap items-center justify-between gap-4">
          <div>
            <p className="mb-1 text-xs font-semibold uppercase tracking-widest text-emerald-700">Developer console</p>
            <h1 className="text-3xl font-bold tracking-tight">Overview</h1>
          </div>
          <a href="#keys" className="inline-flex items-center gap-2 rounded-lg bg-emerald-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-emerald-800">
            <KeyRound size={16}/>{usable.length ? 'Manage keys' : 'Get your API key'}
          </a>
        </div>
        {!loading && !error && !usable.length && <div className="mb-5 rounded-xl bg-slate-900 p-6 text-white">
          <h2 className="text-xl font-bold">Make your first API call</h2>
          <p className="my-3 text-sm text-slate-300">Create a sandbox key, save it once and try the 100 KB sample without spending live calls or credits.</p>
          <a href="#keys" className="text-sm font-semibold text-emerald-300">Start with a new key →</a>
        </div>}
        <div className="grid gap-4 sm:grid-cols-2 mb-4">
          {[[KeyRound, 'Usable API keys', loading ? '…' : usable.length, '#keys'],
            [Wallet, 'Available credits', billing?.available?.toLocaleString() ?? '—', '#billing']].map(([Icon,label,value,href]) =>
            <a key={href} href={href} className="flex items-center gap-4 rounded-xl border bg-white p-4 hover:border-emerald-600">
              <Icon size={40} className="rounded-xl bg-emerald-50 p-2.5 text-emerald-700"/>
              <div><div className="text-sm text-slate-600">{label}</div><strong className="text-2xl">{value}</strong></div>
            </a>)}
        </div>
        {/* Usage */}
        {usage && (
          <div className="bg-white border border-gray-200 rounded-xl p-4 mb-6">
            <div className="flex items-center justify-between mb-2">
              <span className="text-sm font-semibold text-gray-800">
                Plan usage this month <span className="text-gray-400 font-normal">({usage.period})</span>
              </span>
              <span className="text-sm text-gray-600">{usage.used.toLocaleString()} / {usage.quota.toLocaleString()} calls</span>
            </div>
            <div className="h-2 bg-gray-100 rounded-full overflow-hidden">
              <div className={`h-full rounded-full ${pct > 90 ? "bg-red-500" : pct > 70 ? "bg-amber-500" : "bg-emerald-500"}`} style={{ width: `${pct}%` }} />
            </div>
            <div className="flex items-center justify-between mt-2">
              <span className="text-xs text-gray-500"><strong className="capitalize">{usage.plan}</strong> · {Math.max(0, usage.quota - usage.used).toLocaleString()} calls left in plan</span>
              {usage.plan === "free" && (
                <Link href="/api-pricing" className="text-xs text-emerald-600 hover:text-emerald-700 font-medium inline-flex items-center gap-1">
                  <Zap className="w-3 h-3" /> Upgrade for more
                </Link>
              )}
            </div>
          </div>
        )}

        <section id="analytics" className="mb-6 rounded-xl border bg-white p-4 sm:p-6">
        <p className="mb-2 text-xs text-slate-500">Live traffic only · <a href="#logs" className="underline">View sandbox and live logs</a></p>
        <ApiAnalytics key={user.id} keys={keys} onUsage={setUsage} revision={revision} />
        </section>
        <section id="keys" className="mb-6 rounded-xl border bg-white p-4 sm:p-6">
          <h2 className="text-lg font-bold">API keys</h2>
          <p className="mt-1 text-sm text-slate-600">Live keys start with monthly calls. Sandbox keys use a separate daily allowance. To spend wallet credits, choose “Use credits” in <a className="underline" href="#billing">billing</a>.</p>
        {/* New key reveal */}
        {newKey && (
          <div className="bg-emerald-50 border-2 border-emerald-200 rounded-xl p-4 mb-6">
            <p className="text-sm font-semibold text-emerald-900 mb-1">Your new {sandbox ? 'sandbox' : 'live'} API key</p>
            <p className="text-xs text-emerald-700 mb-3">Copy this key now. It will only appear once.</p>
            <div className="flex items-center gap-2">
              <code className="flex-1 bg-white border border-emerald-200 rounded-lg px-3 py-2 text-xs font-mono text-gray-800 break-all">{newKey}</code>
              <button onClick={copyKey} className="flex-shrink-0 inline-flex items-center gap-1 bg-emerald-600 text-white px-3 py-2 rounded-lg text-xs font-medium hover:bg-emerald-700">
                {copied ? <><Check className="w-4 h-4" /> Copied</> : <><Copy className="w-4 h-4" /> Copy</>}
              </button>
            </div>
            <a href="#playground" className="mr-4 text-sm text-emerald-800 underline">Try this key on the 100 KB sample</a>
            <button onClick={() => setNewKey(null)} className="text-xs text-emerald-700 hover:text-emerald-900 mt-3">Done</button>
          </div>
        )}

        {error && <div className="bg-red-50 border border-red-200 rounded-xl p-3 mb-4 text-sm text-red-700 flex items-center gap-2"><AlertCircle className="w-4 h-4" />{error}</div>}

        {naming ? <form onSubmit={createKey} className="my-4 flex flex-wrap items-end gap-3 rounded-xl bg-slate-50 p-4 text-sm">
          <label className="font-medium">Environment
            <select value={sandbox ? 'sandbox' : 'live'} onChange={e => setSandbox(e.target.value === 'sandbox')} className="mt-1 block rounded-lg border bg-white px-3 py-2">
              <option value="live">Live</option><option value="sandbox">Sandbox</option>
            </select>
          </label>
          <label className="min-w-[140px] flex-1 font-medium">Key name
            <input autoFocus required pattern=".*\S.*" maxLength={60} name="keyName" placeholder="Production website" className="mt-1 block w-full rounded-lg border px-3 py-2"/>
          </label>
          <button disabled={creating} className="rounded-lg bg-emerald-700 px-4 py-2 font-semibold text-white">{creating ? 'Creating…' : 'Create key'}</button>
          <button type="button" disabled={creating} className="p-2" onClick={() => setNaming(false)}>Cancel</button>
          <p className="w-full text-xs text-slate-600">{sandbox ? 'Up to 3 sandbox keys share 10 attempts per UTC day. Synchronous only, up to 3 files of 2 MiB each.' : 'Successful calls count toward your monthly plan unless you enable credits.'}</p>
        </form> : <button onClick={() => { setSandbox(false); setNaming(true) }} disabled={loading || !!newKey} className="my-4 inline-flex items-center gap-2 rounded-lg bg-emerald-700 px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50">
          <Plus size={16}/> Create new key
        </button>}

        {loading ? (
          <div className="text-center py-12"><Loader2 className="w-7 h-7 text-emerald-600 animate-spin mx-auto" /></div>
        ) : active.length === 0 ? (
          <div className="text-center py-12 bg-gray-50 rounded-2xl border border-gray-200">
            <KeyRound className="w-10 h-10 text-gray-300 mx-auto mb-3" />
            <p className="text-gray-700 font-semibold">No API keys yet</p>
            <p className="text-gray-500 text-sm mt-1">Create one to start using the API.</p>
          </div>
        ) : (
          <div className="space-y-2">
            {active.map((k) => (
              <div key={k.id} className="flex items-center gap-3 bg-white border border-gray-200 rounded-xl p-3.5">
                <div className="w-9 h-9 bg-emerald-100 rounded-lg flex items-center justify-center flex-shrink-0">
                  <KeyRound className="w-4 h-4 text-emerald-600" />
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-medium text-gray-900 truncate">{k.name || "Unnamed"}</p>
                  <p className="text-xs text-gray-500 font-mono">{k.key_prefix}</p>
                  {k.environment === 'sandbox' ? <span className="text-xs font-semibold text-indigo-700">Sandbox · No charges</span> : billing && !k.blocked && <a href="#billing" className="text-xs font-medium text-emerald-700 underline">{billing.prepaid.includes(k.id) ? 'Prepaid credits' : 'Monthly calls'}</a>}
                  {!!k.blocked && <p className="text-xs font-semibold text-red-700">Blocked by administrator</p>}
                  {k.quota_override > 0 && <p className="text-xs text-gray-600">Custom monthly plan limit · {k.quota_override.toLocaleString()} shared calls</p>}
                  <p className="text-xs text-gray-400 mt-0.5">Created {fmtDate(k.created_at)} · Last used {fmtDate(k.last_used_at)}</p>
                </div>
                <button onClick={() => revokeKey(k.id)} disabled={busyId === k.id} className="p-2 hover:bg-red-50 rounded-lg text-red-500 disabled:opacity-50" title="Revoke">
                  {busyId === k.id ? <Loader2 className="w-4 h-4 animate-spin" /> : <Trash2 className="w-4 h-4" />}
                </button>
              </div>
            ))}
          </div>
        )}

        </section>
        <ApiPlayground billing={billing} key={['play', user.id, retry?.batch_id, demoKey, router.query.demo].join('-')} demo={!retry && (!!demoKey || router.query.demo === '100kb')} initialKey={demoKey} retry={retry} clearRetry={() => setRetry(null)}
          keys={usable} onComplete={() => setRevision(r => r + 1)} />
        <ApiWorkflow key={'workflow-'+user.id} keys={usable} billing={billing} onComplete={()=>setRevision(r=>r+1)}/>
        <ApiJobs key={'jobs-' + user.id} revision={revision} onRetry={batch => {
          setRetry(batch)
          requestAnimationFrame(() => document.getElementById('playground')?.scrollIntoView())
        }} />
        <ApiRequestLogs key={'logs-' + user.id} keys={keys} revision={revision} />
        <ApiBilling key={'billing-' + user.id} keys={usable.filter(k => k.environment !== 'sandbox')} revision={revision} data={billing} onData={setBilling} />
        </div>
      </div>
      </div>
    </DeveloperShell>
  )
}

export async function getStaticProps({ locale }) {
  return {
    props: { messages: getPageMessages(locale, []) },
    revalidate: 86400,
  }
}
