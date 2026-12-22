// Each retry starts from the original PDF. Translate the current preview's
// one-based page numbers back to that file and retain previous deletions.
export function removalPages(previous = [], selected = []) {
  const removed = new Set(previous)
  const pending = new Set(selected)
  if (selected.some(n => !Number.isInteger(n) || n < 1 || n > 150)) throw new RangeError('Invalid thumbnail index')
  for (let original = 1, current = 0; pending.size; original++) {
    if (removed.has(original)) continue
    if (pending.delete(++current)) removed.add(original)
  }
  return [...removed].sort((a, b) => a - b)
}
