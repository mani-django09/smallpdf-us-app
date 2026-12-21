const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { buildSpec } = require('../api/openapiSpec')

// The client module is dependency-free ESM in a Next project with no package type.
const src = fs.readFileSync(path.join(__dirname, '../../frontend/lib/playground.js'))
const helpers = import('data:text/javascript;base64,' + src.toString('base64'))

test('page operations, Office, image conversion and strict size limits agree across the API and playground', async () => {
  const { operations, optionsFor, outputName, example } = await helpers
  const { paths } = buildSpec()
  assert.equal(operations.length, 27)
  for (const id of ['extract-pages', 'delete-pages', 'reorder-pages']) {
    assert.ok(paths['/' + id].post.requestBody.content['multipart/form-data'].schema.required.includes('pages'))
    assert.deepEqual(optionsFor(id, { pages: '2, 1' }), { pages: '2,1' })
  }
  for (const id of ['excel-to-pdf', 'ppt-to-pdf']) assert.equal(paths['/' + id].post['x-credits-per-output'], 3)
  assert.equal(outputName('thumbnail', {}), 'thumbnail.png')
  assert.equal(outputName('pdf-info', {}), 'info.json')
  assert.equal(outputName('convert-image', { output_format: 'png' }), 'result.png')
  assert.deepEqual(optionsFor('convert-image', { output_format: 'png' }), { output_format: 'png' })
  for (const op of operations.filter(item => item.id.startsWith('compress'))) {
    const options = optionsFor(op.id, { target_kb: '100', target_mode: 'strict' })
    assert.match(example(op, options, [], 'Node SDK'), /targetMode: "strict"/)
    assert.match(example(op, options, [], 'Python SDK'), /target_mode="strict"/)
    assert.deepEqual(optionsFor(op.id, { target_kb: '100' }), { target_kb: '100' })
  }
})

test('playground covers the published endpoints and multipart fields', async () => {
  const { operations, example, optionsFor, languages, laravelConfig } = await helpers
  assert.deepEqual(languages, ['cURL', 'Node.js', 'Python', 'PHP', 'Laravel', 'Python SDK', 'Node SDK'])
  const { paths } = buildSpec()
  assert.deepEqual(operations.map(op => '/' + op.id).sort(), Object.keys(paths).filter(p => paths[p].post && p !== '/templates/render' && !p.startsWith('/workflows') && !p.startsWith('/batches/')).sort())
  assert.ok(paths['/templates/render'].post.requestBody.content['application/json'])
  assert.ok(paths['/jobs/{id}/result'].delete.responses[204])
  const saved = paths['/workflows/{workflowId}/run'].post
  assert.equal(saved.operationId, 'run_saved_workflow')
  assert.ok(saved.parameters.some(p => p.name === 'revision'))
  assert.ok(!saved.parameters.some(p => p.name === 'steps'))
  assert.deepEqual(operations.map(op => op.id).sort(), paths['/batches/{operationOrId}'].post.parameters[0].schema.enum.sort())
  assert.ok(paths['/batches/{operationOrId}'].get.responses[200])
  for (const op of operations) {
    const schema = paths['/' + op.id].post.requestBody.content['multipart/form-data'].schema
    const field = op.multi ? 'files' : 'file'
    assert.ok(schema.required.includes(field))
    const params = optionsFor(op.id, { password: 'never-disclose', pages: '1,3-5', target_kb: '200' })
    for (const name of Object.keys(params)) assert.ok(schema.properties[name])
    for (const lang of languages) {
      const code = example(op, params, [], lang) + (lang === 'Laravel' ? laravelConfig : '')
      if (lang.endsWith(' SDK')) {
        const method = lang === 'Python SDK' ? op.id.replaceAll('-', '_') : op.id.replace(/-([a-z])/g, (_, c) => c.toUpperCase())
        assert.ok(code.includes('client.' + method + '('))
        assert.ok(code.includes('SmallPDF'))
        if (op.id.startsWith('compress')) assert.ok(code.includes(lang === 'Python SDK' ? 'target_kb=200' : 'targetKb: 200'))
      } else {
        assert.ok(code.includes('/api/v1/' + op.id))
        assert.ok(code.includes('SMALLPDF_API_KEY'))
      }
      assert.ok(code.includes(field))
      assert.ok(!code.includes('never-disclose'))
      if (op.id === 'protect') assert.ok(code.includes('PDF_PASSWORD'))
      if (op.multi) assert.ok(code.includes('input2.'))
      if (lang === 'PHP' || lang === 'Laravel') {
        assert.equal(code.split("'" + field + "'").length - 1, op.multi ? 2 : 1)
        if (op.id === 'protect') assert.ok(code.includes('$password'))
        if (op.id.startsWith('compress')) assert.ok(code.includes("'200'"))
      }
    }
  }
})

