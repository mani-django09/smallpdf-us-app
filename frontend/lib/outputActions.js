import { getApiUrl } from './getApiUrl.js'

export async function shareLink(blob, name, password) {
  const body = new FormData()
  body.append('password', password)
  body.append('name', name)
  body.append('file', blob, 'output')
  const api = getApiUrl()
  const res = await fetch(api + '/api/share', { method: 'POST', body })
  if (!res.ok) throw Error('Share failed')
  const { token, expires } = await res.json()
  if (!/^[a-f0-9]{48}$/.test(token)) throw Error('Invalid link')
  return { url: api + '/api/share/' + token, expires }
}

// ZIP previews list names only. For Office, read a bounded text excerpt
// from the document, first slide or spreadsheet, without rendering markup.
async function officeText(blob, offset, size, method) {
  if (size > 2 * 1024 * 1024 || ![0, 8].includes(method)) return ''
  const header = new DataView(await blob.slice(offset, offset + 30).arrayBuffer())
  if (header.getUint32(0, true) !== 0x04034b50) return ''
  const start = offset + 30 + header.getUint16(26, true) + header.getUint16(28, true)
  let stream = blob.slice(start, start + size).stream()
  if (method === 8) stream = stream.pipeThrough(new DecompressionStream('deflate-raw'))
  const reader = stream.getReader()
  const decoder = new TextDecoder()
  let xml = ''
  try {
    while (xml.length < 256000) {
      const { done, value } = await reader.read()
      if (done) break
      xml += decoder.decode(value, { stream: true })
    }
  } finally { await reader.cancel() }
  return Array.from(xml.matchAll(/<(?:w:|a:)?(?:t|v)(?:\s[^>]*)?>([^<]*)</g), m => m[1])
    .join(' ').slice(0, 3000).replaceAll('&lt;', '<').replaceAll('&gt;', '>').replaceAll('&amp;', '&')
}

export async function archiveList(blob, office = false) {
  const tail = new DataView(await blob.slice(-65557).arrayBuffer())
  let pos = tail.byteLength - 22
  while (pos >= 0 && tail.getUint32(pos, true) !== 0x06054b50) pos--
  if (pos < 0) return ''
  const offset = tail.getUint32(pos + 16, true)
  const bytes = new Uint8Array(await blob.slice(offset, offset + 65536).arrayBuffer())
  const view = new DataView(bytes.buffer)
  const names = []
  for (let i = 0; i + 46 <= bytes.length && names.length < 40;) {
    if (view.getUint32(i, true) !== 0x02014b50) break
    const length = view.getUint16(i + 28, true)
    const name = new TextDecoder().decode(bytes.subarray(i + 46, i + 46 + length))
    if (office && ['word/document.xml', 'ppt/slides/slide1.xml', 'xl/sharedStrings.xml', 'xl/worksheets/sheet1.xml'].includes(name)) {
      const text = await officeText(blob, view.getUint32(i + 42, true), view.getUint32(i + 20, true), view.getUint16(i + 10, true))
      if (text) return text
    }
    names.push(name)
    i += 46 + length + view.getUint16(i + 30, true) + view.getUint16(i + 32, true)
  }
  return office ? '' : names.join('\n')
}
