# SmallPDF.us Python SDK

Version 0.6.0 adds pdf_info (use json.loads(result.data)), thumbnail (page
and size), extract_pages, delete_pages, reorder_pages (pages such as "2,1"),
page_numbers (start and position), excel_to_pdf, ppt_to_pdf and convert_image
(output_format jpg, png or webp). Pass the file path as the first argument.
For compress and compress_image, set target_mode="strict" with target_kb to
receive HTTP 422 TARGET_UNREACHABLE instead of a result above the limit.

Python 3.10+ and httpx. Install the downloaded wheel with
`python -m pip install ./smallpdf_us-0.6.0-py3-none-any.whl` or run
`python -m pip install ./sdk/python` from the repository root.
Set SMALLPDF_API_KEY in the server environment.

```python
from smallpdf_us import SmallPDF, SmallPDFError

client = SmallPDF(timeout=300)
try:
    result = client.compress(file="input.pdf", target_kb=200, output="result.pdf")
    print(result.size, result.content_type, result.target_reached)
except SmallPDFError as error:
    print(error.status, error.code)
```

For memory output, omit output and read result.data (bytes). With output,
the SDK streams to a temporary file, replaces the destination on success
and returns result.output (Path). Pick a private output directory.
Headers use lowercase names. A missed compression target can still use one call.

- merge(files), jpg_to_pdf(files), png_to_pdf(files) take ordered lists of paths.
- split(file, pages="1,3-5") returns PDF. Omit pages for a ZIP.
- rotate(file, angle=90) accepts 90, 180 or 270.
- protect(file, password=...) requires a non-empty password.
- compress(file, target_kb=200) and compress_image(file, quality=75) accept
  optional target_kb (5–500000). Image quality (10–95) applies without a target.
- word_to_pdf(file) and pdf_to_word(file) return PDF and DOCX respectively.
- pdf_to_jpg(file, quality="high") and pdf_to_png(file) return ZIP.
  Quality can be standard, high or maximum.

All methods accept output as a keyword. Files are local paths up to 100 MiB
each. Use api_key, base_url (trusted v1 URL) and timeout (seconds per network
operation) to customize the client. Redirects and automatic retries are disabled.
Local file and validation errors use native exceptions. See
[API reference](https://smallpdf.us/developers/) for quotas and error codes.

## Background jobs

```python
job = client.submit("compress", "input.pdf", target_kb=200, webhook=False)
info = client.get_job(job["job_id"])
if info["status"] == "completed":
    client.download(job["job_id"], output="compressed.pdf")
```

Poll every two seconds until completed or failed. Use the same key. Set
webhook to True after configuring a receiver in the dashboard. Results expire
55 minutes after processing. Use hyphenated API names and multipart field names.

## Batch conversions

```python
batch = client.batch("rotate", ["one.pdf", "two.pdf"], angle=90)
info = client.get_batch(batch["batch_id"])
if info["status"] in ("completed", "partial"):
    client.download_batch(info["batch_id"], output="results.zip")
client.download_batch(info["batch_id"], report=True, output="report.csv")
```

Poll every two seconds until completed, partial or failed. Use groups=[2, 3]
to merge five PDFs into two outputs. For retry_of=info["batch_id"], upload
one replacement per failed item in the original order (a group for merge).
Up to 100 files and 100 MiB total. Batch links expire 55 minutes after submission.

Version 0.4 supports HTML to PDF, PDF to Excel, searchable OCR (eng or eng+hin), PDF text extraction, image resizing and text watermarks. Use the same operation names with submit or batch.

Run a workflow with `client.workflow("input.pdf", ["rotate", "watermark-pdf"], angle=90, text="DRAFT", output="result.pdf")`. Set `background=True` and omit output for an async job.
