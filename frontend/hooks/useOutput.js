import { useRef, useState } from 'react'

export const PREVIEW = Symbol('prepare only')

export default function useOutput() {
  const [stem, setStem] = useState('')
  const [original, setOriginal] = useState('')
  const cache = useRef(null)

  // Share one in-flight read and one immutable Blob, including on one-use URLs.
  async function read(url) {
    if (cache.current?.url === url) return cache.current.promise
    const promise = fetch(url).then(async response => {
      if (!response.ok || /text\/html/i.test(response.headers.get('content-type'))) {
        throw Object.assign(new Error('Download unavailable'), { status: response.status })
      }
      const blob = await response.blob()
      if (!blob.size) throw Error('Empty file')
      return { ok: true, headers: response.headers, blob: async () => blob }
    })
    cache.current = { url, promise }
    try { return await promise }
    catch (error) {
      if (cache.current?.promise === promise) cache.current = null
      throw error
    }
  }

  function filename(name) {
    const ext = name?.match(/\.[a-z0-9]{1,8}$/i)?.[0] || ''
    const clean = stem.replace(/[<>:"/\\|?*\x00-\x1f\u202a-\u202e\u2066-\u2069]/g, '_').trim().replace(/[. ]+$/, '')
    if (!clean) return name
    return ext && clean.toLowerCase().endsWith(ext.toLowerCase()) ? clean : clean + ext
  }

  function prepare(anchor, mode) {
    const name = anchor.download
    setOriginal(name)
    anchor.download = filename(anchor.download)
    if (mode !== PREVIEW) return false
    URL.revokeObjectURL(anchor.href)
    return name
  }
  return { stem, setStem, original, filename, prepare, read }
}
