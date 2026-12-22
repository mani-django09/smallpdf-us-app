// Hosted checkouts return to a locale-neutral path. Only remember the language
// in this tab, without retaining payment details or a destination URL.
const key = 'smallpdf.koCheckout'

export function rememberCheckoutLocale(locale) {
  try {
    if (locale === 'ko' || locale === 'nl') sessionStorage.setItem(key, locale + ':' + Date.now())
    else sessionStorage.removeItem(key)
  } catch { /* Storage may be disabled. */ }
}

export function restoreCheckoutLocale(router) {
  try {
    const saved = sessionStorage.getItem(key) || ''
    const locale = saved.startsWith('nl:') ? 'nl' : 'ko'
    const started = Number(saved.replace(/^(nl|ko):/, ''))
    if (!started) return false
    sessionStorage.removeItem(key)
    if (router.locale !== 'en' || Date.now() - started > 60 * 60 * 1000) return false
    const { pathname, search, hash } = window.location
    if (!/^\/(payment\/success|pricing)\/?$/.test(pathname)) return false
    window.location.replace('/' + locale + pathname + search + hash)
    return true
  } catch { return false }
}
