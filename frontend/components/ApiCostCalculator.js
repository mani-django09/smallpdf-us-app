import { useKoreanCopy } from '../lib/i18n'
import { useState } from 'react'
import Link from 'next/link'
import { operations } from '../lib/playground'
import { amount } from './ApiPlans'

export default function ApiCostCalculator({ data }) {
  const ui = useKoreanCopy()
  const [counts, setCounts] = useState({})
  const rates = Object.entries(data.rates || {})
  if (!rates.length) return <p>{ui("Credit rates are currently unavailable.")}</p>
  const total = rates.reduce((sum, [path, rate]) => sum + rate * (counts[path] || 0), 0)
  const plan = data.plans.filter(p => p.available && p.period === 'monthly' && p.credits >= total)
    .sort((a, b) => a.amount - b.amount)[0]
  return <section className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-7">
    <h2 className="text-2xl font-bold tracking-tight">{ui("Monthly cost calculator")}</h2>
    <p className="mt-2 text-sm text-slate-600">{ui("Enter successful outputs per month for keys using credits. Count each batch output separately.")}</p>
    <div className="mt-6 grid items-start gap-6 lg:grid-cols-[2fr_1fr]">
      <div className="grid gap-x-6 gap-y-3 sm:grid-cols-2">
        {rates.map(([path, rate]) => {
          const title = operations.find(op => '/' + op.id === path)?.title || path
          return <label key={path} className="flex items-center justify-between gap-2 border-b border-slate-100 pb-3 text-sm font-medium">
            <span>{ui(title)}<span className="block text-xs font-normal text-slate-500"><code>{path}</code> · {rate} {ui("credit")}{rate === 1 ? '' : 's'} {ui("each")}</span></span>
            <input type="number" inputMode="numeric" min="0" max="999999999" placeholder="0" aria-label={title + ' monthly outputs'}
              className="w-28 rounded-lg border px-2 py-2 text-right tabular-nums"
              value={counts[path] ?? ''} onChange={e => {
                const value = e.target.value
                if (/^[0-9]{0,9}$/.test(value)) setCounts({ ...counts, [path]: value })
              }}/>
          </label>
        })}
      </div>
      <div className="rounded-xl bg-slate-900 p-5 text-sm text-slate-200">
        <div className="flex items-center justify-between">{ui("Monthly credits")} <button className="text-emerald-300 underline" onClick={() => setCounts({})}>{ui("Reset")}</button></div>
        <div aria-live="polite">
          <p className="my-3 text-4xl font-bold tabular-nums text-white">{total.toLocaleString('en-US')}</p>
          {!total ? <p>{ui("Enter a volume to compare monthly subscriptions.")}</p> : plan ?
            <p><strong className="capitalize text-emerald-300">{plan.tier}</strong> · {amount(plan.amount, data.currency)} {ui("/ month for")} {plan.credits.toLocaleString('en-US')} {ui("credits")}{data.checkout === 'test' ? ui(' (test price)') : ''}</p> :
            <p>{ui("No available monthly subscription covers this estimate. Check one-time packs.")}</p>}
        </div>
        <p className="my-4 text-xs leading-5 text-slate-300">{ui("Estimate excludes your existing balance, included calls and applicable taxes. New live keys use monthly calls until you select “Use credits”.")}</p>
        <Link href="/developers/console/#billing" className="font-semibold text-emerald-300">{ui("View billing options →")}</Link>
      </div>
    </div>
  </section>
}
