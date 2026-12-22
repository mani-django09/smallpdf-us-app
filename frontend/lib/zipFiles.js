import { Unzip, UnzipInflate } from 'fflate'

// Read bounded slices instead of copying the whole archive into a second
// ArrayBuffer. Release each entry's chunks as soon as its File is ready.
export async function zipFiles(blob, typeFor, signal) {
  const files = []
  const reader = new Unzip(entry => {
    const type = typeFor(entry.name)
    if (!type || entry.name.endsWith('/')) return
    let chunks = []
    entry.ondata = (error, data, final) => {
      if (error) throw error
      if (data.length) chunks.push(data)
      if (final) {
        files.push(new File(chunks, entry.name.split('/').pop(), { type }))
        chunks = []
      }
    }
    entry.start()
  })
  reader.register(UnzipInflate)
  const step = 128 * 1024
  for (let offset = 0; offset < blob.size; offset += step) {
    if (signal?.aborted) throw new DOMException('Cancelled', 'AbortError')
    const chunk = await blob.slice(offset, offset + step).arrayBuffer()
    reader.push(new Uint8Array(chunk), offset + step >= blob.size)
  }
  return files
}
