const { isIP } = require('node:net')
const { ipKeyGenerator } = require('express-rate-limit')
const ipaddr = require('ipaddr.js')

// Group IPv6 clients by the actual first 64 bits, including compressed
// addresses. IPv4-mapped peers share their ordinary IPv4 counter.
function rateLimitKey(req) {
  const ip = req.clientIP || req.ip
  if (typeof ip !== 'string' || !isIP(ip)) return 'unknown'
  const address = ipaddr.process(ip)
  if (address.kind() === 'ipv4') return address.toString()
  const normalized = address.toRFC5952String()
  if (ipKeyGenerator) return ipKeyGenerator(normalized, 64)

  // express-rate-limit 7 does not export the IPv6 helper.
  const network = new ipaddr.IPv6([...address.parts.slice(0, 4), 0, 0, 0, 0])
  return network.toRFC5952String() + '/64'
}

module.exports = { rateLimitKey }
