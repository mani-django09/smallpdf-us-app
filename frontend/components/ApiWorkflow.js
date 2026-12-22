import { useKoreanCopy } from '../lib/i18n'
import { useEffect, useState } from 'react'
import { Layers, ArrowDown, ArrowUp, GripVertical, Trash2 } from 'lucide-react'
import { useAuth } from '../context/AuthContext'
import { getApiUrl } from '../lib/getApiUrl'
import { operations, optionsFor } from '../lib/playground'
import { Parameters } from './ApiPlayground'

const pdf = ['rotate','watermark-pdf','compress','ocr-pdf','pdf-to-text','pdf-to-excel','protect']
const image = ['resize-image','compress-image']
const starters = ['html-to-pdf','word-to-pdf',...pdf.slice(0,4),...image]
const endings = ['protect','pdf-to-text','pdf-to-excel']
const label = id => operations.find(op => op.id === id)?.title
const control = 'min-w-0 rounded-lg border bg-white p-2 text-sm'
const templates = [
  ['Publish a PDF', ['watermark-pdf','compress']],
  ['Searchable archive', ['ocr-pdf','compress']],
  ['Protect a report', ['word-to-pdf','watermark-pdf','protect']],
  ['Optimize images', ['resize-image','compress-image']],
]
function compatible(list) {
  if (list.length < 2 || !starters.includes(list[0])) return false
  const group = image.includes(list[0]) ? image : pdf
  return list.slice(1).every((op,i) => group.includes(op) && !endings.includes(list[i]))
}

