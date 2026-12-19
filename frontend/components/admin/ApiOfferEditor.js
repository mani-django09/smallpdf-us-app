import { useState } from 'react'
import { Badge, Card, fmtMoney, fmtNum } from './adminUi'
import { formatIST } from '../../lib/adminTime'

const field = 'mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2'
const money = amount => fmtMoney(amount / 100, 'INR')

function Offer({ plan, api, token, onUnauthorized, reload }) {
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  async function save(e) {
    e.preventDefault()
    const form = new FormData(e.currentTarget)
    const terms = {
      id: plan.id, amount: Math.round(Number(form.get('amount')) * 100), credits: Number(form.get('credits')),
      provider: form.get('provider').trim(), enabled: form.has('enabled'), reason: form.get('reason').trim(),
    }
    if (!window.confirm('Save ' + plan.tier + ' ' + plan.period + ' at ' + money(terms.amount) + ' for ' + terms.credits + ' credits as ' + (terms.enabled ? 'published' : 'preview') + '?')) return
    setSaving(true)
    setError('')
    try {
      const response = await fetch(api + '/api/admin/dash/developer/plans', {
        method: 'POST', headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
        body: JSON.stringify(terms),
      })
      if (response.status === 401) return onUnauthorized()
      const result = await response.json()
      if (!response.ok) throw new Error(result.error || 'Could not save plan')
      await reload()
    } catch (err) { setError(err.message) }
    finally { setSaving(false) }
  }
  return <details className="border-b py-4">
    <summary className="cursor-pointer">
      <strong className="capitalize">{plan.tier} · {plan.period}</strong> · {money(plan.amount)} · {fmtNum(plan.credits)} credits · {plan.subscribers} active{' '}
      <Badge tone={plan.enabled ? 'green' : 'slate'}>{plan.enabled ? 'Published' : 'Preview'}</Badge>
    </summary>
    <form className="grid gap-3 mt-4 sm:grid-cols-2" onSubmit={save}>
      <label>Price in INR<input name="amount" required min="1" max="1000000" step="0.01" className={field} type="number" defaultValue={plan.amount / 100} /></label>
      <label>Credits per payment<input name="credits" required min="1" max="10000000" className={field} type="number" defaultValue={plan.credits} /></label>
      <label>Razorpay plan ID<input name="provider" className={field} defaultValue={plan.provider || ''} placeholder="plan_…" /></label>
      <label>Reason for plan history<input name="reason" className={field} minLength={3} maxLength={250} required /></label>
      <label className="flex gap-2 items-center"><input name="enabled" type="checkbox" defaultChecked={!!plan.enabled} /> Publish for new purchases</label>
      <button disabled={saving} className="rounded-lg bg-blue-600 text-white py-2 font-semibold">Save plan</button>
      {error && <p role="alert" className="text-red-600 sm:col-span-2">{error}</p>}
    </form>
  </details>
}

export default function ApiOfferEditor({ data, ...props }) {
  return <>
    <Card title="API subscription plans" subtitle={'Checkout mode · ' + data.mode + '. Existing subscriptions keep their terms. Use a new Razorpay plan ID to publish changed prices or credits.'}>
      {data.rows.map(plan => <Offer key={plan.id} plan={plan} {...props} />)}
    </Card>
    <Card title="Plan history" subtitle="Latest 30 revisions · IST">
      {!data.history.length && <p>No plan revisions yet.</p>}
      {data.history.map(p => <div className="break-words py-3 border-b" key={p.id}>
        <strong>#{p.id} · {p.tier} {p.period}</strong> · {money(p.amount)} · {fmtNum(p.credits)} credits · {p.enabled ? 'Published' : 'Preview'}
        <p>{p.reason}</p><p className="text-xs text-slate-500">{formatIST(p.created_at)} · {p.actor} · {p.provider}</p>
      </div>)}
    </Card>
  </>
}
