// Loaded only by the isolated server test. No actual DNS or webhook traffic.
const dns = require('node:dns').promises
const https = require('node:https')
const fs = require('node:fs')
const { EventEmitter } = require('node:events')
const assert = require('node:assert/strict')
dns.resolve4 = async host => {
  assert.equal(host, 'receiver.example.invalid')
  return ['8.8.8.8']
}
https.request = (url, options, receive) => {
  assert.equal(url.href, 'https://receiver.example.invalid/events')
  assert.equal(options.method, 'POST')
  options.lookup(url.hostname, {}, (err, ip) => assert.equal(ip, '8.8.8.8'))
  const req = new EventEmitter()
  req.end = body => {
    fs.writeFileSync('callback.json', JSON.stringify({ headers: options.headers, body }))
    receive({ statusCode: 204, destroy() {} })
  }
  return req
}
