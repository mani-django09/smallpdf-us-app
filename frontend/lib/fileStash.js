// lib/fileStash.js
// Keeps the ORIGINAL files of a finished job in this browser's IndexedDB (never
// uploaded anywhere) so the result page can compress them again with another
// target size or without some pages. Needed because the tool -> result hop is a
// full page load, which wipes the in-memory file store.
//
// Entries are keyed by job id and auto-expire after 1 hour (the same window the
// server keeps the result for). Every call fails soft: no IndexedDB (private
// mode, old browser) just means "can't recompress here".

const DB = 'sp-file-stash'
const STORE = 'jobs'
const TTL_MS = 60 * 60 * 1000

function open() {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') return reject(new Error('no idb'))
    const req = indexedDB.open(DB, 1)
    req.onupgradeneeded = () => req.result.createObjectStore(STORE)
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
}

function run(mode, fn) {
  return open().then((db) => new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, mode)
    const out = fn(tx.objectStore(STORE))
    tx.oncomplete = () => { db.close(); resolve(out && 'result' in out ? out.result : undefined) }
    tx.onerror = () => { db.close(); reject(tx.error) }
  }))
}

// files: File[]  ->  stored as { name, type, blob }
// Keeping an optional copy for comparison or replay should never block
// a finished conversion when IndexedDB is busy or blocked in another tab.
export async function stashFiles(jobId, files) {
  let timer
  try {
    return await Promise.race([
      storeOriginals(jobId, files),
      new Promise(resolve => { timer = setTimeout(() => resolve(false), 2000) }),
    ])
  } finally {
    clearTimeout(timer)
  }
}

async function storeOriginals(jobId, files) {
  try {
    await sweepStash()
    const rows = files.map((f) => ({ name: f.name, type: f.type || 'application/pdf', blob: f }))
    await run('readwrite', (s) => s.put({ at: Date.now(), rows }, jobId))
    return true
  } catch (_) { return false }
}

// -> File[] | null
export async function loadStash(jobId) {
  try {
    const rec = await run('readonly', (s) => s.get(jobId))
    if (!rec) return null
    if (Date.now() - rec.at >= TTL_MS) {
      await sweepStash()
      return null
    }
    return rec.rows.map((r) => new File([r.blob], r.name, { type: r.type }))
  } catch (_) { return null }
}

export async function clearStash(jobId) {
  try { await run('readwrite', (s) => s.delete(jobId)) } catch (_) {}
}

export async function sweepStash() {
  try {
    if (typeof indexedDB === 'undefined') return
    if (indexedDB.databases && !(await indexedDB.databases()).some((d) => d.name === DB)) return
    const db = await open()
    await new Promise((resolve) => {
      const tx = db.transaction(STORE, 'readwrite')
      const store = tx.objectStore(STORE)
      const cur = store.openCursor()
      cur.onsuccess = () => {
        const c = cur.result
        if (!c) return
        if (Date.now() - c.value.at >= TTL_MS) c.delete()
        c.continue()
      }
      tx.oncomplete = () => { db.close(); resolve() }
      tx.onerror = () => { db.close(); resolve() }
    })
  } catch (_) {}
}

// Preview records keep File objects and their tool-specific metadata together.
// They share the same sweep and expiry as result-page originals.
export async function savePreviewRecord(id, selection) {
  await sweepStash()
  await run('readwrite', store => store.put({ at: Date.now(), selection }, id))
}

export async function loadPreviewRecord(id) {
  const entry = await run('readonly', store => store.get(id))
  if (entry && Date.now() - entry.at < TTL_MS) return entry.selection
  if (entry) await clearStash(id)
  return null
}
