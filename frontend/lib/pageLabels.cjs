// Server-only. Keep literal labels from the page and its local dependencies.
// Labels absent from source (e.g. server errors) must remain available everywhere.
const fs = require('node:fs')
const path = require('node:path')
const root = process.cwd()
let graph
const scopes = new Map()

function indexSources() {
  const files = new Map()
  function visit(dir) {
    for (const item of fs.readdirSync(path.join(root, dir), { withFileTypes: true })) {
      const name = dir + '/' + item.name
      if (item.isDirectory()) visit(name)
      else if (/\.(?:jsx?|mjs)$/.test(name)) {
        const text = fs.readFileSync(path.join(root, name), 'utf8')
        const deps = [...text.matchAll(/(?:from\s*|import\s*\(\s*|require\s*\(\s*)['"]((?:[.]|@\/)[^'"]+)['"]/g)]
          .map(m => path.posix.normalize(m[1].startsWith('@/') ? m[1].slice(2) : path.posix.join(dir, m[1])).replace(/\.(jsx?|mjs)$/, ''))
        files.set(name.replace(/\.(jsx?|mjs)$/, ''), { deps, text: text.replace(/\\(['"])/g, '$1').replace(/\s+/g, ' ') })
      }
    }
  }
  for (const dir of ['pages', 'components', 'hooks', 'lib', 'context']) visit(dir)
  const all = [...files.values()].map(f => f.text).join('\n')
  return { files, all, runtime: new Map() }
}

function pageLabels(locale, labels, entry) {
  if (!entry || process.env.NODE_ENV === 'development') return labels
  const id = locale + ':' + entry
  if (scopes.has(id)) return scopes.get(id)
  // A standalone deployment may omit JS sources. Keep complete translations then.
  if (!fs.existsSync(path.join(root, 'pages', '_app.js'))) return labels
  graph ||= indexSources()
  const { files, runtime, all } = graph
  const seen = new Set()
  function add(name) {
    const key = files.has(name) ? name : name + '/index'
    if (seen.has(key) || !files.has(key)) return
    seen.add(key)
    files.get(key).deps.forEach(add)
  }
  for (const file of files.keys()) {
    if (file === 'pages/' + entry || (!files.has('pages/' + entry) && file.startsWith('pages/' + entry + '/'))) add(file)
  }
  if (!seen.size) return labels
  add('pages/_app')
  const source = [...seen].map(name => files.get(name).text).join('\n')
  const subset = {}
  for (const [key, value] of Object.entries(labels)) {
    if (!runtime.has(key)) runtime.set(key, !all.includes(key))
    if (runtime.get(key) || source.includes(key)) subset[key] = value
  }
  scopes.set(id, subset)
  return subset
}
module.exports = { pageLabels }
