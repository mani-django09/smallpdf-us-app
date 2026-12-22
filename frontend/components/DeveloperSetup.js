import { useKoreanCopy } from '../lib/i18n'
import { useEffect, useState } from 'react'
import Link from 'next/link'
import { Check, ArrowRight } from 'lucide-react'
import { useAuth } from '../context/AuthContext'
import { getApiUrl } from '../lib/getApiUrl'

// Use server history so a successful request from an SDK counts on every device.
export default function DeveloperSetup({ keys, revision, start, locked }) {
  const ui = useKoreanCopy()
  const { authFetch } = useAuth()
  const [history, setHistory] = useState(null)
  const [attempt, setAttempt] = useState(0)
  const test = keys.find(key => key.environment === 'sandbox')
  const live = keys.some(key => key.environment !== 'sandbox')
  useEffect(() => {
    const controller = new AbortController()
    async function load() {
      try {
        const response = await authFetch(getApiUrl() + '/api/keys/requests?status=200', {
          signal: controller.signal, cache: 'no-store',
        })
        if (!response.ok) throw new Error()
        const { rows, sandbox } = await response.json()
        if (!controller.signal.aborted) setHistory({ success: rows.length > 0, sandbox })
      } catch {
        if (!controller.signal.aborted) setHistory(false)
      }
    }
    load()
    return () => controller.abort()
  }, [authFetch, revision, attempt])

  const done = [keys.length > 0, !!history?.success, live]
  const step = done.indexOf(false)
  const action = !done[0] || (!done[1] && !test) ? 'Create sandbox key'
    : !done[1] ? 'Load sample PDF' : 'Create live key'
  return <div className="mb-5 rounded-2xl bg-slate-900 p-5 text-white sm:p-6">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <h2 className="text-lg font-semibold">{step === -1 ? ui('Ready for production') : ui('Set up your integration')}</h2>
      <Link href="/developers/docs/start" className="text-sm text-emerald-300 hover:underline">{ui("Quickstart guide ↗")}</Link>
    </div>
    <ol className="my-4 grid gap-3 text-sm sm:grid-cols-3">
      {['Get an API key', 'Successful conversion · 90 days', 'Enable live access'].map((label, index) =>
        <li key={label} className="flex items-center gap-2">
          <span className={'grid h-6 w-6 shrink-0 place-items-center rounded-full text-xs ' + (done[index] ? 'bg-emerald-300 text-slate-900' : 'border border-slate-500')}>
            {done[index] ? <Check size={15} aria-label={ui("Complete")}/> : index + 1}
          </span>{ui(label)}
        </li>)}
    </ol>
    <div className="flex flex-wrap items-center justify-between gap-3 border-t border-white/15 pt-4 text-sm">
      <div className="max-w-lg text-slate-300" aria-live="polite">
        {history === false ? <button onClick={() => setAttempt(n => n + 1)} className="underline">{ui("Could not verify conversions. Retry")}</button>
          : !history ? ui('Checking request history…')
          : step === -1 ? ui('Keep live keys on your server. Review the billing mode for each key before sending traffic.')
          : step === 2 ? ui('Live keys use monthly calls by default. You can switch individual keys to credits.')
          : ui('Try the 100 KB PDF sample in the sandbox. No live calls or credits used.')}
        {history?.sandbox && <div className="mt-1 text-xs text-emerald-300">{ui("Sandbox ·")} {history.sandbox.remaining}/{history.sandbox.limit} {ui("attempts left today · Resets at 00:00 UTC")}</div>}
      </div>
      {step === -1 ? <a className="font-semibold text-emerald-300" href="#billing">{ui("Review billing →")}</a>
        : locked ? <a className="text-emerald-300" href="#keys">{ui("Finish key setup →")}</a>
        : history && <button className="inline-flex items-center gap-2 rounded-lg bg-emerald-300 px-4 py-2 font-semibold text-slate-950 hover:bg-emerald-200"
            onClick={() => start(step === 1 ? test?.id : null, step !== 2)}>{action}<ArrowRight size={16}/></button>}
    </div>
  </div>
}
