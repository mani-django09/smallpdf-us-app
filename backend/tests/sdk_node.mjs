import assert from 'node:assert/strict'
import { readFile, stat } from 'node:fs/promises'
import { createRequire } from 'node:module'
import SmallPDF, { SmallPDFError } from '@smallpdf-us/sdk'

assert.equal(createRequire(import.meta.url)('@smallpdf-us/sdk').SmallPDF, SmallPDF)
const baseUrl = process.env.TEST_API
assert.match(baseUrl, /^http:\/\/127\.0\.0\.1:\d+\/api\/v1$/)
const client = new SmallPDF({ baseUrl })
const file = 'one.pdf'
const flow = await client.workflow({ file, steps: ['rotate','pdf-to-text'] })
assert.ok(flow.data.toString().includes('ALPHA'))
assert.ok((await client.rotate({ file })).data.toString('ascii', 0, 4) === '%PDF')
const cases = JSON.parse(await readFile('cases.json', 'utf8'))
for (const [i, [name, files, options, ext]] of cases.entries()) {
  const method = name.replace(/_([a-z])/g, (_, c) => c.toUpperCase())
  console.log('Node', method)
  const output = 'node-' + i + '.' + ext
  const input = Array.isArray(files) ? { files } : { file: files }
  const { target_kb: targetKb, page_size: pageSize, ...rest } = options
  if (rest.output_format) {
    rest.outputFormat = rest.output_format
    delete rest.output_format
  }
  const result = await client[method]({ ...input, ...rest, pageSize, targetKb, output })
  assert.equal(result.size, (await stat(output)).size)
  assert.equal(result.data, undefined)
  if (name === 'compress_image') assert.equal(typeof result.targetReached, 'boolean')
  const job = await client.submit(name.replaceAll('_', '-'), { ...input, ...rest, pageSize, targetKb })
  let info
  for (let n = 0; n < 600; n++) {
    info = await client.getJob(job.job_id)
    if (['failed', 'completed'].includes(info.status)) break
    await new Promise(resolve => setTimeout(resolve, 200))
  }
  assert.equal(info.status, 'completed', JSON.stringify(info))
  const asyncResult = await client.download(job.job_id, { output: 'async-' + output })
  assert.equal(asyncResult.size, info.size)
  const batch = await client.batch(name.replaceAll('_', '-'), {
    files: Array.isArray(files) ? files : [files], ...rest, pageSize, targetKb, groups: name === 'merge' ? [2] : undefined,
  })
  for (let n = 0; n < 600; n++) {
    info = await client.getBatch(batch.batch_id)
    if (info.progress === 100) break
    await new Promise(resolve => setTimeout(resolve, 200))
  }
  assert.equal(info.status, 'completed', JSON.stringify(info))
  await client.downloadBatch(batch.batch_id, { output: 'batch-node-' + i + '.zip' })
  assert.ok((await client.downloadBatch(batch.batch_id, { report: true })).data.includes('completed'))
}
await assert.rejects(new SmallPDF({ baseUrl, apiKey: 'invalid' }).rotate({ file, output: 'untouched.pdf' }),
  err => err instanceof SmallPDFError && err.status === 401 && err.code === 'BAD_API_KEY')
assert.equal(await readFile('untouched.pdf', 'utf8'), 'original')
