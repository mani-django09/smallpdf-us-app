import { useKoreanCopy } from '../lib/i18n'
import { useCallback, useEffect, useRef, useState } from 'react'
import { useAuth } from '../context/AuthContext'
import { getApiUrl } from '../lib/getApiUrl'
import { amount as formatAmount } from './ApiPlans'
import ApiSubscription from './ApiSubscription'

const button = 'rounded-lg bg-emerald-700 px-3 py-2 text-xs font-semibold text-white disabled:opacity-50'

const time = value => new Date(value).toLocaleString()

async function loadCheckout() {
  if (window.Razorpay) return
  await new Promise((resolve, reject) => {
    const script = document.createElement('script')
    script.src = 'https://checkout.razorpay.com/v1/checkout.js'
    script.onload = resolve
    script.onerror = () => reject(new Error('Could not load Razorpay.'))
    document.head.appendChild(script)
  })
}

export default function ApiBilling({ keys, revision, data, onData }) {
  const ui = useKoreanCopy()
  const { authFetch } = useAuth()
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')
  const sequence = useRef({ value: 0 })
  const request = useCallback(async (path = '', body, method = 'POST') => {
    const response = await authFetch(getApiUrl() + '/api/keys/billing' + path, body ? {
      method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    } : {})
    const result = await response.json().catch(() => null)
    if (!response.ok || !result) throw new Error(result?.error || 'Billing unavailable. Check your history before retrying.')
    return result
  }, [authFetch])

  const refresh = useCallback(async () => {
    const id = ++sequence.current.value
    try {
      const result = await request()
      if (id === sequence.current.value) { onData(result); setError('') }
    } catch (err) {
      if (id === sequence.current.value) { onData(null); setError(err.message) }
    }
  }, [request, onData])

  useEffect(() => {
    const counter = sequence.current
    refresh()
    const timer = setInterval(() => { if (!document.hidden) refresh() }, 15000)
    return () => { clearInterval(timer); counter.value++ }
  }, [refresh, revision])

  async function toggle(key, prepaid) {
    const mode = prepaid ? ui('prepaid credits') : ui('monthly calls')
    const question = ui('Switch {name} to {mode}? This applies to future requests.')
    if (!window.confirm(question.replace(/\{(name|mode)\}/g, (_, k) => k === 'name' ? key.name : mode))) return
    setBusy(true)
    setNotice('')
    try {
      await request('/keys/' + key.id, { prepaid }, 'PUT')
      await refresh()
    } catch (err) { setNotice(ui(err.message, 'Request failed')) }
    finally { setBusy(false) }
  }

  async function invoice(id) {
    try {
      const response = await authFetch(getApiUrl() + '/api/keys/billing/invoice/' + encodeURIComponent(id))
      if (!response.ok) throw new Error(ui('Invoice unavailable.'))
      const file = URL.createObjectURL(await response.blob())
      const link = document.createElement('a')
      link.href = file
      link.download = 'api-' + id + '.pdf'
      link.click()
      setTimeout(() => URL.revokeObjectURL(file), 30000)
    } catch (err) { setNotice(ui(err.message, 'Request failed')) }
  }

  async function buy(pack) {
    setBusy(true)
    setNotice('')
    try {
      if (pack.currency === 'USD') {
        const { checkoutUrl } = await request('/dodo-packs', { pack: pack.id, expectedAmount: pack.amount })
        window.location.assign(checkoutUrl)
        return
      }
      await loadCheckout()
      const order = await request('/orders', { pack: pack.id, expectedAmount: pack.amount })
      const checkout = new window.Razorpay({
        ...order, name: 'Developer API', description: pack.credits + ' prepaid credits',
        modal: { ondismiss: () => { setBusy(false); refresh() } },
        handler: async proof => {
          try {
            await request('/verify', proof)
            setNotice(ui('Payment verified. See your credit history below.'))
          } catch (err) { setNotice(ui(err.message, 'Request failed')) }
          finally { await refresh(); setBusy(false) }
        },
      })
      checkout.open()
    } catch (err) { setNotice(ui(err.message, 'Request failed')); setBusy(false) }
  }

  return <section id="billing" className="mb-6 scroll-mt-24 rounded-xl border bg-white p-5 text-sm text-gray-700 space-y-4">
    <div className="flex items-center justify-between gap-3">
      <h2 className="font-bold text-lg text-gray-900">{ui("Credits & billing")}</h2>
      <button className="text-emerald-700 font-semibold" onClick={refresh}>{ui("Refresh balance")}</button>
    </div>
    <p>{ui("Only live keys set to “Use credits” draw from this wallet. Buying credits leaves your monthly call allowance and key settings unchanged.")}</p>
    {error && <p role="alert" className="text-red-700">{ui(error, 'Request failed')}</p>}
    {data && <>
      <dl className="grid grid-cols-2 sm:grid-cols-4 rounded-xl bg-emerald-50 gap-4 p-4">
        {[['Available credits', data.available], ['Reserved', data.held], ['Balance', data.balance], ['Spent this month', data.spent]].map(([title, n]) =>
          <div key={title}><dt className="text-xs text-emerald-900">{ui(title)}</dt><dd className="text-xl font-bold tabular-nums">{n.toLocaleString()}</dd></div>)}
      </dl>
      {data.reserve > 0 && <p>{data.reserve.toLocaleString()} {ui("credits set aside for automatic top-ups.")}</p>}
      <p>{ui("Each live key starts with included monthly calls. Prepaid keys share this wallet and stop when funds run out. Only successful conversions are charged.")}</p>
      {keys.map(key => {
        const paid = data.prepaid.includes(key.id)
        return <div key={key.id} className="flex flex-wrap items-center justify-between gap-2 border-b pb-3">
          <div className="break-all"><strong>{key.name}</strong> <code className="text-xs">{key.key_prefix}</code> · {paid ? ui('Prepaid') : ui('Monthly plan')}</div>
          <button className="text-emerald-700 font-semibold disabled:opacity-50" disabled={busy} onClick={() => toggle(key, !paid)}>
            {paid ? ui('Use monthly plan') : ui('Use credits')}
          </button>
        </div>
      })}
      <details><summary className="cursor-pointer font-semibold">{ui("Rates per successful conversion")}</summary>
        <div className="grid sm:grid-cols-2 gap-x-6">{Object.entries(data.rates).map(([path, rate]) =>
          <div key={path} className="flex justify-between py-1"><code>{path}</code><span>{rate} {ui("credit")}{rate > 1 && ui('s')}</span></div>)}</div>
      </details>
      <h3 className="font-semibold">{ui("One-time credit packs ·")} {data.usdPacks ? ui('USD · Dodo Payments') : 'INR · Razorpay'}</h3>
      <p className="text-xs">{ui("No automatic renewal. Credits are added after payment confirmation. Check your balance and payment history before retrying.")}</p>
      <div className="grid gap-2 sm:grid-cols-3">{(data.usdPacks || data.packs).map(pack =>
        <div key={pack.id} className="rounded-lg border p-3 flex flex-wrap gap-2 items-center justify-between">
          <strong>{pack.credits.toLocaleString()} {ui("credits")}</strong>
          <button disabled={busy || data.checkout === 'off'} onClick={() => buy(pack)} className={button}>
            {data.checkout === 'off' ? ui('Preview') : data.checkout === 'test' ? ui('Test') : ui('Buy')} · {formatAmount(pack.amount, pack.currency)}
          </button>
        </div>)}</div>
      {data.checkout === 'off' && <p className="text-xs">{ui("Proposed prices. Checkout is disabled.")}</p>}
      {data.recurring && <ApiSubscription recurring={data.recurring} request={request} refresh={refresh}
        busy={busy} setBusy={setBusy} loadCheckout={loadCheckout} />}
      {notice && <p role="status">{ui(notice)}</p>}
      <details><summary className="cursor-pointer font-semibold">{ui("Credit history · latest 50")}</summary>
        {!data.ledger.length && <p>{ui("No credit activity yet.")}</p>}
        {data.ledger.map(row => <div key={row.ref} className="flex gap-3 justify-between border-b py-2">
          <div>{ui(row.kind)} {row.endpoint} {row.key_id && ui('· Key #') + row.key_id}
            <div className="text-xs text-gray-500 break-all">{time(row.created_at)} · {row.ref}</div></div>
          <strong>{row.delta > 0 && '+'}{row.delta}</strong>
        </div>)}
      </details>
      <details><summary className="cursor-pointer font-semibold">{ui("Payment history · latest 20 orders")}</summary>
        {!data.orders.length && <p>{ui("No orders yet.")}</p>}
        {data.orders.map(row => <div key={row.id} className="border-b py-2 break-all">
          {time(row.created_at)} · {formatAmount(row.amount, row.currency)} · {row.credits} {ui("credits ·")} {row.paid_at ? ui('Paid') : ui('Unconfirmed')}
          {row.refunded > 0 && <span> {ui("· Refunded")} {formatAmount(row.refunded, row.currency)} · {row.reversed} {ui("credits reversed")}</span>}
          <div className="text-xs">{row.pack} · {row.id} {row.payment_id}</div>
          {!!row.paid_at && <button className="text-emerald-700 font-semibold" onClick={() => invoice(row.id)}>{ui("Download PDF invoice")}</button>}
        </div>)}
      </details>
    </>}
  </section>
}
