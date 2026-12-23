import { useKoreanCopy } from '../lib/i18n'
import { useEffect, useState } from 'react'
import Link from 'next/link'
import { useAuth } from '../context/AuthContext'
import { getApiUrl } from '../lib/getApiUrl'

const field = 'w-full min-w-0 rounded-lg border border-slate-300 bg-white p-2 text-sm'
const samples = { customer:'Acme Studio', amount:'USD 250.00', date:'20 Dec 2026', number:'INV-1024', recipient:'Alex Chen', course:'Design systems' }
const json = { 'Content-Type':'application/json' }

export default function ApiTemplates({ keys, billing, onComplete }) {
  const ui = useKoreanCopy()
  const { authFetch } = useAuth()
  const [items,setItems] = useState([])
  const [id,setId] = useState('invoice')
  const [key,setKey] = useState('')
  const [values,setValues] = useState({})
  const [busy,setBusy] = useState(false)
  const [notice,setNotice] = useState('')
  const [refresh,setRefresh] = useState(0)
  const base = getApiUrl()+'/api/keys'
  useEffect(() => {
    const controller = new AbortController()
    authFetch(base+'/templates',{signal:controller.signal}).then(async res => {
      if (!res.ok) throw Error()
      const data = await res.json()
      if (!controller.signal.aborted) setItems(data.templates)
    }).catch(() => { if (!controller.signal.aborted) setNotice(ui('Could not load templates.')) })
    return () => controller.abort()
  },[authFetch,base,refresh, ui])
  const current = items.find(t => t.id === id)
  const selected = keys.find(k => String(k.id) === key)
  const denied = selected?.allowedOperations && !selected.allowedOperations.includes('templates/render')
  const sandbox = selected?.environment === 'sandbox'
  const prepaid = billing?.prepaid.includes(selected?.id)
  const cost = prepaid ? billing.rates['/templates/render'] : 0
  const data = Object.fromEntries((current?.fields || []).map(k => [k, Object.hasOwn(values,k) ? values[k] : Object.hasOwn(samples,k) ? samples[k] : '']))
  function select(value) { setValues({}); setId(value); setNotice('') }
  async function perform(action, form) {
    if (busy || (action === 'delete' && !confirm(ui('Delete this template? Requests using its ID will fail.')))) return
    setBusy(true)
    setNotice('')
    try {
      const render = action === 'render', remove = action === 'delete'
      const url = render ? '/playground/'+key+'/templates/render?expected_cost='+cost : '/templates'+(remove ? '/'+id : '')
      const res = await authFetch(base+url,{method:remove?'DELETE':'POST',headers:json,
        body:remove ? undefined : JSON.stringify(render ? {template_id:id,data} : Object.fromEntries(new FormData(form)))})
      if (!res.ok) return setNotice(ui((await res.json()).error || 'Request failed', 'Request failed'))
      if (render) {
        const a = document.createElement('a')
        a.href = URL.createObjectURL(await res.blob())
        a.download = 'document.pdf'
        a.click()
        setTimeout(()=>URL.revokeObjectURL(a.href),30000)
        setNotice(ui('PDF download started.'))
      } else {
        const saved = remove ? null : await res.json()
        setItems(old => saved ? [...old,saved] : old.filter(t=>t.id!==id))
        select(saved?.id || 'invoice')
        if (form) form.reset()
        setNotice(saved ? 'Template created.' : 'Template deleted.')
      }
    } catch { setNotice(ui('Request could not be confirmed. Check the library or request logs before retrying.')) }
    finally { setBusy(false); if (action==='render') onComplete() }
  }
  return <section id="templates" className="mb-6 min-w-0 rounded-xl border bg-white p-5 text-sm">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <h2 className="text-lg font-bold">{ui("PDF templates")}</h2>
      <Link className="font-semibold text-emerald-700" href="/developers/templates">{ui("Guide & examples ↗")}</Link>
    </div>
    <p className="my-2 text-slate-600">{ui("Choose a design and fill its fields. Preview text locally before generating a PDF.")}</p>
    <fieldset disabled={busy} className="grid min-w-0 gap-5 lg:grid-cols-2">
      <form className="min-w-0 space-y-3" onSubmit={e=>{e.preventDefault();perform('render')}}>
        <div className="flex gap-2">
          <select className={field} aria-label={ui("PDF template")} value={id} onChange={e=>select(e.target.value)}>
            {items.map(t=><option key={t.id} value={t.id}>{ui(t.title)}</option>)}
          </select>
          <button type="button" onClick={()=>{setNotice('');setRefresh(n=>n+1)}} className="text-emerald-700">{ui("Reload")}</button>
        </div>
        {current && <div className="break-all font-mono text-xs">template_id · {id}</div>}
        {Object.entries(data).map(([k,v])=><label className="block break-all" key={k}>{k}
          <input required pattern="[ -~]+" maxLength={240} className={field} value={v} onChange={e=>setValues({...values,[k]:e.target.value})}/>
        </label>)}
        <select className={field} aria-label={ui("Template API key")} value={key} required onChange={e=>setKey(e.target.value)}>
          <option value="">{ui("Choose an API key")}</option>
          {keys.map(k=><option key={k.id} value={k.id}>{k.name} · {ui(k.environment)}</option>)}
        </select>
        {denied && <p>{ui("This key needs Render PDF templates permission.")}</p>}
        <button disabled={!current || !selected || denied || !billing || !Number.isFinite(cost)} className="rounded-lg bg-emerald-700 px-4 py-2 font-semibold text-white disabled:opacity-50">{ui("Generate PDF")}</button>
        {selected && <span className="ml-2 text-xs">{sandbox ? ui('1 sandbox attempt') : prepaid ? cost+' credit' : ui('1 monthly call')}</span>}
      </form>
      <div className="min-w-0 rounded-xl bg-slate-100 p-4">
        <p className="mb-2 text-xs font-semibold uppercase tracking-widest text-slate-600">{ui("Text preview")}</p>
        {current && <article className="min-h-64 break-words bg-white p-5 shadow-sm">
          <div className="mb-5 h-1 w-10 bg-emerald-700"/>
          <h3 className="mb-4 border-b border-emerald-700 pb-4 text-xl font-bold">{ui(current.title)}</h3>
          <p className="whitespace-pre-wrap">{current.body.replace(/{{(\w+)}}/g,(_,k)=>data[k] || '{{'+k+'}}')}</p>
        </article>}
        {current && id.length===36 && <button onClick={()=>perform('delete')} className="mt-3 text-rose-700">{ui("Delete template")}</button>}
      </div>
    </fieldset>
    <details className="mt-4">
      <summary className="cursor-pointer font-semibold">{ui("Create a custom template")}</summary>
      <form className="mt-3 space-y-3" onSubmit={e=>{e.preventDefault();perform('save',e.currentTarget)}}>
        <p>{ui("One page, printable ASCII, up to 24 named fields. Save the layout only. Enter private values when generating the PDF.")}</p>
        <input required className={field} aria-label={ui("Template title")} name="title" maxLength={40} placeholder={ui("Order summary")}/>
        <textarea required rows={5} className={field} aria-label={ui("Template body")} name="body" maxLength={1500} placeholder={ui("Order for {{customer}}")}/>
        <button disabled={busy} className="rounded-lg bg-slate-900 px-4 py-2 text-white">{ui("Save template")}</button>
      </form>
    </details>
    {notice && <p className="mt-3 break-words" role="status">{ui(notice)}</p>}
  </section>
}
