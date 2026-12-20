import { useEffect, useState } from 'react'
import Link from 'next/link'
import Layout from '../../components/Layout'
import { useAuth } from '../../context/AuthContext'
import { getApiUrl } from '../../lib/getApiUrl'
import { getPageMessages } from '../../lib/i18nLoader'

const field = 'border rounded-lg p-2 bg-white min-w-0 max-w-full'
const btn = 'rounded-lg bg-emerald-700 px-3 py-2 font-semibold text-white disabled:opacity-50'
const section = 'rounded-xl border bg-white p-5 space-y-3'
function Form({ children, label, submit, busy }) {
  return <form className="flex flex-wrap gap-2 items-center" onSubmit={async e => {
    e.preventDefault()
    const form = e.currentTarget
    if (await submit(Object.fromEntries(new FormData(form)))) form.reset()
  }}>{children}<button className={btn} disabled={busy}>{label}</button></form>
}
function Role({ owner, value='developer' }) {
  return <select aria-label="Member role" name="role" defaultValue={value} className={field}>
    {(owner ? ['developer','viewer','admin'] : ['developer','viewer']).map(r=><option key={r}>{r}</option>)}
  </select>
}
export default function Teams() {
  const { user, authFetch, loading } = useAuth()
  const [index,setIndex] = useState(null), [id,setId] = useState(0), [data,setData] = useState(null)
  const [revision,refresh] = useState(0), [busy,setBusy] = useState(false)
  const [error,setError] = useState(''), [secret,setSecret] = useState('')
  useEffect(()=>{
    if (!user) return
    let live = true
    async function read(path) {
      const r = await authFetch(getApiUrl()+'/api/teams'+path)
      if (!r.ok) throw Error('Could not load organizations')
      return r.json()
    }
    async function load() {
      const list = await read('')
      if (!live) return
      setIndex(list)
      const selected = list.teams.some(t=>t.id===id) ? id : list.teams[0]?.id
      if (selected && selected!==id) {setId(selected); return}
      const detail = selected ? await read('/'+selected) : null
      if (live) setData(detail)
    }
    load().catch(err=>{if(live){setData(null);setError(err.message)}})
    return ()=>{live=false}
  },[authFetch,user,id,revision])
  async function change(action, params={}) {
    setBusy(true);setError('');setSecret('')
    try {
      const response = await authFetch(getApiUrl()+'/api/teams',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({org:id,action,...params})})
      const result = await response.json()
      if (!response.ok) throw Error(result.error)
      if (result.org!==id) {setData(null);setId(result.org)}
      setSecret(result.key || '')
      refresh(n=>n+1)
      return true
    } catch(err){setError(err.message);return false}
    finally{setBusy(false)}
  }
  const manager = ['owner','admin'].includes(data?.team.role), owner = data?.team.role==='owner'
  return <Layout title="Developer teams"><main className="max-w-5xl mx-auto p-5 py-10 space-y-5 text-sm text-slate-800">
    <Link href="/account/api" className="text-emerald-700">← Developer dashboard</Link>
    <h1 className="text-3xl font-bold">Teams &amp; organizations</h1>
    {error && <p role="alert" className="text-red-700">{error} <button onClick={()=>refresh(n=>n+1)}>Retry</button></p>}
    {!user ? !loading && <Link href="/auth/login?redirect=/account/teams">Sign in to manage teams</Link> : <>
    <div className={section}><h2 className="text-lg font-bold">Organizations</h2>
      <div className="flex flex-wrap gap-2">{index?.teams.map(t=><button key={t.id} aria-pressed={id===t.id} className={id===t.id?btn:field} onClick={()=>{setId(t.id);setData(null);setSecret('');refresh(n=>n+1)}}>{t.name}</button>)}</div>
      <Form label="Create organization" busy={busy} submit={p=>change('create',p)}><input name="name" aria-label="Organization name" placeholder="Organization name" required maxLength={80} className={field}/></Form>
      <p>The organization owner funds project keys from their API wallet.</p>
      {index?.invitations.map(i=><button key={i.id} className={btn} disabled={busy} onClick={()=>change('accept',{target:i.id})}>Join {i.name} as {i.role}</button>)}
    </div>
    {data && data.team.id===id && <>
      <div className={section}><h2 className="text-lg font-bold">{data.team.name} · {data.team.role}</h2>
        <p>Shared wallet · <strong>{data.available.toLocaleString()} credits available</strong> · Usage period {data.period} UTC</p>
      </div>
      <section className={section}><h2 className="text-lg font-bold">Projects &amp; spend</h2>
        <p>Monthly limits apply to all project keys together. Blank means unlimited. Zero pauses new spending. Member limits also apply.</p>
        {!!data.statement?.length && <details>
          <summary className="cursor-pointer font-semibold">Project statement · last 12 months</summary>
          <div className="max-h-64 overflow-auto">
            {data.statement.map(r => <p className="border-b py-2" key={[r.period,r.member,r.project].join('-')}>{r.period} · {data.projects.find(p => p.id === r.project)?.name} · Member #{r.member} · {r.spent} credits</p>)}
          </div>
          <a download="project-credits.csv" className="text-emerald-700 underline" href={'data:text/csv;charset=utf-8,' + encodeURIComponent(['Month,Project ID,Member ID,Credits', ...data.statement.map(r => [r.period,r.project,r.member,r.spent].join(','))].join('\r\n'))}>Export project CSV</a>
        </details>}
        {manager && <Form label="Create project" busy={busy} submit={p=>change('project',p)}><input name="name" required maxLength={80} aria-label="Project name" placeholder="Project name" className={field}/></Form>}
        {data.projects.map(p=><div key={p.id} className="border-t py-3 space-y-2"><strong>{p.name}</strong> · {p.spent} credits this month · {p.held || 0} reserved · {p.cap == null ? 'Unlimited' : Math.max(0,p.cap-p.spent-(p.held || 0)) + ' remaining'}
          {manager && <Form key={String(p.cap)} label="Save project budget" busy={busy} submit={v=>change('projectBudget',{target:p.id,cap:v.cap === '' ? null : Number(v.cap)})}>
            <input aria-label={'Monthly project credits for '+p.name} className={field} type="number" min="0" max="10000000" name="cap" defaultValue={p.cap??''} placeholder="Unlimited"/>
          </Form>}
          {data.team.role!=='viewer' && <Form label="Issue project key" busy={busy} submit={v=>change('key',{...v,target:p.id})}><input name="name" required maxLength={80} aria-label="Key name" placeholder="Key name" className={field}/></Form>}
          {data.keys.filter(k=>k.project===p.id).map(k=><div key={k.id} className="flex flex-wrap gap-2">{k.name} · {k.key_prefix} · Member #{k.member} · {k.revoked?'Revoked':k.blocked?'Blocked':'Active'}
            {!k.revoked && (manager || k.member===user.id) && <button disabled={busy} className="text-red-700" onClick={()=>window.confirm('Permanently revoke this key?') && change('revoke',{target:k.id})}>Revoke</button>}</div>)}
        </div>)}
        {secret && <div role="status" className="bg-amber-50 p-3 break-all"><strong>Copy your key now</strong><p><code>{secret}</code></p><button onClick={()=>setSecret('')}>Hide key</button></div>}
      </section>
      <section className={section}><h2 className="text-lg font-bold">Members &amp; monthly credit budgets</h2>
        {manager && <><Form label="Invite member" busy={busy} submit={p=>change('invite',p)}><input type="email" name="email" required placeholder="Verified account email" aria-label="Invite email" className={field}/><Role owner={owner}/></Form>
          <p>Invitees can accept on this page after signing in with their verified email. Invitations expire after seven days.</p>
          {data.invitations.map(i=><div key={i.id}>{i.email} · {i.role} · Pending { (owner || i.role!=='admin') && <button disabled={busy} onClick={()=>change('withdraw',{target:i.id})}>Withdraw</button>}</div>)}</>}
        {data.members.map(m=><div key={[m.id,m.role,m.cap].join('-')} className="border-t py-2 space-y-2"><strong>{m.name}</strong> · #{m.id} · {m.role} · {m.spent} / {m.cap??'unlimited'} credits
          {manager && m.role!=='owner' && (owner || m.role!=='admin') && <>
            <Form label="Save member" busy={busy} submit={p=>change('member',{role:p.role,cap:p.cap===''?null:Number(p.cap),target:m.id})}><Role owner={owner} value={m.role}/>
              <input type="number" min="0" max="10000000" name="cap" aria-label="Monthly credit budget" defaultValue={m.cap??''} placeholder="Unlimited" className={field}/></Form>
            <button disabled={busy} className="text-red-700" onClick={()=>window.confirm('Remove member and revoke their project keys?') && change('remove',{target:m.id})}>Remove member</button></>}
        </div>)}</section>
      <details className={section}><summary className="font-bold cursor-pointer">Activity &amp; security log</summary>
        {data.events.map((e,i)=><p key={i}>{new Date(e.at).toLocaleString()} · Member #{e.actor} · {e.action} · {e.detail}</p>)}</details>
    </>}</>}
  </main></Layout>
}
export async function getStaticProps({locale}) {
  return {props:{messages:getPageMessages(locale,[])}}
}
