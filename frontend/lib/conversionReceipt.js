import { stashFiles, loadStash, clearStash } from './fileStash'

const key = 'latest-conversion-receipt'
const hour = 3600000
let latest
let pending

// Secrets and editing instructions are handed directly to the mounted
// download component. Never serialize them to sessionStorage or IndexedDB.
const privateJobs = new Set(['organize-pdf','organize-pdf-batch','edit-pdf','redact-pdf','unlock-pdf','protect-pdf','protect-pdf-batch','split-pdf'])
export function releaseReceipt(receipt) {
  if (pending === receipt) pending = null
}

// Never persist passwords, edit instructions, or the inputs of privacy tools.
const repeatable = new Set(['pdf-to-jpg','pdf-to-word','pdf-to-excel','pdf-to-ppt','jpg-to-pdf',
  'png-to-pdf','merge-pdf','word-to-pdf','excel-to-pdf','ppt-to-pdf','compress-image',
  'compress-pdf-batch','heic-to-jpg','heic-to-png','webp-to-png','png-to-webp','ocr-pdf',
  'rotate-pdf','pdf-to-text','add-page-numbers','pdf-to-png',
  'rotate-pdf-batch','pdf-to-text-batch','add-page-numbers-batch'])

export function finishRequest(url, body, started, timing) {
  const endpoint = new URL(url, location.href).pathname.split('/').pop()
  const elapsed = Math.max(1, Math.round(performance.now() - started))
  latest = { endpoint, elapsed, at: Date.now(), body, timing }
}

export async function saveReceipt(path, url) {
  const job = latest
  latest = null
  pending = null
  try {
    sessionStorage.removeItem(key)
    const slug = path.split('/')[1]
    const tool = /^compress-image-to-(20|50|100)kb$/.test(slug) ? 'compress-image' : slug
    if (!job || job.endpoint.replace(/-batch$/, '') !== tool || Date.now() - job.at > hour) return
    const { body, ...receipt } = job
    receipt.path = url
    if (tool === 'pdf-to-png') {
      const data = JSON.parse(sessionStorage.getItem('pdfToPngDownload'))
      if (data?.selectedPages?.length && data.selectedPages.length < data.pageCount) {
        receipt.pages = [...data.selectedPages].sort((a, b) => a - b).join(',')
      }
    }
    if (body instanceof FormData && privateJobs.has(job.endpoint)) {
      pending = { ...receipt, body }
      sessionStorage.setItem(key, JSON.stringify(receipt))
      return true
    }
    if (repeatable.has(job.endpoint) && body instanceof FormData) {
      const files = []
      const fields = []
      let allowed = true
      for (const [field, value] of body) {
        if (/pass|secret|token|auth/i.test(field)) allowed = false
        fields.push([field, typeof value === 'string' ? value : { index: files.push(value) - 1 }])
      }
      if (allowed && files.length && files.reduce((size, file) => size + file.size, 0) <= 25 * 1024 * 1024) {
        const id = 'repeat:' + crypto.randomUUID()
        if (await stashFiles(id, files)) Object.assign(receipt, { id, fields })
      }
    }
    sessionStorage.setItem(key, JSON.stringify(receipt))
  } catch { /* Optional metadata must not block the result page. */ }
}

export async function readReceipt() {
  try {
    if (pending?.path === location.pathname + location.search) return pending
    const receipt = JSON.parse(sessionStorage.getItem(key))
    if (!Number.isFinite(receipt?.elapsed) || receipt.path !== location.pathname + location.search || !Number.isFinite(receipt.at)) return null
    if (!receipt.id?.startsWith('repeat:') || !repeatable.has(receipt.endpoint)) return receipt
    const files = await loadStash(receipt.id)
    if (files?.length) {
      await clearStash(receipt.id)
      const body = new FormData()
      for (const [field, value] of receipt.fields) body.append(field, typeof value === 'string' ? value : files[value.index])
      receipt.body = body
    }
    return receipt
  } catch { return null }
}
