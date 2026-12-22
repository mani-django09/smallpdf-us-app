import { useKoreanCopy } from '../lib/i18n'
import { useEffect, useState } from 'react'
import Image from 'next/image'
import { Eye, Link2, RotateCcw } from 'lucide-react'
import { useTranslations } from '../lib/i18n'
import { useLocalizedRouter } from '../lib/useLocalizedRouter'
import { readReceipt, releaseReceipt } from '../lib/conversionReceipt'
import { repeatConversion } from '../lib/repeatConversion'
import { shareLink, archiveList } from '../lib/outputActions'

const button = 'inline-flex min-h-10 items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-semibold hover:border-blue-500 hover:text-blue-700 disabled:opacity-50'
const input = 'block mt-1 w-full min-w-0 rounded-xl border border-slate-300 bg-white px-3 py-2 font-normal text-slate-900'

function Clock({ expires, hi }) {
  const ui = useKoreanCopy()
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [])
  const seconds = Math.max(0, Math.ceil((expires - now) / 1000))
  return <bdi className="tabular-nums">{seconds ? [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60].map(n => String(n).padStart(2, '0')).join(':') : hi ? 'समाप्त' : ui('Expired')}</bdi>
}

function Preview({ blob, name, hi }) {
  const ui = useKoreanCopy()
  const [view, setView] = useState(null)
  useEffect(() => {
    let url, cancelled = false
    async function load() {
      const header = new Uint8Array(await blob.slice(0, 12).arrayBuffer())
      const head = String.fromCharCode(...header)
      const type = head.startsWith('%PDF-') ? 'application/pdf' : head.startsWith('\xff\xd8\xff') ? 'image/jpeg'
        : head.startsWith('\x89PNG') ? 'image/png' : head.endsWith('WEBP') ? 'image/webp' : ''
      let text
      if (head.startsWith('PK')) text = await archiveList(blob, /\.(?:docx|xlsx|pptx)$/i.test(name))
      else if (/\.txt$/i.test(name)) text = await blob.slice(0, 8192).text()
      if (cancelled) return
      if (type) url = URL.createObjectURL(blob.slice(0, blob.size, type))
      setView({ url, type, text })
    }
    load().catch(() => { if (!cancelled) setView({}) })
    return () => { cancelled = true; if (url) URL.revokeObjectURL(url) }
  }, [blob, name])
  if (!view) return null
  if (view.type === 'application/pdf') return <iframe title={name} className="h-80 w-full rounded-lg" src={view.url} />
  if (view.url) return <Image unoptimized src={view.url} width={640} height={400} className="mx-auto h-auto max-h-72 w-auto max-w-full rounded-lg object-contain" alt={name} />
  return view.text ? <pre className="max-h-60 overflow-auto whitespace-pre-wrap break-all text-start">{view.text}</pre>
    : <p>{hi ? 'इस फ़ॉर्मैट का प्रीव्यू उपलब्ध नहीं है।' : ui('Preview unavailable for this format.')}</p>
}

