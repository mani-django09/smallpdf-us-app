import { useKoreanCopy } from '../lib/i18n'
import { useEffect, useRef, useState } from 'react'
import { useTranslations } from '../lib/i18n'
import { getApiUrl } from '../lib/getApiUrl'
import { inspectPdf } from '../lib/inspectPdf'
import { postWithProgress } from '../lib/postWithProgress'
import { recordConversion } from '../lib/usage.mjs'
import { GuestDelete, RetentionDetails } from './PrivacyNotice'

import { languageOptions, defaultOcrLanguage, ocrError } from '../lib/ocrLanguages.mjs'

function splitPages(value, count) {
  const pages = new Set()
  for (const part of value.split(',')) {
    const match = part.trim().match(/^(\d+)(?:\s*-\s*(\d+))?$/)
    if (!match) return null
    const first = Number(match[1])
    const last = Number(match[2] || first)
    if (first < 1 || last < first || last > count) return null
    for (let n = first; n <= last; n++) pages.add(n)
  }
  return [...pages]
}

export function useFileBatch(tool, checkFiles, checkBatch) {
  const [files, setFiles] = useState(null)
  function selectBatch(list) {
    if (list.length < 2) return false
    const all = Array.from(list)
    if (checkBatch(all) && checkFiles(all)) setFiles(all)
    return true
  }
  return {
    selectBatch,
    batchDialog: files && <FileBatch tool={tool} files={files} close={() => setFiles(null)} />,
  }
}

function FileBatch({ tool, files, close }) {
  const ui = useKoreanCopy()
  const { t, locale } = useTranslations()
  const [rows, setRows] = useState(() => files.map(file => ({ file })))
  const [busy, setBusy] = useState(false)
  const [range, setRange] = useState('1')
  const [quality, setQuality] = useState('high')
  const [language, setLanguage] = useState(defaultOcrLanguage(locale))
  const dialog = useRef(null)
  const request = useRef(null)
  useEffect(() => {
    const el = dialog.current
    el.showModal()
    return () => { request.current?.abort(); el.close() }
  }, [])

  const update = (index, patch) => setRows(old => old.map((r, i) => i === index ? { ...r, ...patch } : r))
  async function run() {
    if (busy) return
    const controller = new AbortController()
    request.current = controller
    setBusy(true)
    // One active conversion at a time, with independent results and retries.
    for (const [i, row] of rows.entries()) {
      if (controller.signal.aborted) break
      if (row.result || row.deleted) continue
      const { file } = row
      update(i, { active: true, error: '' })
      try {
        const body = new FormData()
        body.append(tool === 'pdf-to-png' ? 'pdf' : 'file', file)
        if (tool === 'word-to-pdf' || tool === 'excel-to-pdf') {
          const allowed = tool === 'word-to-pdf' ? /\.docx?$/i : /\.xlsx?$/i
          if (!allowed.test(file.name)) throw new Error(t('batchRun.invalid'))
          if (tool === 'excel-to-pdf') {
            body.append('orientation', 'portrait')
            body.append('fitToPage', 'true')
          }
        } else {
          let count
          try { count = await inspectPdf(file) }
          catch (err) {
            throw new Error(t(err.name === 'PasswordException' ? 'toolErrors.passwordProtected' : 'toolErrors.corrupt', { name: file.name }))
          }
          if (tool === 'split-pdf') {
            const selected = splitPages(range, count)
            if (!selected) throw new Error(t('batchRun.pages') + ' 1–' + count)
            body.append('pages', JSON.stringify(selected))
          }
          if (tool === 'pdf-to-jpg') body.append('quality', quality)
          if (tool === 'ocr-pdf') body.append('language', language)
        }
        const response = await postWithProgress(getApiUrl() + '/api/' + tool, {
          method: 'POST', body, signal: controller.signal,
        })
        const result = await response.json()
        if (!response.ok && tool === 'ocr-pdf') throw new Error(ocrError(t, result.error))
        if (!response.ok || !(result.success || result.pdfUrl)) throw new Error(result.message || result.error || t('batchRun.invalid'))
        const path = result.downloadUrl || result.pdfUrl || (tool === 'pdf-to-png'
          ? '/api/download/' + result.jobId : '/api/download-excel-pdf/' + result.jobId)
        const format = tool === 'pdf-to-png' ? (result.pageCount > 1 ? 'ZIP' : 'PNG')
          : tool === 'pdf-to-jpg' ? (result.isZip ? 'ZIP' : 'JPG') : 'PDF'
        const links = [[format, path], ['DOCX', result.docxUrl], ['TXT', result.txtUrl]].filter(([, url]) => url)
        recordConversion()
        update(i, { result, links })
      } catch (err) {
        update(i, { error: err.message || t('batchRun.invalid') })
      } finally { update(i, { active: false }) }
    }
    setBusy(false)
  }

  const pending = rows.filter(row => !row.result && !row.deleted)
  return (
    <dialog ref={dialog} onCancel={e => { e.preventDefault(); if (!busy) close() }}
      aria-labelledby="batch-title" className="m-auto w-[94vw] max-w-xl rounded-2xl p-5 text-slate-900 shadow-xl backdrop:bg-black/50">
      <h2 id="batch-title" className="mb-4 text-xl font-bold">{files.length + ' · ' + t('batchRun.title')}</h2>
      <fieldset disabled={busy} className="mb-3">
        {tool === 'split-pdf' && <label>{t('batchRun.pages')} <input className="rounded border p-2" value={range} placeholder="1,3-5" onChange={e => setRange(e.target.value)} /></label>}
        {tool === 'ocr-pdf' && <select aria-label="OCR" value={language} onChange={e => setLanguage(e.target.value)}>
          {languageOptions.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
        </select>}
        {tool === 'pdf-to-jpg' && <select aria-label="DPI" value={quality} onChange={e => setQuality(e.target.value)}>
          <option value="standard">150 DPI</option><option value="high">300 DPI</option><option value="maximum">600 DPI</option>
        </select>}
      </fieldset>
      <ol aria-live="polite" className="divide-y">
        {rows.map((row, i) => (
          <li key={i} className="py-3 text-sm">
            <div className="break-all font-semibold">{i + 1}. {row.file.name}</div>
            {row.active && <span>{t('toolProgress.processing')}</span>}
            {row.error && <p role="alert" className="text-red-700">{ui(row.error)}</p>}
            {row.deleted ? t('fileActions.deletedServer') : row.links?.map(([label, path]) => (
              <a className="mr-4 inline-block py-2 font-semibold text-blue-700 underline" key={label}
                href={new URL(path, getApiUrl()).href} download>{t('download.downloadButton')} · {ui(label)}</a>
            ))}
            {!row.deleted && row.result && <GuestDelete result={row.result} onDeleted={() => update(i, { deleted: true })} />}
          </li>
        ))}
      </ol>
      <p className="my-4 text-xs text-gray-600"><RetentionDetails /></p>
      <div className="flex flex-wrap gap-3">
        {pending.length > 0 && <button type="button" disabled={busy} onClick={run} className="rounded-full bg-black px-5 py-3 font-semibold text-white disabled:opacity-50">
          {t(pending.some(row => row.error) ? 'batchRun.retry' : 'batchRun.start')} ({pending.length})
        </button>}
        <button type="button" className="px-4 py-2" disabled={busy} onClick={close}>{t('phoneUpload.close')}</button>
      </div>
    </dialog>
  )
}
