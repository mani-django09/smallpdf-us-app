import { getApiUrl } from './getApiUrl'
import { recordConversion } from './usage.mjs'
import { postWithProgress } from './postWithProgress'

const downloads = {
  'pdf-to-word': 'download-word', 'pdf-to-excel': 'download-excel', 'pdf-to-ppt': 'download-ppt',
  'ppt-to-pdf': 'download-ppt-pdf', 'excel-to-pdf': 'download-excel-pdf', 'jpg-to-pdf': 'download-jpg-pdf',
  'heic-to-jpg': 'download-heic-jpg', 'heic-to-png': 'download-heic-png',
  'compress-pdf-batch': 'download-compressed', 'compress-image': 'download-compressed',
  'png-to-webp': 'download-webp-converted', 'webp-to-png': 'download', 'pdf-to-png': 'download',
}

// Re-run through the normal authenticated endpoint so plan limits still apply.
export async function repeatConversion({ endpoint, body, pages }, name) {
  const start = performance.now()
  const api = getApiUrl()
  const response = await postWithProgress(api + '/api/' + endpoint, { body, repeat: true })
  const result = await response.json()
  if (!response.ok || result.success === false) {
    const error = new Error('Conversion failed')
    error.code = result.error
    error.status = response.status
    throw error
  }
  const elapsed = performance.now() - start
  const job = endpoint === 'unlock-pdf' && !result.downloadUrl ? 'download-unlocked' : downloads[endpoint]
  const ocr = endpoint === 'ocr-pdf' && name.match(/\.(pdf|docx|txt)$/i)
  const path = ocr ? result[ocr[1].toLowerCase() + 'Url'] : job && result.jobId ? '/api/' + job + '/' + encodeURIComponent(result.jobId) : result.downloadUrl || result.pdfUrl
  if (!/^\/(?:uploads|api)\//.test(path)) throw Error('Missing result')
  recordConversion()
  const query = endpoint === 'pdf-to-png' && pages ? '?pages=' + encodeURIComponent(pages) : ''
  const output = await fetch(api + path + query)
  if (!output.ok || output.headers.get('content-type')?.includes('text/html')) throw Error('Download failed')
  const a = document.createElement('a')
  a.download = name
  a.href = URL.createObjectURL(await output.blob())
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 30000)
  return elapsed
}
