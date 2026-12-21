const fs = require('node:fs/promises')
const path = require('node:path')
const rates = require('./creditRates')

// Single-input, buffered operations only. Terminal outputs cannot feed another step.
const formats = {
  'html-to-pdf': ['html', 'pdf'], 'word-to-pdf': ['word', 'pdf'],
  'ocr-pdf': ['pdf', 'pdf'], rotate: ['pdf', 'pdf'], compress: ['pdf', 'pdf'],
  'watermark-pdf': ['pdf', 'pdf'], protect: ['pdf', 'locked'],
  'pdf-to-excel': ['pdf', 'xlsx'], 'pdf-to-text': ['pdf', 'txt'],
  'resize-image': ['image', 'image'], 'compress-image': ['image', 'image'],
}

function valid(steps) {
  return Array.isArray(steps) && steps.length >= 2 && steps.length <= 5 && new Set(steps).size === steps.length &&
    steps.every((op, i) => typeof op === 'string' && Object.hasOwn(formats, op) && (!i || formats[steps[i-1]][1] === formats[op][0]))
}

function parse(req, res, next) {
  if (req.savedWorkflowId) return next()
  const value = req.query.steps
  const steps = typeof value === 'string' ? value.split(',') : []
  if (!valid(steps)) {
    return res.status(400).json({ code: 'BAD_WORKFLOW', error: 'Use 2–5 distinct, compatible operations in the steps query.' })
  }
  req.workflow = { steps, cost: steps.reduce((sum, op) => sum + rates['/' + op], 0) }
  next()
}

function prepare(req, res, next) {
  for (const [field, value] of Object.entries(req.workflow.options || {})) {
    if (req.body[field] === undefined) req.body[field] = value
  }
  // Persist only validated operation names in the queue payload.
  req.body.workflowSteps = req.workflow.steps
  next()
}

// Run inside a single queue slot. Each step reuses its route's converter,
// without another HTTP request, queue admission or billing reservation.
function runner(handlers, makeWork, sendBinary) {
  return async (req, res) => {
    const steps = req.body.workflowSteps
    let work, file = req.file, index = 0
    try {
      if (!file?.size) return res.status(400).json({ error: 'Upload one non-empty file.', code: 'BAD_INPUT' })
      work = makeWork()
      for (; index < steps.length; index++) {
        const op = steps[index]
        const headers = {}
        let output, error
        const sink = {
          statusCode: 200,
          status(code) { this.statusCode = code; return this },
          set(name, value) { headers[name.toLowerCase()] = value; return this },
          send(bytes) { output = bytes },
          json(body) { error = body },
        }
        await handlers.get('/' + op)({
          file, body: req.body, headers: {}, query: {}, meterUsage: async () => {},
        }, sink)
        if (error) return res.status(sink.statusCode).json({ ...error, step: index + 1, operation: op })
        const mime = headers['content-type']
        const name = /filename="([\w.-]+)"/.exec(headers['content-disposition'])?.[1]
        if (!Buffer.isBuffer(output) || !output.length || !mime || !name) throw Error('Missing step output')
        if (index === steps.length - 1) {
          res.set('X-Workflow-Steps', steps.join(','))
          await req.meterUsage()
          return sendBinary(res, output, mime, name)
        }
        if (output.length > 100 * 1024 ** 2) return res.status(413).json({ code: 'WORKFLOW_SIZE', error: 'Intermediate output exceeds 100 MiB.', step: index + 1 })
        file = { path: path.join(work, index + path.extname(name)), originalname: name, size: output.length, mimetype: mime }
        await fs.writeFile(file.path, output, { flag: 'wx', mode: 0o600 })
      }
    } catch {
      if (!res.headersSent) res.status(500).json({ code: 'PROCESSING_ERROR', error: 'Workflow failed.', step: index + 1 })
    } finally {
      if (req.file) await fs.rm(req.file.path, { force: true }).catch(() => {})
      if (work) await fs.rm(work, { recursive: true, force: true }).catch(() => {})
    }
  }
}
module.exports = { formats, parse, prepare, runner, valid }
