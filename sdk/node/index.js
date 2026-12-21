'use strict'
const { openAsBlob } = require('node:fs')
const { stat, rename, rm, open } = require('node:fs/promises')
const { basename, resolve, dirname, join } = require('node:path')
const { randomUUID } = require('node:crypto')
const { pipeline } = require('node:stream/promises')
const { Readable } = require('node:stream')

class SmallPDFError extends Error {
  constructor(message, code, status, headers = {}, cause) {
    super(message, { cause })
    this.name = 'SmallPDFError'
    this.code = code
    this.status = status
    this.headers = headers
  }
}

const types = {
  'pdf-info': ['application/json'],
  'thumbnail': ['image/png'],
  'convert-image': ['image/jpeg', 'image/png', 'image/webp'],
  'pdf-to-text': ['text/plain'],
  'pdf-to-excel': ['application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'],
  'resize-image': ['image/jpeg', 'image/png', 'image/webp'],
  'pdf-to-jpg': ['application/zip'],
  'pdf-to-png': ['application/zip'],
  'pdf-to-word': ['application/vnd.openxmlformats-officedocument.wordprocessingml.document'],
  'compress-image': ['image/jpeg', 'image/png', 'image/webp'],
}

async function save(response, output) {
  if (!response.body) throw new SmallPDFError('Empty result', 'INVALID_RESPONSE', 200)
  if (!output) {
    const data = Buffer.from(await response.arrayBuffer())
    if (!data.length) throw new SmallPDFError('Empty result', 'INVALID_RESPONSE', 200)
    return { data, size: data.length }
  }
  const temp = join(dirname(output), '.' + randomUUID() + '.part')
  const handle = await open(temp, 'wx', 0o600)
  try {
    await pipeline(Readable.fromWeb(response.body), handle.createWriteStream())
    const { size } = await stat(temp)
    if (!size) throw new SmallPDFError('Empty result', 'INVALID_RESPONSE', 200)
    await rename(temp, output)
    return { output, size }
  } finally {
    await handle.close()
    await rm(temp, { force: true })
  }
}

class SmallPDF {
  #key
  #base
  #timeout
  constructor({ apiKey = process.env.SMALLPDF_API_KEY, baseUrl = 'https://smallpdf.us/api/v1', timeoutMs = 300000 } = {}) {
    if (!apiKey?.trim()) throw new TypeError('Set SMALLPDF_API_KEY or pass apiKey')
    const url = new URL(baseUrl)
    const local = url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
    if ((!local && url.protocol !== 'https:') || url.username || url.password || url.search || url.hash) {
      throw new TypeError('Use an HTTPS API URL or local test server')
    }
    this.#base = url.href.replace(/\/+$/, '')
    this.#key = apiKey
    this.#timeout = timeoutMs
  }

