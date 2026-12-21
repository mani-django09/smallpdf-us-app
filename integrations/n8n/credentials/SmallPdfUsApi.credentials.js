class SmallPdfUsApi {
  constructor() {
    this.name = 'smallPdfUsApi'
    this.displayName = 'SmallPDF.us API'
    this.properties = [{ displayName: 'API Key', name: 'apiKey', type: 'string', typeOptions: { password: true }, default: '', required: true }]
    this.authenticate = { type: 'generic', properties: { headers: { 'X-API-Key': '={{$credentials.apiKey}}' } } }
    this.test = { request: { method: 'GET', url: 'https://smallpdf.us/api/v1/templates' } }
  }
}
module.exports = { SmallPdfUsApi }
