import { useKoreanCopy } from '../lib/i18n'
import Link from 'next/link'
import { useState } from 'react'
import ApiPlans, { describe } from './ApiPlans'

const btn = 'rounded-lg bg-emerald-700 text-white font-semibold px-4 py-2 disabled:opacity-50'

function Preferences({ prefs, save, busy, alertsConfigured }) {
  const ui = useKoreanCopy()
  return <details className="mt-4">
    <summary className="font-semibold cursor-pointer">{ui("Low credit alerts & automatic top-up")}</summary>
    <form className="mt-3 space-y-3" onSubmit={e => {
      e.preventDefault()
      const form = new FormData(e.currentTarget)
      save({ threshold: Number(form.get('threshold')), reserve: Number(form.get('reserve')), step: Number(form.get('step')),
        notify: form.has('notify'), expectedReserve: prefs.reserve })
    }}>
      <p>{ui("Set aside existing wallet credits. When a debit brings spendable credits down to the threshold, the wallet releases a top-up from this reserve. It releases at least the selected amount if available, or enough to clear the threshold. A large batch still needs enough spendable credits up front.")}</p>
      <p className="font-medium">{ui("No additional card charge. Set the reserve to zero to release it all.")}</p>
      <div className="grid gap-3 sm:grid-cols-3">
        {[['threshold','Low balance threshold'],['reserve','Credits to keep in reserve'],['step','Credits per top-up']].map(([key,title]) =>
          <label key={key}>{ui(title)}<input type="number" min="0" max="10000000" required className="w-full border mt-1 rounded-lg p-2" name={key} defaultValue={prefs[key]} /></label>)}
      </div>
      <label className="flex items-center gap-2"><input type="checkbox" name="notify" defaultChecked={!!prefs.notify} />{ui("Email me when total credits reach the threshold")}</label>
      {!alertsConfigured && <p className="text-amber-800">{ui("Email delivery is currently unavailable. You can still save your preference.")}</p>}
      {prefs.last_release && <p>{ui("Last automatic top-up ·")} {prefs.released} {ui("credits ·")} {new Date(prefs.last_release).toLocaleString()}</p>}
      <button className={btn} disabled={busy}>{ui("Save credit settings")}</button>
    </form>
  </details>
}

export default function ApiSubscription({ recurring, request, refresh, busy, setBusy, loadCheckout }) {
  const ui = useKoreanCopy()
  const [note, setNote] = useState('')
  const sub = recurring.subscription
  async function save(values) {
    setBusy(true)
    try {
      await request('/preferences', values, 'PUT')
      await refresh()
      setNote('Credit settings saved.')
    } catch (err) { setNote(ui(err.message, 'Request failed')) }
    finally { setBusy(false) }
  }
  async function manage(action, plan) {
    const target = plan || sub?.plan
    const prompt = {
      change: ui('Schedule this plan for your next renewal? ') + describe(target, ui),
      create: ui('Start recurring payments? ') + describe(target, ui),
      cancel: sub?.status === 'active' ? ui('Stop renewal at the end of this cycle? Wallet credits will remain.') : ui('Cancel this subscription now?'),
    }
    if (prompt[action] && !window.confirm(prompt[action])) return
    setBusy(true)
    setNote('')
    try {
      if (recurring.currency !== 'USD' && (action === 'create' || action === 'resume')) await loadCheckout()
      const result = await request('/subscription', { action, id: plan?.id, subscriptionId: sub?.id || null })
      if (result.checkoutUrl) { window.location.assign(result.checkoutUrl); return }
      if (!result.subscription_id) {
        await refresh()
        setNote(action === 'change' ? 'Plan change scheduled.' : 'Subscription status updated.')
        setBusy(false)
        return
      }
      const done = async () => { await refresh(); setBusy(false) }
      const checkout = new window.Razorpay({
        ...result, name: 'SmallPDF.us Developer API', description: describe(target, ui),
        modal: { ondismiss: done },
        handler: async proof => {
          try {
            await request('/subscription/verify', proof)
            setNote('Checkout verified. Credits appear after Razorpay confirms the charge.')
          } catch (err) { setNote(ui(err.message, 'Request failed')) }
          finally { await done() }
        },
      })
      checkout.open()
    } catch (err) { setNote(ui(err.message, 'Request failed')); await refresh(); setBusy(false) }
  }
  const prefs = recurring.preferences
  return <div id="subscriptions" className="scroll-mt-24 border-y py-5">
    <div className="flex flex-wrap gap-2 items-center justify-between mb-3">
      <h3 className="font-bold text-lg">{ui("API subscriptions")}</h3>
      <Link href="/api-pricing" className="text-emerald-700 font-semibold">{ui("Pricing guide →")}</Link>
    </div>
    <ApiPlans data={recurring} manage={manage} busy={busy} />
    <Preferences key={[prefs.threshold,prefs.notify,prefs.reserve,prefs.step].join('-')} prefs={prefs} save={save} busy={busy} alertsConfigured={recurring.alertsConfigured} />
    {note && <p className="mt-3 font-medium" role="status">{ui(note)}</p>}
  </div>
}
