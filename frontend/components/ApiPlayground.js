import { useKoreanCopy } from '../lib/i18n'
import NextImage from 'next/image'
import { useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { Play, Download, Terminal, Loader2 } from 'lucide-react'
import { useAuth } from '../context/AuthContext'
import { getApiUrl } from '../lib/getApiUrl'
import { operations, optionsFor, fileExtension, outputName, example, languages, setup, laravelConfig } from '../lib/playground'

const input = 'mt-1 block w-full rounded-lg border border-gray-300 px-3 py-2 text-sm bg-white font-normal'
const size = bytes => bytes < 1024 ? bytes + ' B' : (bytes / 1024).toLocaleString(undefined, { maximumFractionDigits: 1 }) + ' KB'

export function Parameters({ id, values, change }) {
  const ui = useKoreanCopy()
  const select = (label, name, choices) => <label>{ui(label)}
    <select className={input} value={values[name] || choices[0]} onChange={e => change(name, e.target.value)}>
      {choices.map(c => <option key={c}>{c}</option>)}
    </select>
  </label>
  if (id === 'html-to-pdf') return select('Paper size', 'page_size', ['a4', 'letter'])
  const number = (label, name, min, max, fallback) => <label className="block">{ui(label)}
    <input type="number" min={min} max={max} placeholder={fallback} value={values[name] || ''}
      className={input} onChange={e => change(name, e.target.value)}/>
  </label>
  if (id === 'thumbnail') return <div className="grid grid-cols-2 gap-3">
    {number('Page', 'page', 1, 500, 1)}{number('Longest edge (px)', 'size', 32, 2048, 320)}
  </div>
  if (id === 'page-numbers') return <div className="space-y-3">
    {number('First number', 'start', 1, 999999, 1)}
    {select('Position', 'position', ['bottom-center', 'bottom-right', 'top-center', 'top-right'])}
  </div>
  if (id === 'convert-image') return <div className="space-y-3">
    {select('Output format', 'output_format', ['webp', 'jpg', 'png'])}
    {values.output_format !== 'png' && number('Quality', 'quality', 10, 100, 85)}
  </div>
  if (['extract-pages', 'delete-pages', 'reorder-pages'].includes(id)) return <label className="block">
    {id === 'reorder-pages' ? ui('New order · list every page once') : id === 'delete-pages' ? ui('Pages to delete · keep at least one') : ui('Pages to extract in order')}
    <input className={input} required maxLength={4096} placeholder="3,1-2" value={values.pages || ''}
      onChange={e => change('pages', e.target.value)}/>
  </label>
  if (id === 'ocr-pdf') return select('OCR language (English or English + Hindi)', 'language', ['eng', 'eng+hin'])
  if (id === 'resize-image') return <div className="grid grid-cols-2 gap-3">
    {['width', 'height'].map(name => <label className="capitalize" key={name}>{name} (px)
      <input type="number" min="1" max="8192" className={input} value={values[name] || ''}
        placeholder={name === 'width' && !values.height ? '800' : ui('Auto')} onChange={e => change(name, e.target.value)}/>
    </label>)}
    <p className="col-span-2 text-xs">{ui("Fits inside the box while preserving aspect ratio. Default width 800 px.")}</p>
  </div>
  if (id === 'watermark-pdf') return <div className="space-y-3">
    <label className="block">{ui("Watermark text")}<input className={input} maxLength={100} pattern="[ -~]+" placeholder={ui("CONFIDENTIAL")}
      value={values.text || ''} onChange={e => change('text', e.target.value)}/></label>
    <label className="block">{ui("Opacity (%)")}<input className={input} type="number" min="1" max="100" placeholder="25"
      value={values.opacity || ''} onChange={e => change('opacity', e.target.value)}/></label>
    <p className="text-xs">{ui("Use printable ASCII. Code samples always show CONFIDENTIAL.")}</p>
  </div>
  if (id === 'rotate') return select('Angle (degrees)', 'angle', ['90', '180', '270'])
  if (['pdf-to-jpg', 'pdf-to-png'].includes(id)) return select('Image quality', 'quality', ['standard', 'high', 'maximum'])
  if (id === 'protect') return <label>{ui("PDF password")}
    <input required type="password" autoComplete="new-password" className={input} value={values.password || ''}
      onChange={e => change('password', e.target.value)} />
  </label>
  if (id === 'split') return <label>{ui("Pages (optional)")}
    <input className={input} value={values.pages || ''} placeholder={ui("1,3,5-7 or leave blank for ZIP")}
      onChange={e => change('pages', e.target.value)} />
  </label>
  if (id.startsWith('compress')) return <div className="grid grid-cols-2 gap-3">
    {values.target_kb && <label className="col-span-2 flex items-center gap-2">
      <input type="checkbox" checked={values.target_mode === 'strict'} onChange={e => change('target_mode', e.target.checked ? 'strict' : '')}/>
      {ui("Strict limit · return an error if the file is too large")}
    </label>}
    <label>{ui("Target KB (optional)")}
      <input type="number" min="5" max="500000" placeholder="5–500000" className={input}
        value={values.target_kb || ''} onChange={e => change('target_kb', e.target.value)} />
    </label>
    {id === 'compress-image' && !values.target_kb && <label>{ui("Quality (10–95)")}
      <input type="number" min="10" max="95" className={input} placeholder="75"
        value={values.quality || ''} onChange={e => change('quality', e.target.value)} />
    </label>}
  </div>
  return null
}

function Snippet({ op, options, files, suffix }) {
  const ui = useKoreanCopy()
  const [language, setLanguage] = useState('cURL')
  const [notice, setNotice] = useState('')
  const code = example(op, options, files, suffix ? 'cURL' : language, suffix)
  useEffect(() => setNotice(''), [code])
  async function copy() {
    try { await navigator.clipboard.writeText(code); setNotice(ui('Copied')) }
    catch { setNotice(ui('Select the code to copy')) }
  }
  return <div className="min-w-0 overflow-hidden rounded-xl bg-slate-950 text-white">
    <div className="flex flex-wrap items-center gap-1 px-3 py-2 border-b border-slate-700 text-xs">
      {suffix ? <span>{ui("cURL · Async submission")}</span> : languages.map(lang => <button key={lang} aria-pressed={lang === language}
        onClick={() => setLanguage(lang)} className={'rounded-md px-2 py-2 ' + (lang === language ? 'bg-slate-700 text-white' : 'text-slate-300')}>{lang}</button>)}
      <button onClick={copy} className="ml-auto text-emerald-300 p-1">{ui(notice) || ui('Copy code')}</button>
    </div>
    <pre className="p-4 text-xs leading-6 overflow-auto max-h-72"><code>{code}</code></pre>
    <p className="border-t border-slate-700 text-slate-300 px-4 py-3 text-xs leading-5">
      {ui("Set SMALLPDF_API_KEY")}{op.id === 'protect' && ui(' and PDF_PASSWORD')} {ui("on your server. Replace the sample file paths.")}
        {' '}{suffix ? ui('Use the returned status_url with the same key.') : ui(setup[language])}
        {language.endsWith(' SDK') && <Link className="ml-1 text-emerald-300 underline" href="/developers#sdks">{ui("SDK downloads")}</Link>}
    </p>
      {!suffix && language === 'Laravel' && <pre className="px-4 pb-4 text-xs overflow-auto"><code>{laravelConfig}</code></pre>}
  </div>
}

function Response({ result }) {
  const ui = useKoreanCopy()
  return <div aria-live="polite" className="rounded-xl border border-gray-200 p-4 text-sm">
    <div className="flex justify-between items-center">
      <h3 className="font-bold">{ui("Response")}</h3>
      {result && <span className={result.error ? 'text-rose-700' : 'text-emerald-700'}>
        {result.status ? 'HTTP ' + result.status + ' · ' : ''}{result.ms} ms
      </span>}
    </div>
    {result?.requestId && <p className="mt-2 break-all text-xs">{ui("Request ID ·")} <code>{result.requestId}</code></p>}
    {!result ? <p className="text-gray-500 mt-2">{ui("Run a request to see the result here.")}</p> :
      result.error ? <p role="alert" className="mt-2 break-words text-rose-700">{ui(result.error, 'Request failed')}</p> :
      result.job ? <div className="mt-2 break-all">{ui("Job accepted ·")} {result.job}<a className="block text-emerald-700 underline" href="#jobs">{ui("View status and download")}</a></div> :
      <div className="mt-3 space-y-2">
        <p>{size(result.input)} → {size(result.bytes)} · {result.charge}</p>
        {result.preview && <NextImage unoptimized width={0} height={0} src={result.url} alt={ui("Converted preview")} className="w-auto h-auto max-h-64 max-w-full rounded-lg border object-contain"/>}
        {result.info && <div className="rounded-lg bg-slate-50 p-3 text-slate-800">
          <p className="font-semibold">{result.info.page_count} {ui("pages ·")} {size(result.info.size_bytes)}</p>
          <dl className="mt-2 space-y-1 break-words">
            {['title', 'author', 'subject', 'producer'].map(field => <div key={field}>
              <dt className="inline font-semibold capitalize">{field} </dt>
              <dd className="inline">{result.info[field] || '—'}</dd>
            </div>)}
          </dl>
        </div>}
        {result.target && <p>{result.target === 'true' ? ui('Size target reached') : ui('Size target missed')}</p>}
        <a href={result.url} download={result.name} className="inline-flex gap-2 items-center font-semibold text-emerald-700">
          <Download size={16} /> {ui("Download")} {result.name}
        </a>
      </div>}
  </div>
}

export default function ApiPlayground({ billing, keys, onComplete, retry, clearRetry, demo, initialKey, receivers = [] }) {
  const ui = useKoreanCopy()
  const { authFetch } = useAuth()
  const [op, setOp] = useState(operations.find(o => '/' + o.id === retry?.endpoint) || operations[0])
  const [keyId, setKeyId] = useState(String(retry?.key_id || initialKey || ''))
  const failed = retry?.items.filter(item => item.status === 'failed')
  const [batch, setBatch] = useState(Boolean(retry))
  const [groups, setGroups] = useState(failed?.map(item => item.inputs).join(',') || '')
  const [files, setFiles] = useState([])
  const [values, setValues] = useState(demo ? { target_kb: '100' } : {})
  const [sampleLoading, setSampleLoading] = useState(Boolean(demo))
  const [sampleAttempt, setSampleAttempt] = useState(0)
  const [error, setError] = useState('')
  const [result, setResult] = useState(null)
  const [busy, setBusy] = useState(false)
  const [background, setBackground] = useState(false)
  const [notify, setNotify] = useState(false)
  const [receiver, setReceiver] = useState('')
  useEffect(() => {
    if (!demo && !sampleAttempt) return
    const controller = new AbortController()
    setSampleLoading(true)
    setError('')
    setResult(null)
    setFiles([])
    setOp(operations.find(item => item.id === 'compress'))
    setValues({ target_kb: '100' })
    setBatch(false)
    setBackground(false)
    setNotify(false)
    fetch('/demos/input.pdf', { signal: controller.signal })
      .then(async response => {
        if (!response.ok) throw new Error()
        const blob = await response.blob()
        if (!controller.signal.aborted) setFiles([new File([blob], 'input.pdf', { type: 'application/pdf' })])
      })
      .catch(() => { if (!controller.signal.aborted) setError(ui('Sample could not load. Try again or select your own PDF.')) })
      .finally(() => { if (!controller.signal.aborted) setSampleLoading(false) })
    return () => controller.abort()
  }, [demo, sampleAttempt, ui])
  const [advanced, setAdvanced] = useState(Boolean(retry))
  const [history, setHistory] = useState([])
  const endpoint = batch ? 'batches/' + op.id : op.id
  const request = useRef(null)
  // Never silently switch a removed sandbox key to a billable key.
  const selected = keys.find(k => String(k.id) === keyId) || (!keyId && !retry && keys[0])
  useEffect(() => {
    if (!keyId && selected) setKeyId(String(selected.id))
  }, [keyId, selected])
  const sandbox = selected?.environment === 'sandbox'
  const denied = selected?.allowedOperations && !selected.allowedOperations.includes(op.id)
  const suffix = background || batch ? '?async=true' + (sandbox ? '&sandbox_jobs=true' : '') +
    (notify ? '&webhook=true' + (receiver ? '&webhook_id=' + receiver : '') : '') + (retry ? '&retry_of=' + retry.batch_id : '') : ''
  const rate = !sandbox && billing?.prepaid.includes(selected?.id) ? billing.rates['/' + op.id] : 0
  const options = optionsFor(op.id, values)
  if (batch && op.multi && groups) options.groups = groups.replace(/\s/g, '')
  const bytes = files.reduce((sum, f) => sum + f.size, 0)
  useEffect(() => () => request.current?.abort(), [])
  useEffect(() => () => { if (result?.url) URL.revokeObjectURL(result.url) }, [result])

  function pick(list) {
    const next = Array.from(list)
    const invalid = next.length > 100 || next.some(f => !fileExtension(op, f) || !f.size || f.size > 100 * 1024 * 1024)
    setError(invalid ? 'Choose up to 100 non-empty files matching ' + op.accept + ', max 100 MB each.' : '')
    setFiles(invalid ? [] : next)
  }

  async function run(e) {
    e.preventDefault()
    if (!selected || denied || busy || !files.length) return
    if (sandbox && (files.length > 3 || files.some(f => f.size > 2 * 1024 ** 2))) return setError(ui('Sandbox accepts up to 3 files of 2 MiB each.'))
    if (batch && bytes > 100 * 1024 ** 2) return setError(ui('Choose up to 100 MiB in total.'))
    if (batch && op.multi && (groups || op.id === 'merge')) {
      const sizes = (options.groups || '').split(',').map(Number)
      if (sizes.some(n => !Number.isInteger(n) || n < (op.id === 'merge' ? 2 : 1)) || sizes.reduce((a,b) => a+b, 0) !== files.length) {
        return setError(ui('Group sizes must add up to the number of selected files. Each merge needs at least two PDFs.'))
      }
    }
    if (options.pages && !/^[1-9]\d{0,5}(-[1-9]\d{0,5})?(,[1-9]\d{0,5}(-[1-9]\d{0,5})?)*$/.test(options.pages)) {
      setError(ui('Use page numbers and ranges like 1,3,5-7.'))
      return
    }
    const form = new FormData()
    files.forEach(f => form.append(op.multi || batch ? 'files' : 'file', f))
    Object.entries(options).forEach(([key, value]) => form.append(key, value))
    const controller = new AbortController()
    request.current = controller
    setBusy(true)
    setResult(null)
    setError('')
    const start = performance.now()
    const ms = () => Math.round(performance.now() - start)
    try {
      const expected = (suffix ? '&' : '?') + 'expected_cost=' + rate
      const response = await authFetch(getApiUrl() + '/api/keys/playground/' + selected.id + '/' + endpoint + suffix + expected,
        { method: 'POST', body: form, signal: controller.signal })
      const status = response.status
      const requestId = response.headers.get("X-Request-Id")
      const headers = ['content-type', 'x-api-billing', 'x-credit-cost', 'x-credits-available',
        'x-ratelimit-remaining', 'retry-after', 'x-target-reached', 'x-min-size-kb']
        .filter(h => response.headers.has(h)).map(h => [h, response.headers.get(h)])
      setHistory(items => [{ endpoint, status, requestId, headers, sandbox, time: new Date().toLocaleTimeString() }, ...items].slice(0, 10))
      if (!response.ok) {
        const body = await response.json().catch(() => ({}))
        setResult({ status, requestId: requestId || body.request_id, ms: ms(), error: [body.code, body.error || response.statusText || 'Request failed'].filter(Boolean).join(' · ') })
        return
      }
      if (status === 202) {
        const job = await response.json()
        setResult({ status, requestId, ms: ms(), job: job.batch_id || job.job_id })
        return
      }
      const blob = await response.blob()
      const mime = blob.type.split(';')[0]
      const supported = [...(op.id === 'pdf-info' ? ['application/json'] : []), 'application/pdf', 'application/zip', 'text/plain', 'image/jpeg', 'image/png', 'image/webp',
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document']
      if (!blob.size || !supported.includes(mime)) {
        setResult({ status, requestId, ms: ms(), error: 'Unexpected response. No downloadable file received.' })
        return
      }
      const info = op.id === 'pdf-info' && mime === 'application/json' ? JSON.parse(await blob.text()) : null
      if (!controller.signal.aborted) setResult({ status, requestId, ms: ms(), url: URL.createObjectURL(blob),
        info, preview: ['thumbnail', 'convert-image'].includes(op.id) && mime.startsWith('image/'),
        bytes: blob.size, input: bytes, charge: sandbox ? 'Sandbox · No charge' : rate ? rate + (rate === 1 ? " credit" : " credits") : "1 monthly call", target: response.headers.get('X-Target-Reached'),
        name: outputName(op.id, options, blob.type) })
    } catch {
      setResult({ ms: ms(), error: controller.signal.aborted ? 'Stopped waiting. A completed conversion may still count.' : 'Connection failed. Check your usage before retrying.' })
    } finally {
      request.current = null
      setBusy(false)
      onComplete()
    }
  }

  return <section id="playground" className="scroll-mt-24 mb-8 bg-white rounded-2xl border border-gray-200 p-4 sm:p-6 text-gray-900">
    <h2 className="font-bold text-lg flex items-center gap-2"><Terminal size={19} /> {ui("API playground")}</h2>
    <div className="grid gap-6 lg:grid-cols-2 mt-4">
      <form className="min-w-0" onSubmit={run} onChange={() => { setResult(null); setError('') }}>
        <fieldset disabled={busy || sampleLoading} className="min-w-0 space-y-4 text-sm font-medium">
          {!retry && <button type="button" className="text-emerald-700 underline" onClick={() => setSampleAttempt(n => n + 1)}>
            {sampleLoading ? ui('Loading sample…') : ui('Use the 100 KB PDF demo')}
          </button>}
          <label className="block">{ui("Endpoint")}
            <select className={input} disabled={!!retry} value={op.id} onChange={e => {
              setGroups('')
              setOp(operations.find(item => item.id === e.target.value))
              setValues({})
              setFiles([])
            }}>
              {operations.map(item => <option key={item.id} value={item.id}>{ui(item.title)}</option>)}
            </select>
          </label>
          <div className="flex gap-2 font-mono text-xs"><strong className="text-emerald-700">POST</strong> /api/v1/{endpoint}</div>
          {keys.length ? <label className="block">{ui("API key")}
            <select className={input} disabled={!!retry} value={selected?.id || ''} onChange={e => {
              setKeyId(e.target.value)
              setAdvanced(false)
              if (sandbox) { setBackground(false); setBatch(false); setNotify(false); setFiles([]); setGroups('') }
              if (keys.find(k => String(k.id) === e.target.value)?.environment === 'sandbox') {
                if (batch) setFiles([])
                setBatch(false); setBackground(false); setNotify(false); setGroups('')
              }
            }}>
              {!selected && <option disabled value="">{ui("Select an active key")}</option>}
              {keys.map(k => <option key={k.id} value={k.id}>{k.name} · #{k.id} · {k.environment === 'sandbox' ? ui('Sandbox') : ui('Live')}</option>)}
            </select>
          </label> : <a className="block text-emerald-700 underline" href="#keys">{ui("Create an API key to run requests")}</a>}
          {denied && <p role="alert" className="text-rose-700">{ui("This key cannot run")} {ui(op.title)}{ui(". Select another operation or edit")} <a href="#keys" className="underline">{ui("key permissions")}</a>.</p>}
          {sandbox && <div className="rounded-lg bg-indigo-50 p-3 text-sm text-indigo-900">
            {ui("10 attempts per UTC day · Up to 3 files of 2 MiB each")}
            {!retry && <label className="mt-2 flex gap-2"><input type="checkbox" checked={advanced} onChange={e => {
              setAdvanced(e.target.checked)
              if (batch) setFiles([])
              setBatch(false); setBackground(false); setNotify(false); setGroups('')
            }}/>{ui("Enable sandbox jobs")}</label>}
          </div>}
          {retry ? <div className="rounded-lg p-3 bg-amber-50 text-sm">
            {ui("Re-upload failed items in order (")}{failed.map(i => i.index).join(', ')}{ui(") and check conversion settings.")}
            {!selected && ui(' Original API key unavailable.')}
            <button type="button" className="block underline mt-2" onClick={clearRetry}>{ui("Exit retry")}</button>
          </div> : (!sandbox || advanced) && <label className="flex gap-2 items-center"><input type="checkbox" checked={batch}
            onChange={e => { setBatch(e.target.checked); setFiles([]); setGroups('') }} />{ui("Batch conversion")}</label>}
          {batch && !sandbox && <p className="text-xs text-gray-600">{ui("Up to 100 files · 100 MiB total")}</p>}
          <label className="block">{ui("Input")} {op.multi || batch ? 'files' : 'file'} · {op.accept}
            <input key={op.id + batch} type="file" multiple={op.multi || batch} accept={op.accept} required={!files.length}
              className="block w-full mt-2 p-3 rounded-xl border border-dashed border-gray-300 text-xs file:mr-2 file:border-0 file:bg-emerald-50 file:text-emerald-800 file:p-2"
              onChange={e => { pick(e.target.files); e.stopPropagation(); setResult(null) }} />
          </label>
          {files.length > 0 && <p className="text-xs text-gray-500">{files.length === 1 ? files[0].name : files.length + " selected"} · {size(bytes)}</p>}
          {batch && files.length > 0 && <ol className="max-h-28 overflow-auto text-xs text-gray-600">{files.map((file,i) =>
            <li className="truncate" key={i}>{i+1}. {file.name}</li>)}</ol>}
          {batch && op.multi && <label className="block">{ui("Group sizes")} {op.id === 'merge' ? ui('(required)') : ui('(optional)')}
            <input className={input} value={groups} required={op.id === 'merge'} placeholder={ui("2,3 for five inputs")} onChange={e => setGroups(e.target.value)} />
          </label>}
          <Parameters id={op.id} values={values} change={(name, value) => setValues(v => ({ ...v, [name]: value }))} />
          {(!sandbox || advanced) && !batch && <label className="flex items-center gap-2"><input type="checkbox" checked={background} onChange={e => setBackground(e.target.checked)} />{ui("Run in background")}</label>}
          {sandbox && notify && (background || batch) && <p className="text-xs text-indigo-800">{ui("Sends a signed sandbox event to the saved account webhook.")}</p>}
          {(background || batch) && <label className="flex items-center gap-2"><input type="checkbox" checked={notify} onChange={e => setNotify(e.target.checked)} />{ui("Notify my configured webhook")}</label>}
          {(background || batch) && notify && <select aria-label={ui("Playground webhook")} className={input} value={receiver} onChange={e=>setReceiver(e.target.value)}>
            <option value="">{ui("Default webhook")}</option>
            {receiver && !receivers.some(h => h.id === receiver) && <option disabled value={receiver}>{ui("Receiver unavailable")}</option>}
            {receivers.map(h => <option key={h.id} value={h.id}>{h.name}</option>)}
          </select>}
        </fieldset>
        {error && <p role="alert" className="text-sm text-rose-700 mt-3">{ui(error, 'Request failed')}</p>}
        <p className="text-xs text-gray-500 my-3">{sandbox ? ui('Sandbox · No monthly calls or credits used') : !billing ? ui('Waiting for billing details') : rate
          ? rate + ' credit' + (rate > 1 ? 's' : '') + ' per successful output · ' + billing.available + ' available'
          : ui('Live conversion · 1 monthly call per successful output')}</p>
        <div className="flex gap-3">
          <button disabled={denied || (!billing && !sandbox) || !selected || !files.length || busy || sampleLoading} className="inline-flex items-center gap-2 rounded-lg px-4 py-2.5 text-sm font-semibold bg-emerald-700 text-white disabled:opacity-50">
            {busy ? <Loader2 className="animate-spin" size={16} /> : <Play size={16} />} {busy ? ui('Running…') : ui('Run request')}
          </button>
          {busy && <button type="button" onClick={() => request.current?.abort()}>{ui("Cancel")}</button>}
        </div>
      </form>
      <div className="min-w-0 space-y-4">
        <Response result={result} />
        {history.length > 0 && <details className="rounded-xl border p-3 text-sm">
          <summary className="cursor-pointer font-semibold">{ui("Request history & headers (")}{history.length})</summary>
          <p className="my-2 text-xs text-slate-600">{ui("Last 10 responses in this playground. File contents and keys are excluded.")}</p>
          {history.map((row, i) => <details key={row.requestId || i} className="border-t py-2">
            <summary className="cursor-pointer break-words">{row.time} · {row.sandbox ? ui('Sandbox') : ui('Live')} · /{row.endpoint} · {row.status}</summary>
            <div className="whitespace-pre-wrap break-all py-2 font-mono text-xs">{[row.requestId, ...row.headers.map(pair => pair.join(': '))].filter(Boolean).join('\n')}</div>
          </details>)}
          <button onClick={() => setHistory([])} className="text-emerald-700 underline">{ui("Clear history")}</button>
        </details>}
        <Snippet op={batch ? { ...op, id: endpoint, multi: true } : op} options={options} files={files} suffix={suffix} />
      </div>
    </div>
  </section>
}
