// Merge PDFs, shrink the result and password-protect it. Node 18+, no packages.
//   SMALLPDF_API_KEY=... node payslip-pack.mjs out.pdf "password" a.pdf b.pdf
import { readFile, writeFile } from "node:fs/promises"
import { basename } from "node:path"

const BASE = process.env.SMALLPDF_API_BASE || "https://smallpdf.us/api/v1"
const KEY = process.env.SMALLPDF_API_KEY
const [out, password, ...inputs] = process.argv.slice(2)
if (!KEY || !inputs.length) {
  console.error('Usage: SMALLPDF_API_KEY=... node payslip-pack.mjs out.pdf "password" a.pdf b.pdf')
  process.exit(1)
}

const pdf = (bytes) => new Blob([bytes], { type: "application/pdf" })

async function call(path, form) {
  const res = await fetch(BASE + path, {
    method: "POST",
    headers: { "X-API-Key": KEY },
    body: form,
    signal: AbortSignal.timeout(90_000),
  })
  if (!res.ok) {
    const body = await res.json().catch(() => ({}))
    throw new Error(`${path} failed: ${res.status} ${body.code || ""} ${body.error || ""}`)
  }
  return Buffer.from(await res.arrayBuffer())
}

const merge = new FormData()
for (const f of inputs) merge.append("files", pdf(await readFile(f)), basename(f))
let data = await call("/merge", merge)

const compress = new FormData()
compress.append("file", pdf(data), "merged.pdf")
data = await call("/compress", compress)

const protect = new FormData()
protect.append("file", pdf(data), "compressed.pdf")
protect.append("password", password)
data = await call("/protect", protect)

await writeFile(out, data)
console.log(`Saved ${out} (${data.length} bytes)`)
