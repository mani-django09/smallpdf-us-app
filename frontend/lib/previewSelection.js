import { clearStash, loadPreviewRecord, savePreviewRecord } from './fileStash'

const key = 'active-preview'
const privateTools = new Set(['edit-pdf', 'redact-pdf', 'sign-pdf', 'add-watermark-pdf', 'protect-pdf', 'unlock-pdf', 'split-pdf'])
let worker
let current

function active() {
  try { return sessionStorage.getItem(key) } catch { return null }
}

// Private tools must never write originals to disk. Keep their worker alive
// across a short gap between documents where the browser supports it.
function memory(id, action, selection) {
  return new Promise((resolve, reject) => {
    const connection = new SharedWorker('/preview-memory.js', { name: id, extendedLifetime: true })
    const timer = setTimeout(() => { connection.port.close(); reject(new Error('Worker unavailable')) }, 1800)
    connection.onerror = () => { clearTimeout(timer); reject(new Error('Worker unavailable')) }
    connection.port.onmessage = ({ data }) => {
      clearTimeout(timer)
      if (active() === id && action !== 'clear') {
        worker?.port.close()
        worker = connection
      } else connection.port.close()
      resolve(data)
    }
    connection.port.postMessage({ action, selection })
  })
}

function storeSelection(id, selection) {
  return privateTools.has(id.split(':')[1])
    ? memory(id, 'save', selection)
    : savePreviewRecord(id, selection)
}

export function discardPreview() {
  const id = active()
  current = null
  try { sessionStorage.removeItem(key) } catch {}
  if (!id?.startsWith('preview:')) return
  if (privateTools.has(id.split(':')[1])) {
    if (worker) worker.port.postMessage({ action: 'clear' })
    worker = null
  } else void clearStash(id)
}

export function updatePreview(tool, store) {
  const id = active()
  if (!id?.startsWith('preview:' + tool + ':')) return
  const selection = {}
  for (const field of ['file', 'files', 'fileData', 'meta', 'name', 'size', 'target', 'landing']) {
    if (store[field] !== undefined) selection[field] = store[field]
  }
  current = { id, selection }
  return storeSelection(id, selection).catch(() => {}) // Storage is optional.
}

export async function openToolPreview(router, tool, store, route = tool) {
  discardPreview()
  try {
    const id = 'preview:' + tool + ':' + crypto.getRandomValues(new Uint32Array(4)).join('-')
    sessionStorage.setItem(key, id)
    await updatePreview(tool, store)
    if (active() !== id) return false
  } catch { /* The live in-memory tool store still works. */ }
  return router.push('/' + route + '/preview')
}

export async function restorePreview(tool, store) {
  const id = active()
  if (!id?.startsWith('preview:' + tool + ':')) return
  if (current?.id === id) {
    Object.assign(store, current.selection)
    return
  }
  const selection = privateTools.has(tool) ? await memory(id, 'read') : await loadPreviewRecord(id)
  if (!selection || id !== active()) return
  // Blob URLs expire with the previous document.
  for (const item of selection.files || []) {
    if (!item.file) continue
    for (const field of ['data', 'preview']) {
      if (item[field]?.startsWith('blob:')) item[field] = URL.createObjectURL(item.file)
    }
  }
  current = { id, selection }
  Object.assign(store, selection)
}

export const imageSelection = { files: [] }
