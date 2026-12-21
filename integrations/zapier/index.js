const base = 'https://smallpdf.us/api/v1'
const headers = bundle => ({ 'X-API-Key': bundle.authData.apiKey, 'Content-Type': 'application/json' })

async function test(z, bundle) {
  const response = await z.request({ url: base + '/templates', headers: headers(bundle) })
  response.throwForStatus()
  return { connected: true }
}

async function perform(z, bundle) {
  const { template_id, fields } = bundle.inputData
  let data
  try { data = JSON.parse(fields) } catch { throw Error('Enter valid JSON in Fields.') }
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw Error('Fields must be a JSON object.')
  const response = await z.request({
    method: 'POST', url: base + '/templates/render?format=json',
    headers: headers(bundle), body: JSON.stringify({ template_id, data }),
  })
  response.throwForStatus()
  const result = response.data
  if (!result.data || result.contentType !== 'application/pdf') throw Error('No PDF returned')
  const pdf = Buffer.from(result.data, 'base64')
  const file = await z.stashFile(pdf, pdf.length, 'document.pdf', 'application/pdf')
  return { file, size: pdf.length, template_id }
}

module.exports = {
  version: require('./package.json').version,
  platformVersion: require('zapier-platform-core').version,
  authentication: {
    type: 'custom', test,
    fields: [{ key: 'apiKey', label: 'SmallPDF.us API Key', type: 'password', required: true }],
  },
  creates: {
    render_pdf: {
      key: 'render_pdf', noun: 'PDF',
      display: { label: 'Generate PDF', description: 'Generates a PDF from a SmallPDF.us template.' },
      operation: {
        perform,
        inputFields: [
          { key: 'template_id', label: 'Template ID', required: true, default: 'receipt' },
          { key: 'fields', label: 'Fields', type: 'text', required: true, helpText: 'A JSON object matching the template fields.' },
        ],
        outputFields: [{ key: 'file', type: 'file' }, { key: 'size', type: 'integer' }, { key: 'template_id' }],
        sample: { file: 'https://smallpdf.us/demos/input.pdf', size: 170900, template_id: 'receipt' },
      },
    },
  },
}
