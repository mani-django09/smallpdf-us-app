// A successful job counts once, even when its download is retried.
// Keep this display-only metric separate from server-enforced quotas.
function monthKey() {
  const now = new Date()
  return 'smpdf_conversions_' + now.getFullYear() + '_' + (now.getMonth() + 1)
}

export function conversionsThisMonth() {
  try { return Number(localStorage.getItem(monthKey())) || 0 }
  catch { return 0 }
}

export function recordConversion() {
  try { localStorage.setItem(monthKey(), String(conversionsThisMonth() + 1)) }
  catch { /* Storage may be disabled. */ }
}