export default function OutputPanel({ local, output, prepare, busy, current, blob, name, original }) {
  const ui = useKoreanCopy()
  const { locale } = useTranslations()
  const hi = locale === 'hi'
  const router = useLocalizedRouter()
  const [receipt, setReceipt] = useState(null)
  const [show, setShow] = useState(false)
  const [sharing, setSharing] = useState(false)
  const [link, setLink] = useState(null)
  const [status, setStatus] = useState('')
  const [working, setWorking] = useState(false)
  const sourceName = (current === 'ocr-pdf' && name) || output.original || name || blob?.name || current
  const ocrName = current === 'ocr-pdf' ? name : null
  useEffect(() => {
    setLink(null)
    setSharing(false)
    setShow(false)
    setStatus('')
  }, [current, ocrName])
  const filename = output.filename(sourceName)
  const timing = receipt?.timing
  const measured = Number.isFinite(timing?.processingMs)
  const disabled = busy || working
  const remote = Boolean(prepare)
  useEffect(() => {
    let active = true
    if (remote) readReceipt().then(data => {
      if (!active) return
      releaseReceipt(data)
      setReceipt(data)
    })
    return () => { active = false }
  }, [current, remote])
  async function run(action) {
    setWorking(true)
    setStatus('')
    try { setStatus(await action()) }
    catch (error) {
      if (error.code === 'DAILY_LIMIT_REACHED' && current === 'ocr-pdf') {
        setStatus(hi ? 'आज की मुफ़्त OCR सीमा पूरी हो गई है। आप मौजूदा फ़ाइल फिर से डाउनलोड कर सकते हैं।' : 'Free OCR is limited to once a day. You can still download this result again.')
      } else if (error.status === 429) {
        setStatus(hi ? 'कन्वर्ज़न की सीमा पूरी हो गई है। बाद में कोशिश करें।' : 'Conversion limit reached. Please try again later.')
      } else setStatus(hi ? 'काम पूरा नहीं हुआ। दोबारा कोशिश करें।' : 'Could not complete that action. Please retry.')
    }
    finally { setWorking(false) }
  }
  function preview() {
    setShow(!show || !blob)
    if (!blob) prepare?.()
  }
  function upload(event) {
    event.preventDefault()
    const password = new FormData(event.currentTarget).get('password')
    run(async () => {
      setLink(await shareLink(blob, filename, password))
      return hi ? 'पासवर्ड अलग से भेजें।' : 'Send the password separately.'
    })
  }
  return <div data-clarity-mask="true" className="mb-4 space-y-3 text-sm last:mb-0">
    {local && <div className="flex flex-wrap justify-between gap-2 text-xs font-medium text-slate-600">
      <span>{hi ? 'कन्वर्ज़न समय' : ui('Conversion time')} · {(local.elapsed / 1000).toFixed(2)} s</span>
      <span>{hi ? 'केवल इस टैब में उपलब्ध। रीलोड से पहले सेव करें।' : ui('Local file · save before closing or reloading this tab.')}</span>
    </div>}
    {receipt && <div className="flex flex-wrap justify-between gap-2 text-xs font-medium text-slate-600">
      <span>{measured ? (hi ? 'कन्वर्ज़न समय' : ui('Conversion time')) : (hi ? 'अपलोड सहित समय' : ui('Conversion incl. upload'))} · {((measured ? timing.processingMs : receipt.elapsed) / 1000).toFixed(2)} s</span>
      <span>{timing?.retained ? (hi ? 'फ़ाइल की शेष अवधि' : ui('File expires in')) : (hi ? 'अस्थायी फ़ाइल की अनुमानित अवधि' : ui('Estimated temporary file time left'))} · <Clock hi={hi} expires={receipt.at + (Number.isFinite(timing?.remainingMs) ? timing.remainingMs : 55 * 60000)} /></span>
    </div>}
    <label className="block text-start font-semibold">{hi ? 'फ़ाइल का नाम' : ui('File name')}
      <input dir="auto" className={input} maxLength={100} value={output.stem} placeholder={output.original || name || (hi ? 'मूल नाम रखें' : ui('Keep original name'))} onChange={e => output.setStem(e.target.value)} />
    </label>
    <div className="flex flex-wrap justify-center gap-2">
      <button type="button" className={button} disabled={disabled} onClick={preview}><Eye size={16}/>{show && blob ? (hi ? 'छिपाएँ' : ui('Hide preview')) : (hi ? 'प्रीव्यू' : ui('Preview'))}</button>
      <button type="button" className={button} disabled={disabled} onClick={() => { setSharing(!sharing || !blob); if (!blob) prepare?.() }}><Link2 size={16}/>{hi ? 'पासवर्ड लिंक' : ui('Password link')}</button>
      <button type="button" className={button} disabled={disabled} onClick={() => {
        if (local) return run(async () => {
          const ms = await local.rebuild()
          return ms == null ? '' : (hi ? 'फिर से कन्वर्ट किया' : 'Converted again') + ' · ' + (ms / 1000).toFixed(2) + ' s'
        })
        if (!receipt?.body) return router.push('/' + current + (original ? '/preview' : ''))
        run(async () => {
          const file = blob ? { name: sourceName } : await prepare()
          if (!file) throw Error(ui('Not ready'))
          const elapsed = await repeatConversion(receipt, output.filename(file.name))
          return (hi ? 'फिर से कन्वर्ट किया' : 'Converted again') + ' · ' + (elapsed / 1000).toFixed(2) + ' s'
        })
      }}><RotateCcw size={16}/>{local || receipt?.body ? (hi ? 'फिर से कन्वर्ट करें' : ui('Convert again')) : (hi ? 'फिर शुरू करें' : ui('Start again'))}</button>
    </div>
    {show && blob && <Preview blob={blob} name={sourceName} hi={hi}/>}
    {sharing && blob && (link ? <div>
      <label>{hi ? 'शेयर लिंक' : ui('Share link')} · <Clock hi={hi} expires={link.expires}/><input readOnly className={input} value={link.url} onFocus={e => e.target.select()} /></label>
      <button className={button} type="button" onClick={() => run(async () => { await navigator.clipboard.writeText(link.url); return hi ? 'कॉपी हो गया' : 'Copied' })}>{hi ? 'कॉपी करें' : ui('Copy link')}</button>
    </div> : blob.size > 25 * 1024 * 1024 ? <p>{hi ? 'शेयर सीमा २५ MB है।' : ui('Sharing is limited to 25 MB.')}</p> :
      <form className="space-y-2" onSubmit={upload}>
        <p>{hi ? 'सर्वर पर एक अलग कॉपी १ घंटे के लिए अपलोड होगी।' : ui('Uploads a separate copy to the server for one hour.')}</p>
        <input name="password" className={input} type="password" required autoComplete="new-password" minLength={10} maxLength={128} aria-label={hi ? 'पासवर्ड' : ui('Password')} placeholder={hi ? 'कम से कम १० अक्षर' : ui('At least 10 characters')} />
        <button type="submit" disabled={disabled} className={button}>{hi ? 'लिंक बनाएँ' : ui('Create link')}</button>
      </form>)}
    {(status || disabled) && <p role="status">{disabled ? (hi ? 'कृपया प्रतीक्षा करें…' : ui('Working…')) : status}</p>}
  </div>
}