test('OpenAPI documents alternate outputs, field limits and errors', () => {
  const { paths } = buildSpec()
  assert.ok(paths['/jobs/{id}/result'].get.responses[409])
  assert.ok(paths['/batches/{id}/report.csv'].get.responses[200].content['text/csv'])
  assert.ok(paths['/batches/{id}/result'].get.responses[200].content['application/zip'])
  for (const { post } of Object.values(paths).filter(p => p.post && !['render_template','submit_batch'].includes(p.post.operationId))) {
    assert.ok(post.responses[202])
    if (post.operationId === 'run_workflow') assert.equal(post.parameters.find(p => p.name === 'steps').schema.maxItems, 5)
    else if (post.operationId !== 'run_saved_workflow') assert.ok(post['x-credits-per-output'] > 0)
    assert.ok(post.parameters.some(p => p.name === 'webhook_id'))
    assert.ok(post.responses[402] && post.responses[409])
    assert.ok(post.responses[202].headers['X-Credit-Cost'])
    assert.ok(post.parameters.some(p => p.name === 'Idempotency-Key'))
    assert.equal(post.responses[200].content['application/json'].schema.properties.data.format, 'byte')
    assert.ok(post.responses[200].headers['X-RateLimit-Remaining'])
    for (const code of [400, 401, 403, 422, 429, 500, 503]) assert.ok(post.responses[code])
  }
  assert.ok(paths['/split'].post.responses[200].content['application/pdf'])
  assert.ok(paths['/compress-image'].post.responses[200].content['image/webp'])
  const props = paths['/compress-image'].post.requestBody.content['multipart/form-data'].schema.properties
  assert.equal(props.target_kb.maximum, 500000)
  assert.equal(props.quality.default, 75)
})

test('generated code uses safe paths, response formats and only applicable parameters', async () => {
  const { operations, example, optionsFor, outputName, fileExtension } = await helpers
  const op = operations.find(o => o.id === 'compress-image')
  const params = optionsFor(op.id, { quality: '85', target_kb: '50' })
  assert.deepEqual(params, { target_kb: '50' })
  assert.deepEqual(optionsFor(op.id, {}), { quality: '75' })
  assert.equal(fileExtension(op, { name: 'bad.pdf' }), null)
  const code = example(op, params, [{ name: 'private name.PNG' }], 'cURL')
  assert.match(code, /input\.png/)
  assert.match(code, /result\.png/)
  assert.doesNotMatch(code, /private/)
  assert.equal(outputName('split', {}), 'result.zip')
  assert.equal(outputName('split', { pages: '2' }), 'result.pdf')
  assert.equal(outputName('pdf-to-word', {}), 'result.docx')
  assert.equal(outputName('pdf-to-png', {}), 'result.zip')
})

test('document operations preserve output types, use valid samples and keep custom watermarks private', async () => {
  const { example, operations, optionsFor, outputName, languages } = await helpers
  const { paths } = buildSpec()
  for (const [id, type] of [['resize-image','image/webp'],['pdf-to-excel','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'],['pdf-to-text','text/plain']]) {
    assert.ok(paths['/' + id].post.responses[200].content[type])
  }
  assert.equal(outputName('pdf-to-text', {}), 'result.txt')
  assert.equal(outputName('pdf-to-excel', {}), 'result.xlsx')
  assert.deepEqual(optionsFor('resize-image', { height: '200' }), { height: '200' })
  for (const op of operations.filter(op => ['watermark-pdf','ocr-pdf','html-to-pdf'].includes(op.id))) {
    const opts = optionsFor(op.id, { text: 'Private draft', language: 'eng+hin', page_size: 'letter' })
    for (const lang of languages) {
      const code = example(op, opts, [], lang)
      assert.doesNotMatch(code, /Private draft|Check your parameters/)
      assert.ok(code.includes({ 'watermark-pdf': 'CONFIDENTIAL', 'ocr-pdf': 'eng+hin', 'html-to-pdf': 'letter' }[op.id]))
    }
  }
})
