---
title: Build a password-protected payslip pack with a PDF API (Node and Python)
published: false
tags: node, python, api, tutorial
---

Month end in a small company often looks like this: a folder of PDFs that has to become one file, not too heavy, and locked with a password before it is emailed. Doing that by hand is slow. Doing it with three libraries means installing qpdf or Ghostscript on every machine.

Here is the same job as three HTTP calls. I run the API used here (smallpdf.us), so read this as a maker's tutorial. It is not affiliated with smallpdf.com.

## The three calls

| Step | Endpoint | Form fields |
|---|---|---|
| Join the files | `POST /api/v1/merge` | `files` (repeat per PDF) |
| Optimise | `POST /api/v1/compress` | `file` |
| Lock | `POST /api/v1/protect` | `file`, `password` |

Every call is multipart, takes your key in the `X-API-Key` header and returns the finished file.

One honest note on step two: the compression is lossless. It tidies up the PDF structure and streams, so text documents may shrink a little and scanned pages usually will not. If you need to force a scan under 200 KB, this endpoint is not the tool.

## Node 18+, no packages

```js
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
```

## Python

```python
"""Merge PDFs, shrink the result and password-protect it. Needs: pip install requests

SMALLPDF_API_KEY=... python payslip_pack.py out.pdf "password" a.pdf b.pdf
"""
import os
import sys

import requests

BASE = os.environ.get("SMALLPDF_API_BASE", "https://smallpdf.us/api/v1")


def call(path, files, data=None):
    res = requests.post(
        BASE + path,
        headers={"X-API-Key": os.environ["SMALLPDF_API_KEY"]},
        files=files,
        data=data,
        timeout=90,
    )
    if not res.ok:
        raise SystemExit(f"{path} failed: {res.status_code} {res.text[:300]}")
    return res.content


def main():
    if len(sys.argv) < 4 or "SMALLPDF_API_KEY" not in os.environ:
        raise SystemExit(__doc__)
    out, password, *inputs = sys.argv[1:]

    parts = []
    for name in inputs:
        with open(name, "rb") as f:
            parts.append(("files", (os.path.basename(name), f.read(), "application/pdf")))
    pdf = call("/merge", parts)
    pdf = call("/compress", {"file": ("merged.pdf", pdf, "application/pdf")})
    pdf = call("/protect", {"file": ("compressed.pdf", pdf, "application/pdf")}, {"password": password})

    with open(out, "wb") as f:
        f.write(pdf)
    print(f"Saved {out} ({len(pdf)} bytes)")


if __name__ == "__main__":
    main()
```

## Errors and limits

Failures return JSON with `error` and `code`. Handle `429 QUOTA_EXCEEDED` separately from other errors, because retrying will not help. The free plan is 50 calls a month (each run above uses 3), which is enough to try it on real files.

Do not hard-code the password or the key. Read both from your secrets store.

Both scripts: https://github.com/mani-django09/pdf-api-examples

Docs and keys: https://smallpdf.us/developers
