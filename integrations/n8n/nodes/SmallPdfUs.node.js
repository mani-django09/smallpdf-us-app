class SmallPdfUs {
  constructor() {
    this.description = {
      displayName: 'SmallPDF.us', name: 'smallPdfUs', group: ['transform'], version: 1,
      description: 'Render a PDF from a template and JSON fields',
      defaults: { name: 'SmallPDF.us' }, inputs: ['main'], outputs: ['main'],
      credentials: [{ name: 'smallPdfUsApi', required: true }],
      properties: [
        { displayName: 'Template ID', name: 'templateId', type: 'string', default: 'receipt', required: true },
        { displayName: 'Fields', name: 'fields', type: 'json', required: true,
          default: '{"customer":"Acme","amount":"USD 100","date":"2026-12-20"}' },
        { displayName: 'Output Binary Field', name: 'binaryField', type: 'string', default: 'data', required: true },
      ],
    }
  }

  async execute() {
    const input = this.getInputData()
    const output = []
    for (let i = 0; i < input.length; i++) {
      try {
        const fields = this.getNodeParameter('fields', i)
        const data = typeof fields === 'string' ? JSON.parse(fields) : fields
        const template_id = this.getNodeParameter('templateId', i)
        const name = this.getNodeParameter('binaryField', i)
        const result = await this.helpers.httpRequestWithAuthentication.call(this, 'smallPdfUsApi', {
          method: 'POST', url: 'https://smallpdf.us/api/v1/templates/render?format=json',
          body: { template_id, data }, json: true,
        })
        if (!result.data || result.contentType !== 'application/pdf') throw Error('No PDF returned')
        const file = await this.helpers.prepareBinaryData(Buffer.from(result.data, 'base64'), 'document.pdf', 'application/pdf')
        output.push({ json: { template_id, size: result.size }, binary: { [name]: file }, pairedItem: { item:i } })
      } catch (error) {
        if (!this.continueOnFail()) throw error
        output.push({ json: { error: 'Template request failed' }, pairedItem: { item:i } })
      }
    }
    return [output]
  }
}
module.exports = { SmallPdfUs }
