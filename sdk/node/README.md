# SmallPDF.us Node.js SDK

Version 0.6.0 adds pdfInfo (read JSON.parse(result.data.toString())), thumbnail
(page and size), extractPages, deletePages, reorderPages (pages such as "2,1"),
pageNumbers (start and position), excelToPdf, pptToPdf and convertImage
(outputFormat jpg, png or webp). All take a file path in the file option.
For compress and compressImage, set targetMode to "strict" with targetKb to
receive HTTP 422 TARGET_UNREACHABLE instead of a result above the limit.

Node.js 20+ with built-in fetch. Install the downloaded package using
`npm install ./smallpdf-us-sdk-0.6.0.tgz` or run `npm install ./sdk/node`
from the repository root. Set SMALLPDF_API_KEY in the server environment.

```js
import { SmallPDF, SmallPDFError } from '@smallpdf-us/sdk'

const client = new SmallPDF({ timeoutMs: 300000 })
try {
  const result = await client.compress({ file: 'input.pdf', targetKb: 200, output: 'result.pdf' })
  console.log(result.size, result.contentType, result.targetReached)
} catch (error) {
  if (!(error instanceof SmallPDFError)) throw error
  console.error(error.status, error.code)
}
```

CommonJS also supports `const { SmallPDF } = require('@smallpdf-us/sdk')`.
Each method takes an options object. Omit output to receive a Buffer in
result.data. With output the SDK streams to a temporary file, replaces the
destination on success and returns result.output. Choose a private folder.
Headers use lowercase names. Check targetReached even on success.

- merge, jpgToPdf, pngToPdf take files (ordered array of local paths).
- split takes file and optional pages such as "1,3-5". Without pages it returns ZIP.
- rotate takes file and optional angle (90, 180, 270).
- protect takes file and password.
- compress and compressImage take file and optional targetKb (5–500000).
  compressImage also supports quality (10–95) without a target.
- wordToPdf and pdfToWord take file and return PDF and DOCX respectively.
- pdfToJpg and pdfToPng take file and optional quality (standard, high, maximum)
  and return ZIP.

Files must be up to 100 MiB each. Client options include apiKey, baseUrl
(trusted v1 URL) and timeoutMs. Redirects and automatic retries are disabled.
Local file and validation errors use native exceptions.
See [API reference](https://smallpdf.us/developers/) for quotas and error codes.

## Background jobs

```js
const job = await client.submit('merge', { files: ['a.pdf', 'b.pdf'], webhook: false })
const info = await client.getJob(job.job_id)
if (info.status === 'completed') await client.download(job.job_id, { output: 'merged.pdf' })
```

Poll every two seconds until completed or failed. Use the same key. Set
webhook to true after configuring a receiver in the dashboard. Results expire
55 minutes after processing. The submit operation uses the hyphenated API name.

## Batch conversions

```js
const batch = await client.batch('rotate', { files: ['one.pdf', 'two.pdf'], angle: 90 })
const info = await client.getBatch(batch.batch_id)
if (['completed', 'partial'].includes(info.status)) {
  await client.downloadBatch(info.batch_id, { output: 'results.zip' })
}
await client.downloadBatch(info.batch_id, { report: true, output: 'report.csv' })
```

Poll every two seconds until completed, partial or failed. Use groups: [2, 3]
to merge five PDFs into two outputs. For retryOf: info.batch_id, upload
one replacement per failed item in the original order (a group for merge).
Up to 100 files and 100 MiB total. Batch links expire 55 minutes after submission.

Version 0.4 supports HTML to PDF, PDF to Excel, searchable OCR (eng or eng+hin), PDF text extraction, image resizing and text watermarks. Use the same operation names with submit or batch.

Run a workflow with `await client.workflow({ file: "input.pdf", steps: ["rotate", "watermark-pdf"], angle: 90, text: "DRAFT", output: "result.pdf" })`. Set `background: true` and omit output for an async job.
