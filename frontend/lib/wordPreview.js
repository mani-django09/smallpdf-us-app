import { clearStash, loadStash, stashFiles } from './fileStash'

const key = 'wordPreview'
let current

function savedId() {
  try { return sessionStorage.getItem(key) } catch { return null }
}

export async function prepareWordPreview(files) {
  const previous = savedId()
  const id = 'word-' + crypto.getRandomValues(new Uint32Array(4)).join('-')
  current = { id, files }
  try {
    sessionStorage.setItem(key, id)
  } catch {
    current.id = null // Keep this selection usable even when browser storage is full.
    return
  }
  if (previous?.startsWith('word-')) void clearStash(previous)
  await stashFiles(id, files.map(item => item.file))
}

export async function getWordPreview(generateThumbnail) {
  const id = savedId()
  if (current && (!current.id || current.id === id)) return current.files
  if (!id?.startsWith('word-')) return []
  const files = await loadStash(id)
  if (!files?.length || savedId() !== id) return []
  const items = []
  for (const file of files) {
    const info = await generateThumbnail(file)
    items.push({ ...info, file, id: id + '-' + items.length, name: file.name, size: file.size })
  }
  if (savedId() !== id) return []
  current = { id, files: items }
  return items
}

export function clearWordPreview() {
  const id = savedId()
  current = null
  try { sessionStorage.removeItem(key) } catch {}
  if (id?.startsWith('word-')) void clearStash(id)
}
