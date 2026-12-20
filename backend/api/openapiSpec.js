// api/openapiSpec.js
// Builds an OpenAPI 3.0 spec for the public PDF API. Served at
// GET /api/v1/openapi.json — import this URL into RapidAPI (or any API
// gateway / Postman) to publish the endpoints.

const SERVER_URL = process.env.PUBLIC_API_URL || 'https://smallpdf.us/api/v1'

// Compact endpoint catalogue. file/files → binary multipart fields.
const extraFields = {
  page_size: { type: 'string', enum: ['a4', 'letter'], default: 'a4' },
  language: { type: 'string', enum: ['eng', 'eng+hin'], default: 'eng' },
  width: { type: 'integer', minimum: 1, maximum: 8192 },
  height: { type: 'integer', minimum: 1, maximum: 8192 },
  text: { type: 'string', minLength: 1, maxLength: 100, pattern: '^[ -~]+$', default: 'CONFIDENTIAL' },
  opacity: { type: 'integer', minimum: 1, maximum: 100, default: 25 },
}

const EPS = [
  { id: 'html-to-pdf', tag: 'Convert', summary: 'HTML to PDF', desc: 'Static UTF-8 .html or .htm file up to 2 MiB. Basic inline CSS and tables, no scripts, images or external resources. Up to 100 pages.', file: true, fields: { page_size: extraFields.page_size }, returns: 'application/pdf' },
  { id: 'pdf-to-excel', tag: 'Convert', summary: 'PDF to Excel', desc: 'Extract PDF tables to XLSX. Up to 100 pages. Run OCR on scans first.', file: true, returns: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' },
  { id: 'ocr-pdf', tag: 'Convert', summary: 'OCR PDF', desc: 'Make scanned pages searchable. Up to 20 pages. Pages with existing text are preserved.', file: true, fields: { language: extraFields.language }, returns: 'application/pdf' },
  { id: 'pdf-to-text', tag: 'Convert', summary: 'PDF to text', desc: 'Extract embedded text as UTF-8 from up to 500 pages.', file: true, returns: 'text/plain' },
  { id: 'resize-image', tag: 'Optimize', summary: 'Resize image', desc: 'Fit inside width and/or height, preserving aspect ratio and JPEG, PNG or WebP format. Set at least one dimension. Maximum 8192 px on each side.', file: true, fields: { width: extraFields.width, height: extraFields.height }, returns: 'image/jpeg' },
  { id: 'watermark-pdf', tag: 'Organize', summary: 'Watermark PDF', desc: 'Add diagonal ASCII text to all pages. Up to 500 pages. Opacity in percent.', file: true, fields: { text: extraFields.text, opacity: extraFields.opacity }, returns: 'application/pdf' },
  { id: 'merge', tag: 'Organize', summary: 'Merge PDFs', desc: 'Combine two or more PDFs into one document.', multi: 'files', returns: 'application/pdf' },
  { id: 'split', tag: 'Organize', summary: 'Split PDF', desc: 'Split a PDF into pages (ZIP) or extract a page range (PDF).', file: true, fields: { pages: { type: 'string', desc: 'Optional range e.g. "1,3,5-7". Omit to split every page.' } }, returns: 'application/zip' },
  { id: 'rotate', tag: 'Organize', summary: 'Rotate PDF', desc: 'Rotate every page by 90, 180 or 270 degrees.', file: true, fields: { angle: { type: 'string', desc: '90, 180 or 270. Default 90.' } }, returns: 'application/pdf' },
  { id: 'compress', tag: 'Optimize', summary: 'Compress PDF', desc: 'Reduce PDF file size. Lossless by default; with target_kb, images are downsampled until the PDF fits under that size (e.g. 100 KB for upload forms). Response headers: X-Original-Size, X-Compressed-Size, X-Target-Reached, X-Min-Size-KB (smallest possible size when the target cannot be reached).', file: true, fields: { target_kb: { type: 'integer', desc: 'Optional. Maximum output size in KB (5-500000), e.g. 100.' } }, returns: 'application/pdf' },
  { id: 'compress-image', tag: 'Optimize', summary: 'Compress Image', desc: 'Compress a JPG, PNG or WebP image (same format out). With target_kb you get the sharpest image under that size: quality is lowered first, then the pixel size. Ideal for photo and signature uploads with a KB limit. Response headers: X-Original-Size, X-Compressed-Size, X-Target-Reached, X-Image-Width, X-Image-Height.', file: true, fields: { target_kb: { type: 'integer', desc: 'Optional. Maximum output size in KB (5-500000), e.g. 50.' }, quality: { type: 'integer', desc: 'Optional, used when target_kb is not set: 10-95, default 75.' } }, returns: 'image/jpeg' },
  { id: 'protect', tag: 'Secure', summary: 'Protect PDF', desc: 'Encrypt a PDF with AES-256 password protection.', file: true, fields: { password: { type: 'string', required: true, desc: 'Password required to open the file.' } }, returns: 'application/pdf' },
  { id: 'pdf-to-word', tag: 'Convert', summary: 'PDF to Word', desc: 'Convert a PDF to an editable Word (.docx) document.', file: true, returns: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' },
  { id: 'word-to-pdf', tag: 'Convert', summary: 'Word to PDF', desc: 'Convert a Word document to PDF.', file: true, returns: 'application/pdf' },
  { id: 'pdf-to-jpg', tag: 'Convert', summary: 'PDF to JPG', desc: 'Render each PDF page to a JPG image (ZIP).', file: true, fields: { quality: { type: 'string', desc: 'standard | high | maximum' } }, returns: 'application/zip' },
  { id: 'pdf-to-png', tag: 'Convert', summary: 'PDF to PNG', desc: 'Render each PDF page to a PNG image (ZIP).', file: true, fields: { quality: { type: 'string', desc: 'standard | high | maximum' } }, returns: 'application/zip' },
  { id: 'jpg-to-pdf', tag: 'Convert', summary: 'JPG to PDF', desc: 'Combine JPG images into a single PDF.', multi: 'files', returns: 'application/pdf' },
  { id: 'png-to-pdf', tag: 'Convert', summary: 'PNG to PDF', desc: 'Combine PNG images into a single PDF.', multi: 'files', returns: 'application/pdf' },
]

const requestIdHeader = { description: 'Account conversion request ID. Search completed requests in dashboard analytics.', schema: { type: 'string', format: 'uuid' } }

function errorResponse(desc) {
  return {
    description: desc,
    headers: { "X-Request-Id": requestIdHeader },
    content: { 'application/json': { schema: { type: 'object', properties: { request_id: { type: 'string', format: 'uuid' }, error: { type: 'string' }, code: { type: 'string' } } } } },
  }
}

const billingHeaders = {
  "X-Request-Id": requestIdHeader,
  'X-API-Billing': { schema: { type: 'string', enum: ['plan', 'credits', 'sandbox'] } },
  'X-Credit-Cost': { description: 'Prepaid credits per successful item.', schema: { type: 'integer' } },
  'X-Credits-Available': { description: 'Available prepaid credits before reservation.', schema: { type: 'integer' } },
}

function successResponse(e) {
  const binary = { schema: { type: 'string', format: 'binary' } }
  const content = { [e.returns]: binary }
  if (e.id === 'split') content['application/pdf'] = binary
  if (e.id === 'compress-image' || e.id === 'resize-image') {
    content['image/png'] = binary
    content['image/webp'] = binary
  }
  content['application/json'] = { schema: {
    type: 'object',
    properties: {
      success: { type: 'boolean' }, filename: { type: 'string' }, contentType: { type: 'string' },
      size: { type: 'integer', description: 'Byte count before Base64 encoding.' },
      data: { type: 'string', format: 'byte' },
    },
  } }
  const headers = {
    ...billingHeaders,
    'X-RateLimit-Limit': { schema: { type: 'integer' } },
    'X-RateLimit-Remaining': { description: 'Available calls before this conversion.', schema: { type: 'integer' } },
    'X-RateLimit-Period': { description: 'UTC calendar month, YYYY-MM.', schema: { type: 'string' } },
  }
  if (e.id.startsWith('compress')) {
    for (const name of ['X-Original-Size', 'X-Compressed-Size', 'X-Target-KB']) headers[name] = { schema: { type: 'integer' } }
    headers['X-Target-Reached'] = { schema: { type: 'boolean' } }
    if (e.id === 'compress') headers['X-Min-Size-KB'] = { schema: { type: 'integer' } }
    else for (const name of ['X-Image-Width', 'X-Image-Height']) headers[name] = { schema: { type: 'integer' } }
  }
  return { description: 'Processed file or Base64 JSON when requested.', content, headers }
}

function buildSpec() {
  const job = { description: 'Conversion status. Poll with the submitting key.', content: {
    'application/json': { schema: { type: 'object', properties: {
      job_id: { type: 'string', format: 'uuid' }, status: { type: 'string', enum: ['queued','processing','completed','failed'] },
      queue_position: { type: 'integer', nullable: true }, code: { type: 'string', nullable: true },
      status_url: { type: 'string' }, download_url: { type: 'string', nullable: true },
      expires_at: { type: 'integer', format: 'int64', nullable: true, description: 'Unix milliseconds' },
      webhook: { type: 'string', nullable: true },
    } } },
  } }
  const paths = {}
  const idempotency = { name: 'Idempotency-Key', in: 'header', schema: { type: 'string', maxLength: 128 },
    description: 'Prepaid only. Use a unique value per request. Pending or charged duplicates return 409.' }
  for (const e of EPS) {
    const props = {}
    const required = []

    if (e.multi) {
      props[e.multi] = { type: 'array', minItems: 1, maxItems: 100, items: { type: 'string', format: 'binary' }, description: 'Repeat the files field in order. Maximum 100 MiB per file.' }
      required.push(e.multi)
    }
    if (e.file) {
      props.file = { type: 'string', format: 'binary', description: 'The input file.' }
      required.push('file')
    }
    for (const [k, v] of Object.entries(e.fields || {})) {
      props[k] = extraFields[k] || { type: v.type || 'string', description: v.desc || '' }
      if (k === 'password') Object.assign(props[k], { format: 'password', writeOnly: true, minLength: 1 })
      if (k === 'target_kb') Object.assign(props[k], { minimum: 5, maximum: 500000 })
      if (k === 'angle') Object.assign(props[k], { enum: ['90', '180', '270'], default: '90' })
      if (k === 'quality') Object.assign(props[k], e.id === 'compress-image'
        ? { minimum: 10, maximum: 95, default: 75 }
        : { enum: ['standard', 'high', 'maximum'], default: 'standard' })
      if (v.required) required.push(k)
    }

    paths['/' + e.id] = {
      post: {
        tags: [e.tag],
        'x-credits-per-output': require('./creditRates')['/' + e.id],
        summary: e.summary,
        description: e.desc,
        operationId: e.id.replace(/-/g, '_'),
        parameters: [
          idempotency,
          { in: 'query', name: 'async', schema: { type: 'boolean' }, description: 'Return HTTP 202 with a job ID. Direct API keys only. Omit JSON response mode.' },
          { in: 'query', name: 'webhook', schema: { type: 'boolean' }, description: 'With async=true, notify the configured dashboard webhook.' },
          { in: 'header', name: 'X-Response-Format', schema: { type: 'string', enum: ['json'] }, description: 'Optional. Request Base64 JSON instead of binary.' },
          { in: 'query', name: 'format', schema: { type: 'string', enum: ['json'] }, description: 'Alternative to X-Response-Format.' },
        ],
        requestBody: {
          required: true,
          content: { 'multipart/form-data': { schema: { type: 'object', properties: props, required,
            ...(e.id === 'resize-image' ? { anyOf: [{ required: ['width'] }, { required: ['height'] }] } : {}),
          } } },
        },
        responses: {
          200: successResponse(e),
          202: { ...job, headers: billingHeaders },
          402: errorResponse('Insufficient prepaid credits'),
          409: errorResponse('Duplicate prepaid request'),
          400: errorResponse('Invalid input.'),
          401: errorResponse('Missing or invalid API key.'),
          403: errorResponse('Account suspended.'),
          422: errorResponse('Upload rejected by scanner.'),
          429: errorResponse('Monthly quota or daily sandbox limit exceeded.'),
          500: errorResponse('Processing error.'),
          503: errorResponse('Conversion queue full or queue wait expired.'),
        },
      },
    }
  }

  const base = paths['/rotate'].post
  const outputs = Object.assign({}, ...Object.keys(require('./workflows').formats).map(op => paths['/' + op].post.responses[200].content))
  const { 'x-credits-per-output': fixedCost, ...common } = base
  paths['/workflows'] = { post: {
    ...common, operationId: 'run_workflow', summary: 'Chain 2–5 compatible operations',
    description: 'One file. Distinct steps in order. One monthly call or the sum of step credits on success. No batch mode.',
    parameters: [...base.parameters, { name: 'steps', in: 'query', required: true, style: 'form', explode: false,
      schema: { type: 'array', minItems: 2, maxItems: 5, uniqueItems: true, items: { type: 'string', enum: Object.keys(require('./workflows').formats) } },
      example: ['rotate','watermark-pdf'] }],
    requestBody: { required: true, content: { 'multipart/form-data': { schema: {
      type: 'object', required: ['file'], properties: { ...extraFields, file: { type: 'string', format: 'binary' },
        angle: { type: 'integer', enum: [90,180,270] }, quality: { type: 'integer', minimum: 10, maximum: 95 },
        target_kb: { type: 'integer', minimum: 5, maximum: 500000 }, password: { type: 'string', format: 'password', writeOnly: true } },
    } } } },
    responses: { ...base.responses, 200: { ...base.responses[200], content: outputs }, 413: errorResponse('Intermediate too large') },
  } }

  const parameters = [{ in: 'path', name: 'id', required: true, schema: { type: 'string', format: 'uuid' } }]
  const batchSchema = {
    type: 'object',
    properties: {
      batch_id: { type: 'string', format: 'uuid' },
      status: { type: 'string', enum: ['queued', 'processing', 'completed', 'partial', 'failed'] },
      total: { type: 'integer' }, completed: { type: 'integer' }, failed: { type: 'integer' },
      progress: { type: 'integer', minimum: 0, maximum: 100 },
      status_url: { type: 'string' }, csv_url: { type: 'string' }, zip_url: { type: 'string', nullable: true },
      expires_at: { type: 'integer', format: 'int64', description: 'Unix milliseconds' },
      items: { type: 'array', items: { allOf: [job.content['application/json'].schema,
        { type: 'object', properties: { index: { type: 'integer', minimum: 1 }, inputs: { type: 'integer' } } }] } },
    },
  }
  const batchResponse = { description: 'Batch status. Poll with the same key.', content: { 'application/json': { schema: batchSchema } } }
  // OpenAPI requires identical template names for GET and POST at this depth.
  paths['/batches/{operationOrId}'] = { post: {
    operationId: 'submit_batch', summary: 'Submit an asynchronous batch (100 MiB total)',
    parameters: [
      { name: 'operationOrId', in: 'path', required: true, description: 'Conversion operation', schema: { type: 'string', enum: EPS.map(e => e.id) } },
      idempotency,
      { name: 'webhook', in: 'query', schema: { type: 'boolean' }, description: 'One signed event when all items settle.' },
      { name: 'retry_of', in: 'query', schema: { type: 'string', format: 'uuid' }, description: 'Send replacements for the failed items in order.' },
    ],
    requestBody: { required: true, content: { 'multipart/form-data': { schema: {
      type: 'object', required: ['files'], properties: {
        files: { type: 'array', minItems: 1, maxItems: 100, items: { type: 'string', format: 'binary' } },
        groups: { type: 'string', description: 'Comma-separated group sizes. Required for merge, optional for image to PDF.', example: '2,3' },
        target_kb: { type: 'integer', minimum: 5, maximum: 500000 },
        pages: { type: 'string' }, quality: { type: 'string' }, angle: { type: 'integer' },
        ...extraFields,
        password: { type: 'string', format: 'password', writeOnly: true },
      },
    } } } },
    responses: { 202: { ...batchResponse, headers: billingHeaders }, 400: errorResponse('Invalid operation, input or group sizes'), 401: errorResponse('Invalid key'),
      402: errorResponse('Insufficient prepaid credits for the full batch'),
      404: errorResponse('Original batch missing'), 409: errorResponse('Invalid retry or duplicate request'), 413: errorResponse('Batch too large'),
      422: errorResponse('Upload rejected'), 429: errorResponse('Insufficient calls for this batch') },
  } }
  for (const [suffix, operationId, type] of [['', 'get_batch'], ['/result', 'batch_zip', 'application/zip'], ['/report.csv', 'batch_report', 'text/csv']]) {
    const target = suffix ? '/batches/{id}' + suffix : '/batches/{operationOrId}'
    paths[target] = { ...paths[target], get: { operationId,
      parameters: suffix ? parameters : [{ ...parameters[0], name: 'operationOrId', description: 'Batch ID' }], responses: {
      200: type ? { description: 'Batch download', content: { [type]: { schema: { type: 'string', format: 'binary' } } } } : batchResponse,
      401: errorResponse('Invalid key'), 404: errorResponse('Missing or expired batch'),
      ...(suffix === '/result' ? { 409: errorResponse('No results available') } : {}),
    } } }
  }
  paths['/jobs/{id}'] = { get: { operationId: 'get_job', summary: 'Read async status', parameters,
    responses: { 200: job, 401: errorResponse('Invalid key'), 404: errorResponse('Missing or expired') } } }
  paths['/jobs/{id}/result'] = { get: { operationId: 'download_job', summary: 'Download a completed job', parameters,
    responses: { 200: { description: 'Binary result', content: { '*/*': { schema: { type: 'string', format: 'binary' } } } },
      401: errorResponse('Invalid key'), 404: errorResponse('Missing or expired'), 409: errorResponse('No result available') } } }
  return {
    openapi: '3.0.3',
    info: {
      title: 'SmallPDF.us PDF API',
      version: '1.2.0',
      description: 'Merge, split, rotate, compress, password-protect and convert PDF, Word and image files via a simple REST API. Authenticate with the X-API-Key header.',
      contact: { name: 'SmallPDF.us', url: 'https://smallpdf.us/developers' },
    },
    servers: [{ url: SERVER_URL }],
    tags: [
      { name: 'Organize', description: 'Merge, split and rotate' },
      { name: 'Convert', description: 'PDF ⇄ Word, JPG, PNG' },
      { name: 'Optimize', description: 'Compress' },
      { name: 'Secure', description: 'Password protection' },
    ],
    components: {
      securitySchemes: {
        ApiKeyAuth: { type: 'apiKey', in: 'header', name: 'X-API-Key' },
      },
    },
    security: [{ ApiKeyAuth: [] }],
    paths,
  }
}

module.exports = { buildSpec }
