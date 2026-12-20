import { useState } from 'react'
import { Layers } from 'lucide-react'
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

export default function ApiWorkflow({ keys, billing, onComplete }) {
  const { authFetch } = useAuth()
  const [steps, setSteps] = useState(['watermark-pdf','compress'])
  const [key, setKey] = useState('')
  const [values, setValues] = useState({})
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')
  const selected = keys.find(k => String(k.id) === key)
  const sandbox = selected?.environment === 'sandbox'
  const prepaid = billing?.prepaid.includes(selected?.id)
  const cost = prepaid ? steps.reduce((sum,s) => sum + billing.rates['/' + s],0) : 0
  const next = image.includes(steps[0]) ? image : pdf
  const addable = next.filter(s => !steps.includes(s))
  const endpoint = '/workflows?steps=' + steps.join(',')
  function choose(index, step) {
    const list = [...steps.slice(0,index),step]
    if (!index) list.push(image.includes(step) ? image.find(s => s !== step) : step === 'compress' ? 'watermark-pdf' : 'compress')
    setSteps(list)
    setNotice('')
  }
  async function run(e) {
    e.preventDefault()
    if (!selected || busy || !Number.isFinite(cost)) return
    const body = new FormData()
    body.append('file',e.currentTarget.elements.source.files[0])
    for (const step of steps) {
      for (const [name,value] of Object.entries(optionsFor(step,values))) body.set(name,value)
    }
    setBusy(true)
    setNotice('')
    try {
      const res = await authFetch(getApiUrl() + '/api/keys/playground/' + key + endpoint + '&expected_cost=' + cost, { method:'POST',body })
      if (!res.ok) {
        const err = await res.json()
        return setNotice((err.step ? 'Step ' + err.step + ' · ' : '') + (err.error || 'Workflow failed'))
      }
      const a = document.createElement('a')
      a.href = URL.createObjectURL(await res.blob())
      a.download = /filename="([\w.-]+)"/.exec(res.headers.get('content-disposition'))?.[1] || 'workflow-result'
      a.click()
      setTimeout(() => URL.revokeObjectURL(a.href),30000)
      setNotice('Download started · ' + (res.headers.get('X-Request-Id') || 'Workflow complete'))
    } catch { setNotice('Could not confirm completion. Check request logs before retrying.') }
    finally { setBusy(false); onComplete() }
  }
  return <section id="workflows" className="mb-6 rounded-xl border bg-white p-5 text-sm">
    <h2 className="flex items-center gap-2 text-lg font-bold"><Layers size={18}/>Workflows</h2>
    <p className="mt-1 text-slate-600">Upload once and run up to five steps. Changing a step resets the steps after it.</p>
    <form onSubmit={run} onChange={() => setNotice('')}>
      <fieldset disabled={busy} className="mt-4 min-w-0 space-y-3">
        <select required aria-label="Workflow key" className={control+' w-full'} value={key} onChange={e=>setKey(e.target.value)}>
          <option value="">Choose an API key</option>
          {keys.map(k => <option key={k.id} value={k.id}>{k.name} · #{k.id} · {k.environment || 'live'}</option>)}
        </select>
        {steps.map((step,i) => <div key={i} className="grid min-w-0 gap-3 rounded-xl bg-slate-50 p-3 sm:grid-cols-2">
          <label className="flex items-center gap-3 font-semibold">{i+1}
            <select aria-label={'Workflow step ' + (i+1)} value={step} className={control+' flex-1'} onChange={e=>choose(i,e.target.value)}>
              {(i ? next : starters).filter(op=>!steps.slice(0,i).includes(op)).map(op=><option key={op} value={op}>{label(op)}</option>)}
            </select>
          </label>
          <div className="min-w-0"><Parameters id={step} values={values} change={(name,value)=>setValues(v=>({...v,[name]:value}))}/></div>
        </div>)}
        <div className="flex gap-4 font-semibold text-emerald-700">
          {steps.length < 5 && addable.length > 0 && !endings.includes(steps[steps.length-1]) && <button type="button" onClick={()=>choose(steps.length,addable[0])}>+ Add step</button>}
          {steps.length > 2 && <button type="button" onClick={()=>setSteps(steps.slice(0,-1))}>Remove last</button>}
        </div>
        <code className="block break-all rounded-xl bg-slate-900 p-3 text-xs text-emerald-200">POST /api/v1{endpoint}</code>
        <input key={steps[0]} aria-label="Workflow input" type="file" name="source" required className="block w-full text-xs" accept={operations.find(op=>op.id===steps[0]).accept}/>
        <div className="flex flex-wrap items-center gap-3">
          <button disabled={!selected || !billing || !Number.isFinite(cost)} className="rounded-lg bg-emerald-700 px-4 py-2 font-semibold text-white disabled:opacity-50">{busy ? 'Processing…' : 'Run workflow'}</button>
          {selected && billing && <span>{sandbox ? 'Sandbox · 1 attempt' : prepaid ? cost+' credits on success' : '1 monthly call on success'}</span>}
        </div>
      </fieldset>
      {notice && <p role="status" className="mt-3 break-all">{notice}</p>}
    </form>
  </section>
}