  workflow(opts) {
    const { steps, angle, targetKb, quality, password, width, height, pageSize, text, opacity, language } = opts
    if (!Array.isArray(steps) || steps.length < 2 || steps.length > 5 ||
        steps.some(step => typeof step !== 'string' || !/^[a-z-]+$/.test(step))) throw new TypeError('Expected 2 to 5 operation names')
    return this.#post('workflows', opts, { angle, target_kb: targetKb, quality, password, width, height,
      page_size: pageSize, text, opacity, language }, !!opts.background)
  }

  submit(operation, opts) {
    return this.#submit(operation, opts, false)
  }

  batch(operation, opts) {
    return this.#submit(operation, opts, true)
  }

  #submit(operation, opts, batch) {
    if (!['pdf-info', 'thumbnail', 'extract-pages', 'delete-pages', 'reorder-pages', 'page-numbers',
      'excel-to-pdf', 'ppt-to-pdf', 'convert-image', 'html-to-pdf', 'pdf-to-excel', 'ocr-pdf', 'pdf-to-text', 'resize-image', 'watermark-pdf',
      'merge', 'rotate', 'protect', 'compress', 'compress-image', 'split', 'pdf-to-jpg',
      'pdf-to-png', 'pdf-to-word', 'word-to-pdf', 'jpg-to-pdf', 'png-to-pdf'].includes(operation)) {
      throw new TypeError('Unknown conversion')
    }
    const { angle, targetKb, quality, pages, password, width, height, pageSize, text, opacity, language } = opts
    const groups = batch && opts.groups ? opts.groups.join(',') : undefined
    return this.#post(operation, opts, { angle, target_kb: targetKb, quality, pages, password, groups, width, height,
      page_size: pageSize, text, opacity, language, page: opts.page, size: opts.size, start: opts.start,
      position: opts.position, output_format: opts.outputFormat, target_mode: opts.targetMode }, true, batch)
  }

  getJob(id) { return this.#read(id, false) }
  getBatch(id) { return this.#read(id, false, undefined, true) }
  downloadBatch(id, { output, report = false } = {}) { return this.#read(id, true, output, true, report) }
  download(id, { output } = {}) { return this.#read(id, true, output) }
  #read(id, download, output, batch = false, report = false) {
    if (typeof id !== 'string' || !/^[a-f0-9-]{36}$/.test(id)) throw new TypeError('Invalid job ID')
    if (batch) {
      const suffix = report ? '/report.csv' : '/result'
      return this.#request('batches/' + id + (download ? suffix : ''), undefined, output,
        download ? [report ? 'text/csv' : 'application/zip'] : null)
    }
    return this.#request('jobs/' + id + (download ? '/result' : ''), undefined, output, download
      ? ['application/pdf', ...Object.values(types).flat()] : null)
  }

  async #post(endpoint, { file, files, output, webhook, retryOf, steps }, params = {}, background = false, batch = false) {
    if (background && output) throw new TypeError('Specify output when downloading the job')
    const multi = batch || ['merge', 'jpg-to-pdf', 'png-to-pdf'].includes(endpoint)
    const paths = multi ? files : [file]
    if (!Array.isArray(paths) || !paths.length || paths.length > 100) throw new TypeError('Provide 1 to 100 files')
    if (endpoint === 'protect' && !params.password) throw new TypeError('A PDF password is required')
    if (output !== undefined) {
      if (!output || paths.some(p => resolve(p) === resolve(output)) || !(await stat(dirname(output))).isDirectory()) {
        throw new TypeError('Choose a separate output file in an existing directory')
      }
      const target = await stat(output).catch(e => { if (e.code !== 'ENOENT') throw e })
      if (target?.isDirectory()) throw new TypeError('Expected an output file')
      if (target) {
        for (const path of paths) {
          const input = await stat(path)
          if (input.ino === target.ino && input.dev === target.dev) throw new TypeError('Output would replace input')
        }
      }
    }
    const form = new FormData()
    let bytes = 0
    for (const path of paths) {
      const info = await stat(path)
      bytes += info.size
      if (batch && bytes > 100 * 1024 ** 2) throw new RangeError('Batch exceeds 100 MiB')
      if (!info.isFile() || !info.size || info.size > 100 * 1024 ** 2) throw new RangeError('Each file must be non-empty and at most 100 MiB')
      form.append(multi ? 'files' : 'file', await openAsBlob(path), basename(path))
    }
    for (const [name, value] of Object.entries(params)) {
      if (value != null) form.append(name, String(value))
    }
    const resultType = endpoint === 'workflows' ? steps.at(-1) : endpoint
    const allowed = endpoint === 'split' && !String(params.pages ?? '').trim()
      ? ['application/zip'] : types[resultType] || ['application/pdf']
    let suffix = background ? '?async=true' + (webhook ? '&webhook=true' : '') : ''
    if (endpoint === 'workflows') suffix += (suffix ? '&' : '?') + 'steps=' + steps.join(',')
    if (batch) {
      endpoint = 'batches/' + endpoint
      if (retryOf != null) suffix += '&retry_of=' + encodeURIComponent(retryOf)
    }
    return this.#request(endpoint + suffix, form, output, background ? null : allowed)
  }

  async #request(endpoint, form, output, allowed) {
    const signal = AbortSignal.timeout(this.#timeout)
    try {
      const res = await fetch(this.#base + '/' + endpoint, {
        method: form ? 'POST' : 'GET', headers: { 'X-API-Key': this.#key }, body: form, redirect: 'manual', signal,
      })
      const headers = Object.fromEntries(res.headers)
      if (res.status !== (form && !allowed ? 202 : 200)) {
        const body = await res.json().catch(() => null)
        throw new SmallPDFError(body?.error || 'HTTP ' + res.status, body?.code || 'HTTP_ERROR', res.status, headers)
      }
      const contentType = (headers['content-type'] || '').split(';')[0].trim().toLowerCase()
      if (!allowed && contentType === 'application/json') return await res.json()
      if (!allowed?.includes(contentType)) {
        await res.body?.cancel()
        throw new SmallPDFError('Unexpected output type', 'INVALID_RESPONSE', res.status, headers)
      }
      const target = headers['x-target-reached']
      return { ...await save(res, output), headers, contentType,
        targetReached: target === undefined ? undefined : target === 'true' }
    } catch (err) {
      if (err instanceof SmallPDFError) throw err
      if (signal.aborted) throw new SmallPDFError('Request timed out', 'TIMEOUT', undefined, {}, err)
      if (err instanceof TypeError || err.code === 'UND_ERR_SOCKET') {
        throw new SmallPDFError('Request failed', 'NETWORK_ERROR', undefined, {}, err)
      }
      throw err
    }
  }

  merge(opts) { return this.#post('merge', opts) }
  split(opts) { return this.#post('split', opts, { pages: opts.pages }) }
  rotate(opts) { return this.#post('rotate', opts, { angle: opts.angle ?? 90 }) }
  protect(opts) { return this.#post('protect', opts, { password: opts.password }) }
  pdfInfo(opts) { return this.#post('pdf-info', opts) }
  thumbnail(opts) { return this.#post('thumbnail', opts, { page: opts.page, size: opts.size }) }
  extractPages(opts) { return this.#post('extract-pages', opts, { pages: opts.pages }) }
  deletePages(opts) { return this.#post('delete-pages', opts, { pages: opts.pages }) }
  reorderPages(opts) { return this.#post('reorder-pages', opts, { pages: opts.pages }) }
  pageNumbers(opts) { return this.#post('page-numbers', opts, { start: opts.start, position: opts.position }) }
  excelToPdf(opts) { return this.#post('excel-to-pdf', opts) }
  pptToPdf(opts) { return this.#post('ppt-to-pdf', opts) }
  convertImage(opts) { return this.#post('convert-image', opts, { output_format: opts.outputFormat, quality: opts.quality }) }
  compress(opts) { return this.#post('compress', opts, { target_kb: opts.targetKb, target_mode: opts.targetMode }) }
  compressImage(opts) { return this.#post('compress-image', opts, { target_kb: opts.targetKb, target_mode: opts.targetMode, quality: opts.quality }) }
  htmlToPdf(opts) { return this.#post('html-to-pdf', opts, { page_size: opts.pageSize }) }
  pdfToExcel(opts) { return this.#post('pdf-to-excel', opts) }
  ocrPdf(opts) { return this.#post('ocr-pdf', opts, { language: opts.language }) }
  pdfToText(opts) { return this.#post('pdf-to-text', opts) }
  resizeImage(opts) { return this.#post('resize-image', opts, { width: opts.width, height: opts.height }) }
  watermarkPdf(opts) { return this.#post('watermark-pdf', opts, { text: opts.text, opacity: opts.opacity }) }
  pdfToWord(opts) { return this.#post('pdf-to-word', opts) }
  wordToPdf(opts) { return this.#post('word-to-pdf', opts) }
  pdfToJpg(opts) { return this.#post('pdf-to-jpg', opts, { quality: opts.quality }) }
  pdfToPng(opts) { return this.#post('pdf-to-png', opts, { quality: opts.quality }) }
  jpgToPdf(opts) { return this.#post('jpg-to-pdf', opts) }
  pngToPdf(opts) { return this.#post('png-to-pdf', opts) }
}

module.exports = SmallPDF
module.exports.SmallPDF = SmallPDF
module.exports.SmallPDFError = SmallPDFError