export default function ApiWorkflow({ keys, billing, onComplete, receivers = [] }) {
  const ui = useKoreanCopy()
  const { authFetch } = useAuth()
  const [steps, setSteps] = useState(['watermark-pdf','compress'])
  const [key, setKey] = useState('')
  const [values, setValues] = useState({})
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')
  const [library, setLibrary] = useState([])
  const [name, setName] = useState('')
  const [current, setCurrent] = useState(null)
  const [revision, refresh] = useState(0)
  const [offline, setOffline] = useState(false)
  const [background, setBackground] = useState(false)
  const [receiver, setReceiver] = useState('')
  const base = getApiUrl() + '/api/keys'
  useEffect(() => {
    const controller = new AbortController()
    authFetch(base + '/workflows', { signal: controller.signal, cache: 'no-store' })
      .then(r => r.ok ? r.json() : Promise.reject())
      .then(data => { if (!controller.signal.aborted) { setLibrary(data.workflows); setOffline(false) } })
      .catch(() => { if (!controller.signal.aborted) setOffline(true) })
    return () => controller.abort()
  }, [authFetch, base, revision])
  const selected = keys.find(k => String(k.id) === key)
  const sandbox = selected?.environment === 'sandbox'
  const prepaid = billing?.prepaid.includes(selected?.id)
  const cost = prepaid ? steps.reduce((sum,s) => sum + billing.rates['/' + s],0) : 0
  const next = image.includes(steps[0]) ? image : pdf
  const addable = next.filter(s => !steps.includes(s))
  const denied = selected?.allowedOperations && steps.some(op => !selected.allowedOperations.includes(op))
  const options = Object.assign({}, ...steps.map(step => optionsFor(step, values)))
  delete options.password
  const matches = current && JSON.stringify(steps) === JSON.stringify(current.steps) &&
    JSON.stringify(options) === JSON.stringify(current.options)
  const endpoint = (matches ? '/workflows/' + current.id + '/run?revision=' + current.revision : '/workflows?steps=' + steps.join(',')) +
    (background ? '&async=true' + (sandbox ? '&sandbox_jobs=true' : '') +
      (receiver ? '&webhook=true' + (receiver === 'primary' ? '' : '&webhook_id=' + receiver) : '') : '')
  function load(item) {
    setCurrent(item.id ? item : null)
    setName(item.name || '')
    setSteps(item.steps)
    setValues(item.options || {})
    setNotice('')
    setReceiver('')
    setBackground(false)
  }
  async function save(action) {
    const remove = action === 'delete'
    if (remove && !confirm(ui('Delete this saved workflow? Clients using its URL will stop working.'))) return
    setBusy(true)
    try {
      const path = action === 'new' ? '' : '/' + current.id + (remove ? '?revision=' + current.revision : '')
      const r = await authFetch(base + '/workflows' + path, {
        method: remove ? 'DELETE' : action === 'new' ? 'POST' : 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: remove ? undefined : JSON.stringify({ name, steps, options, revision: current?.revision }),
      })
      if (!r.ok) {
        const error = await r.json().catch(() => ({}))
        return setNotice(ui(error.error || 'Could not change workflow. Refresh the library and try again.', 'Request failed'))
      }
      setCurrent(remove ? null : await r.json())
      refresh(n => n + 1)
      setNotice(remove ? 'Saved workflow removed. The steps remain in the editor.' : 'Workflow saved.')
    } catch { setNotice(ui('Could not confirm the change. Refresh the library.')) }
    finally { setBusy(false) }
  }
  function move(from, to, apply = false) {
    if (!Number.isInteger(from) || from < 0 || from >= steps.length || to < 0 || to >= steps.length || from === to) return false
    const list = [...steps]
    list.splice(to, 0, ...list.splice(from, 1))
    if (!compatible(list)) return false
    if (apply) { setSteps(list); setNotice('') }
    return true
  }
  function choose(index, step) {
    const list = [...steps.slice(0,index),step]
    if (!index) list.push(image.includes(step) ? image.find(s => s !== step) : step === 'compress' ? 'watermark-pdf' : 'compress')
    setSteps(list)
    setNotice('')
  }
  async function run(e) {
    e.preventDefault()
    if (!selected || denied || busy || !Number.isFinite(cost)) return
    const body = new FormData()
    body.append('file',e.currentTarget.elements.source.files[0])
    if (!matches) for (const [name,value] of Object.entries(options)) body.set(name,value)
    if (steps.includes('protect')) body.set('password', values.password)
    setBusy(true)
    setNotice('')
    try {
      const res = await authFetch(getApiUrl() + '/api/keys/playground/' + key + endpoint + '&expected_cost=' + cost, { method:'POST',body })
      if (!res.ok) {
        const err = await res.json()
        return setNotice((err.step ? ui('Step ') + err.step + ' · ' : '') + ui(err.error || 'Workflow failed', 'Request failed'))
      }
      if (res.status === 202) return setNotice('Queued · ' + (await res.json()).job_id)
      const a = document.createElement('a')
      a.href = URL.createObjectURL(await res.blob())
      a.download = /filename="([\w.-]+)"/.exec(res.headers.get('content-disposition'))?.[1] || 'workflow-result'
      a.click()
      setTimeout(() => URL.revokeObjectURL(a.href),30000)
      setNotice(ui('Download started') + ' · ' + (res.headers.get('X-Request-Id') || ui('Workflow complete')))
    } catch { setNotice(ui('Could not confirm completion. Check request logs before retrying.')) }
    finally { setBusy(false); onComplete() }
  }
  return <section id="workflows" className="mb-6 rounded-xl border bg-white p-5 text-sm">
    <h2 className="flex items-center gap-2 text-lg font-bold"><Layers size={18}/>{ui("Workflows")}</h2>
    <p className="mt-1 text-slate-600">{ui("Drag the handles or use the arrows to reorder compatible steps. Changing an operation resets later steps.")}</p>
    <fieldset disabled={busy} className="mt-4 min-w-0 space-y-3">
      <div className="flex flex-wrap gap-2">
        {templates.map(([title, list]) => <button key={title} className="rounded-full border px-3 py-1.5 text-xs font-semibold text-emerald-800 hover:bg-emerald-50"
          onClick={() => load({ steps: list, name: title })}>{ui(title)}</button>)}
      </div>
      <div className="flex flex-wrap gap-2">
        <select className={control+' w-full sm:w-64'} aria-label={ui("Saved workflows")} value={current?.id || ''}
          onChange={e => load(library.find(w => w.id === e.target.value) || { steps: templates[0][1] })}>
          <option value="">{ui("New workflow")}</option>
          {library.map(w => <option value={w.id} key={w.id}>{w.name} · v{w.revision}</option>)}
        </select>
        <button className="text-emerald-800 underline" onClick={() => refresh(n => n + 1)}>{ui("Refresh library")}</button>
      </div>
      {offline && <p className="text-amber-800">{ui("Saved workflows unavailable. You can still run the editor steps.")}</p>}
    </fieldset>
    <form onSubmit={run} onChange={() => setNotice('')}>
      <fieldset disabled={busy} className="mt-4 min-w-0 space-y-3">
        <select required aria-label={ui("Workflow key")} className={control+' w-full'} value={key} onChange={e=>setKey(e.target.value)}>
          <option value="">{ui("Choose an API key")}</option>
          {keys.map(k => <option key={k.id} value={k.id}>{k.name} · #{k.id} · {ui(k.environment || 'live')}</option>)}
        </select>
        {steps.map((step,i) => <div key={step} className="grid min-w-0 gap-3 rounded-xl border border-slate-200 bg-slate-50 p-3 sm:grid-cols-2"
          onDragOver={e=> { if (!busy && e.dataTransfer.types.includes('application/x-workflow-step')) e.preventDefault() }}
          onDrop={e=>{ e.preventDefault(); const index = e.dataTransfer.getData('application/x-workflow-step')
            if (!busy && index && !move(Number(index),i,true)) setNotice(ui('That order is not compatible with the input and output formats.')) }}>
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600 sm:col-span-2">
            <span draggable={!busy} title={ui("Drag to reorder")} className="cursor-grab" onDragStart={e=>e.dataTransfer.setData('application/x-workflow-step',String(i))}><GripVertical size={20}/></span>
            <span className="mr-auto font-semibold">{ui(label(step))}{billing?.rates?.['/'+step] ? ' · '+billing.rates['/'+step]+ui(' cr') : ''}</span>
            {[-1,1].map(delta => <button type="button" key={delta} disabled={!move(i,i+delta)} className="rounded border bg-white p-2 disabled:opacity-30"
              aria-label={'Move step '+(i+1)+(delta===1?' down':' up')} onClick={()=>move(i,i+delta,true)}>
              {delta===1?<ArrowDown size={15}/>:<ArrowUp size={15}/>}</button>)}
            {steps.length > 2 && <button type="button" className="rounded border bg-white p-2 text-rose-700" aria-label={'Remove step '+(i+1)}
              onClick={()=>setSteps(steps.filter((_,index)=>i!==index))}><Trash2 size={15}/></button>}
          </div>
          <label className="flex items-center gap-3 font-semibold">{i+1}
            <select aria-label={ui('Workflow step ') + (i+1)} value={step} className={control+' flex-1'} onChange={e=>choose(i,e.target.value)}>
              {(i ? next : starters).filter(op=>!steps.slice(0,i).includes(op)).map(op=><option key={op} value={op}>{ui(label(op))}</option>)}
            </select>
          </label>
          <div className="min-w-0"><Parameters id={step} values={values} change={(name,value)=>setValues(v=>({...v,[name]:value}))}/></div>
        </div>)}
        <div className="flex gap-4 font-semibold text-emerald-700">
          {steps.length < 5 && addable.length > 0 && !endings.includes(steps[steps.length-1]) && <button type="button" onClick={()=>choose(steps.length,addable[0])}>{ui("+ Add step")}</button>}
          {steps.length > 2 && <button type="button" onClick={()=>setSteps(steps.slice(0,-1))}>{ui("Remove last")}</button>}
        </div>
        <div className="space-y-2 border-t pt-4">
          <input className={control+' w-full'} aria-label={ui("Workflow name")} placeholder={ui("Workflow name")} value={name} maxLength={80} onChange={e=>setName(e.target.value)}/>
          <div className="flex flex-wrap items-center gap-3 font-semibold text-emerald-800">
            <button type="button" disabled={!name.trim()} className="disabled:opacity-40" onClick={()=>save('new')}>{current?ui('Save as copy'):ui('Save workflow')}</button>
            {current && <><button type="button" disabled={!name.trim()} onClick={()=>save('update')}>{ui("Update v")}{current.revision}</button>
              <button type="button" className="text-rose-700" onClick={()=>save('delete')}>{ui("Delete saved workflow")}</button></>}
          </div>
          <p className="text-xs text-slate-600">{ui("Saves steps and settings, including watermark text. Files, passwords, keys and webhook choices are excluded.")}</p>
        </div>
        <label className="flex gap-2"><input type="checkbox" checked={background} onChange={e=>setBackground(e.target.checked)}/>{ui("Queue workflow")}</label>
        {background && <select className={control+' w-full'} aria-label={ui("Workflow webhook")} value={receiver} onChange={e=>setReceiver(e.target.value)}>
          <option value="">{ui("No webhook")}</option><option value="primary">{ui("Default webhook")}</option>
          {receiver && receiver !== 'primary' && !receivers.some(h => h.id === receiver) && <option disabled value={receiver}>{ui("Receiver unavailable")}</option>}
          {receivers.map(h => <option value={h.id} key={h.id}>{h.name}</option>)}
        </select>}
        <code className="block break-all rounded-xl bg-slate-900 p-3 text-xs text-emerald-200">POST /api/v1{endpoint}</code>
        {denied && <p role="alert" className="text-rose-700">{ui("This key does not allow all selected steps.")}</p>}
        <input key={steps[0]} aria-label={ui("Workflow input")} type="file" name="source" required className="block w-full text-xs" accept={operations.find(op=>op.id===steps[0]).accept}/>
        <div className="flex flex-wrap items-center gap-3">
          <button disabled={!selected || denied || !billing || !Number.isFinite(cost)} className="rounded-lg bg-emerald-700 px-4 py-2 font-semibold text-white disabled:opacity-50">{busy ? ui('Processing…') : ui('Run workflow')}</button>
          {selected && billing && <span>{sandbox ? ui('Sandbox · 1 attempt') : prepaid ? cost+' credits on success' : ui('1 monthly call on success')}</span>}
        </div>
      </fieldset>
      {notice && <p role="status" className="mt-3 break-all">{notice.startsWith('Queued · ') ? ui('Queued') + notice.slice(6) : ui(notice)} {notice.startsWith('Queued') && <a href="#jobs" className="underline">{ui("View jobs")}</a>}</p>}
    </form>
  </section>
}
