import Link from 'next/link'
import { useRouter } from 'next/router'
import { offerLink } from '../lib/apiProduct.mjs'
import { useState } from 'react'

export const amount = (n, currency = 'INR') => (currency === 'USD' ? '$' : '₹') + (n / 100).toLocaleString(currency === 'USD' ? 'en-US' : 'en-IN')
const button = 'rounded-lg bg-emerald-700 px-3 py-2 text-white font-semibold text-sm disabled:opacity-50'
export const describe = plan => [plan.tier, plan.period, amount(plan.amount, plan.currency), plan.credits.toLocaleString() + ' credits'].join(' · ')

export default function ApiPlans({ data, manage, busy }) {
  const { query } = useRouter()
  const offer = manage && typeof query.offer === 'string' ? query.offer : null
  const selected = data.plans.find(p => String(p.id) === offer)
  const [choice, setPeriod] = useState(null)
  const period = choice || selected?.period || data.subscription?.plan.period || 'monthly'
  const usd = data.currency === 'USD'
  const sub = data.subscription
  const yearly = period === 'yearly'
  return <div className="space-y-4 text-sm text-slate-700">
    {offer && !selected && <p role="status" className="rounded-xl bg-amber-50 p-3">That offer is unavailable for this account. Review the current API plans below.</p>}
    <p className="font-semibold">{usd ? "International · USD · Dodo Payments" : "India · INR · Razorpay"}</p>
    <div className="flex flex-wrap gap-3 items-center justify-between">
      <div className="inline-flex gap-1 p-1 rounded-xl bg-slate-100">
        {['monthly','yearly'].map(p => <button key={p} aria-pressed={period === p} onClick={() => setPeriod(p)}
          className={'rounded-lg px-4 py-2 font-semibold capitalize ' + (p === period ? 'bg-white text-emerald-800 shadow-sm' : '')}>{p}</button>)}
      </div>
      {data.checkout === 'test' && <strong className="text-amber-700">Test checkout</strong>}
    </div>
    {sub && <div className="rounded-xl bg-emerald-50 text-emerald-950 p-4 space-y-2">
      <p className="capitalize font-semibold">{describe(sub.plan)}</p>
      <p>{sub.status}{sub.periodEnd && ' · Cycle ends ' + new Date(sub.periodEnd).toLocaleDateString()} {sub.ending && ' · Renewal cancelled'}</p>
      {sub.next && <p>Scheduled for next cycle · {describe(sub.next)}</p>}
      <div className="flex gap-3 flex-wrap">
        {sub.status === 'created' && !sub.ending && <button className={button} disabled={busy || data.checkout === 'off'} onClick={() => manage('resume')}>Resume checkout</button>}
        <button disabled={busy} className="font-semibold underline" onClick={() => manage('sync')}>Sync status</button>
        {!sub.ending && !(usd && sub.status === 'created') && <button disabled={busy} className="font-semibold text-red-700" onClick={() => manage('cancel')}>{sub.status === 'active' ? 'Cancel renewal' : 'Cancel subscription'}</button>}
      </div>
    </div>}
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
      <div className="rounded-2xl border bg-white p-4 flex flex-col gap-3">
        <h3 className="font-bold text-slate-900">Free</h3>
        <div className="text-2xl font-bold">{amount(0, data.currency)}</div>
        <p>{(data.includedCalls ?? data.monthlyCalls?.free)?.toLocaleString()} included API calls per month. No paid subscription required. Existing higher allowances still apply.</p>
        <Link className="mt-auto font-semibold text-emerald-700" href={manage ? '#keys' : '/developers/console/#overview'}>{manage ? 'Manage keys' : 'Start free'} →</Link>
      </div>
      {data.plans.filter(p => p.period === period).map(plan => {
        const current = sub?.plan.tier === plan.tier && sub.plan.period === period
        const canChange = !sub || (!usd && sub.status === 'active' && !sub.next && !sub.ending && !current)
        const action = sub ? 'Switch next cycle' : 'Subscribe'
        return <div className={'rounded-2xl bg-white border p-4 flex flex-col gap-3 ' + (selected === plan ? 'ring-2 ring-emerald-600' : current ? 'border-emerald-500' : '')} key={plan.id}>
          {selected === plan && <span className="font-semibold text-emerald-800">Selected on pricing page</span>}
          <h3 className="capitalize font-bold text-slate-900">{plan.tier}</h3>
          <div><span className="text-2xl font-bold">{amount(plan.amount, plan.currency)}</span> / {yearly ? 'year' : 'month'}</div>
          <p><strong>{plan.credits.toLocaleString('en-IN')}</strong> credits per {yearly ? 'year' : 'month'}, issued together after payment.</p>
          {!manage ? <Link href={offerLink(plan.id)} className="mt-auto font-semibold text-emerald-700">{plan.available ? 'Choose plan' : 'Preview plan'} →</Link> :
            <button disabled={busy || !plan.available || !canChange} className={button + ' mt-auto'} onClick={() => manage(sub ? 'change' : 'create', plan)}>
              {current ? 'Current tier' : sub && usd ? 'End renewal to switch' : !plan.available ? 'Preview only' : action}
            </button>}
        </div>
      })}
    </div>
    <p className="text-xs leading-5">{usd ? 'Dodo bills in USD each cycle. Applicable taxes appear at checkout.' : 'Paid plans renew automatically for up to ' + (yearly ? '5 annual' : '60 monthly') + ' payments unless cancelled.'}
      Unused credits carry over. Choose “Use credits” on a key to spend them. Website membership stays separate.
      Preview prices are provisional. Plan changes depend on payment method support.</p>
  </div>
}
