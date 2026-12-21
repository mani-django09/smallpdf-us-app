const { test } = require('node:test')
const assert = require('node:assert/strict')
const { SmallPdfUs } = require('./n8n/nodes/SmallPdfUs.node')
const { SmallPdfUsApi } = require('./n8n/credentials/SmallPdfUsApi.credentials')
const app = require('./zapier')
test('Zapier platform validates the compiled app', () => {
  const schema = require('./zapier/node_modules/zapier-platform-core/src/tools/schema')
  assert.deepEqual(schema.validateApp(schema.prepareApp({...app})), [])
})

const data = {customer:'Test',amount:25,date:'Jan 1'}
const result = { data: Buffer.from('%PDF-test').toString('base64'), contentType:'application/pdf', size:9 }
const url = 'https://smallpdf.us/api/v1/templates/render?format=json'

test('n8n node uses credentials, pairs items and delivers binary PDFs', async () => {
  assert.equal(new SmallPdfUsApi().authenticate.properties.headers['X-API-Key'],'={{$credentials.apiKey}}')
  const [items] = await new SmallPdfUs().execute.call({
    getInputData: () => [{},{},{}],
    getNodeParameter: (k,i) => ({fields:[JSON.stringify(data),data,'invalid'][i], templateId:'receipt',binaryField:'pdf'})[k],
    continueOnFail: () => true,
    helpers: {
      httpRequestWithAuthentication: async (name, options) => {
        assert.equal(name,'smallPdfUsApi')
        assert.equal(options.url,url)
        assert.deepEqual(options.body,{template_id:'receipt',data})
        return result
      },
      prepareBinaryData: async bytes => bytes.toString(),
    },
  })
  assert.deepEqual(items.map(i => i.pairedItem.item),[0,1,2])
  assert.equal(items[0].binary.pdf,'%PDF-test')
  assert.equal(items[1].binary.pdf,'%PDF-test')
  assert.ok(items[2].json.error)
})

test('Zapier app validates credentials and returns a file action', async () => {
  const bundle = { authData:{apiKey:'example'},inputData:{template_id:'receipt',fields:JSON.stringify(data)} }
  const z = {
    request: async req => {
      assert.equal(req.headers['X-API-Key'],'example')
      if (req.method === 'POST') {
        assert.equal(req.url,url)
        assert.deepEqual(JSON.parse(req.body),{template_id:'receipt',data})
      } else assert.equal(req.url,'https://smallpdf.us/api/v1/templates')
      return {throwForStatus(){},data:result}
    },
    stashFile: async (bytes,size,name,type) => {
      assert.equal(bytes.toString(),'%PDF-test')
      assert.equal(size,9)
      assert.equal(name,'document.pdf')
      assert.equal(type,'application/pdf')
      return 'stored'
    },
  }
  await app.authentication.test(z,bundle)
  const run = app.creates.render_pdf.operation.perform
  assert.equal((await run(z,bundle)).file,'stored')
  bundle.inputData.fields = '[]'
  await assert.rejects(run(z,bundle),/JSON object/)
})
