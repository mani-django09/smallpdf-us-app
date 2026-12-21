export const consolePath = '/developers/console/'

export function isApiPage(path) {
  return /^\/(developers|account\/api|account\/teams|api-pricing|status)(\/|$)/.test(path)
}

// An offer is a navigation hint only. Checkout uses the authenticated catalogue.
export function offerLink(id) {
  return consolePath + '?offer=' + encodeURIComponent(id) + '#subscriptions'
}

export function consoleReturn(query, hash, sections) {
  if (typeof query.offer === 'string' && query.offer.length && query.offer.length <= 128)
    return offerLink(query.offer)
  if (query.demo === '100kb') return consolePath + '?demo=100kb#playground'
  return consolePath + (sections.some(([id]) => '#' + id === hash) ? hash : '')
}
