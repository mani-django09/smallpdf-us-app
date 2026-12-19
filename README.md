# SmallPDF.us — free online PDF and image tools

**[SmallPDF.us](https://smallpdf.us/)** is a free web app for everyday PDF and image jobs. Open the site, drop a file, download the result. No installation, no watermarks, and the main tools work without an account.

🔗 **Website: https://smallpdf.us/**

## Tools

| Tool | What it does |
|---|---|
| [Compress PDF](https://smallpdf.us/compress-pdf/) | Shrink PDF file size without visibly losing quality |
| [Merge PDF](https://smallpdf.us/merge-pdf/) | Combine several PDFs into one document |
| [Split PDF](https://smallpdf.us/split-pdf/) | Extract pages or split a PDF into parts |
| [Rotate PDF](https://smallpdf.us/rotate-pdf/) | Rotate pages and save the PDF |
| [PDF to Word](https://smallpdf.us/pdf-to-word/) | Convert PDF to an editable DOCX |
| [Word to PDF](https://smallpdf.us/word-to-pdf/) | Convert DOC/DOCX to PDF |
| [PDF to Excel](https://smallpdf.us/pdf-to-excel/) | Pull tables out of a PDF into XLSX |
| [Excel to PDF](https://smallpdf.us/excel-to-pdf/) | Convert spreadsheets to PDF |
| [PDF to PowerPoint](https://smallpdf.us/pdf-to-ppt/) | Turn PDF pages into PPTX slides |
| [PowerPoint to PDF](https://smallpdf.us/ppt-to-pdf/) | Convert PPT/PPTX to PDF |
| [PDF to JPG](https://smallpdf.us/pdf-to-jpg/) · [PDF to PNG](https://smallpdf.us/pdf-to-png/) | Render PDF pages as images |
| [JPG to PDF](https://smallpdf.us/jpg-to-pdf/) · [PNG to PDF](https://smallpdf.us/png-to-pdf/) | Turn images into a PDF |
| [Compress Image](https://smallpdf.us/compress-image/) | Reduce JPG/PNG/WebP size |
| [HEIC to JPG](https://smallpdf.us/heic-to-jpg/) · [HEIC to PNG](https://smallpdf.us/heic-to-png/) | Convert iPhone photos |
| [WebP to PNG](https://smallpdf.us/webp-to-png/) · [PNG to WebP](https://smallpdf.us/png-to-webp/) | Convert between web image formats |
| [OCR PDF](https://smallpdf.us/ocr-pdf/) | Make scanned PDFs searchable |
| [Edit PDF](https://smallpdf.us/edit-pdf/) | Add text and annotations |
| [Redact PDF](https://smallpdf.us/redact-pdf/) | Permanently black out sensitive information |
| [Protect PDF](https://smallpdf.us/protect-pdf/) · [Unlock PDF](https://smallpdf.us/unlock-pdf/) | Add or remove a PDF password |

The site supports 14 languages: English, Deutsch, Español, Français, Italiano, Português, Bahasa Indonesia, 日本語, Tiếng Việt, हिन्दी, العربية, Türkçe, Русский and Polski. See [plans and pricing](https://smallpdf.us/pricing/) for higher limits.

## Translations

Run `npm run check:locales` from `frontend/` to check all translations against English.

Edit homepage copy in `frontend/messages/<locale>/homepage.json`, including the upload area and FAQs. Keep shared labels in `common.json`. Register page-specific namespaces in `frontend/lib/i18nLoader.js` and load them in the page's `getStaticProps`. Run `node frontend/scripts/check-locale.js hi` to compare Hindi keys, placeholders and HTML tags with English. Replace `hi` with the locale you edited.

## Backend layout

Start the API with `npm start` from `backend/`. The API and workers use the same
working directory because several converters use relative upload paths.

| Location | Responsibility |
|---|---|
| [server.js](backend/server.js) | Express setup, authentication, queue wiring, maintenance and process startup |
| [routes/index.js](backend/routes/index.js) | Registers tool handlers in order for both the API and workers |
| [routes/](backend/routes/) | Tool, download, admin, blog, health and contact endpoints |
| [services/](backend/services/) | Shared file, PDF, image, OCR, Office and child process helpers |
| [middleware/fileValidation.js](backend/middleware/fileValidation.js) | Upload validation before conversion |
| [pdf_to_excel_converter.py](backend/pdf_to_excel_converter.py) | PDF table extraction and the scanned-document fallback using OCR word data |

For a new web conversion, follow [mergePdf.js](backend/routes/mergePdf.js).
Use `conversionPost` so queueing and guest deletion apply, and register the
module in `routes/index.js`. Keep the conversion handler last. The distributed
queue runs the preceding middleware in the API process and the handler in the
worker. Check [guestDelete.js](backend/guestDelete.js) when adding a new output
layout, including any archives and metadata created at download time.

Run `node --test backend/tests/serverRoutes.test.cjs backend/tests/guestDelete.test.js backend/tests/fileRetention.test.js`
from the repository root. The server test uses an isolated temporary copy,
generates PDFs, checks the merged page order and verifies guest deletion.
It also checks My Files ownership, downloads, deletion and expiry timestamps
for all five plans and a lapsed Pro subscription. The failed-input tests
run against disposable copies of the diagnostic storage middleware.

The [GitHub Actions workflow](.github/workflows/tests.yml) runs the Node and
real-file suites on Ubuntu for pushes, pull requests and manual runs. The
Linux queue test launches its own Redis process on a private Unix socket.
No production database, Redis credentials or account secrets are needed.

## Playwright browser tests

Install the backend and frontend dependencies and the conversion tools listed
below. From the repository root, run

```sh
python -m pip install -r backend/tests/browser-requirements.txt
python -m playwright install chromium
npm --prefix frontend run test:browser
```

To run individual tools, append their page names, for example
`npm --prefix frontend run test:browser -- merge-pdf rotate-pdf`.
Set `PW_CHANNEL=chrome` to use an installed Chrome instead of Playwright
Chromium. Use a single run at a time. The test uses the first available
localhost port among 3006, 3002, 3001 and 3000 and an isolated Next.js
build directory. PDF previews use the site's PDF.js scripts from cdnjs.

The [browser suite](backend/tests/browser.py) discovers tool download pages
and the image compression presets. It starts a disposable backend, generates
sample documents and opens a fresh guest context per tool. It checks the
downloaded file, confirms Delete Now and verifies the API response and disk
cleanup. Add the appropriate sample and interaction for any new tool.

## Testing real files

Use Node 22.20 or later, a Python 3 environment with the `python` command,
LibreOffice (`soffice`), Ghostscript and qpdf. Install the backend and frontend
dependencies first. From the repository root, run

```sh
python -m pip install -r backend/tests/requirements.txt
npm --prefix backend run test:all
```

- `npm --prefix backend test` runs the Node tests. The BullMQ integration test
  requires Linux and Redis as described in [queue operations](backend/deploy/README.md).
- `npm --prefix backend run test:tools` runs the [real-file suite](backend/tests/real_files.py).
  A full run compares the successfully exercised routes with the web conversion
  endpoints in `backend/routes/`. Add a test when registering a new tool.
- For one case, run `python backend/tests/real_files.py Conversions.test_pdf_to_excel`.

The suite starts a loopback API on a temporary port with an isolated SQLite
database, uploads and OCR data. It generates sample files locally and uses the
actual converters. It resets only the temporary guest conversion counter between
requests. Batch tests check the guest limit and log in to a disposable Pro
account to verify ZIP output and My Files deletion. Other cases check guest
deletion after download. The input files and server logs are temporary.

Checks include PDF text and page order, rotation, redaction, password handling,
OCR search text, image formats and size targets, spreadsheet cells, Word text,
PowerPoint slide order and multi-page archives. This suite tests the HTTP API.
Browser rendering and production worker deployment require separate checks.

## Conversion queue

Production runs BullMQ with a dedicated Redis instance and two independent worker services on the same Linux VPS. See [queue operations](backend/deploy/README.md) for installation, testing and rollback. With `CONVERSION_ENGINE` unset, local development uses the in-process queue without Redis.

The web tools and developer API share the pool. Each request, including a batch, occupies one slot. Uploads, validation, virus scans and individual operations inside a batch have separate resource costs.

Set these variables in the backend environment and restart the server to apply changes.

| Variable | Default | Purpose |
|---|---|---|
| `CONVERSION_CONCURRENCY` | 2, or 1 on a single CPU | Maximum simultaneous conversion handlers |
| `CONVERSION_QUEUE_SIZE` | 20 | Maximum waiting requests. Use 0 to reject immediately when busy. |
| `CONVERSION_QUEUE_WAIT_MS` | 30000 | Maximum wait before processing starts, in milliseconds |

Verified paid plans get a five-second head start in the waiting order. The browser progress stream reports the current waiting position starting at 1. Leaving the queue aborts the upload request. The server removes waiting work when it sees the disconnect. Work already running keeps its slot until it finishes.

HTTP 503 with `QUEUE_FULL` or `QUEUE_TIMEOUT` means processing never started. Retry after the delay in the `Retry-After` header. The server does not automatically replay requests. Check `GET /api/health` for aggregate queue counts since process startup.

Keep reverse proxy timeouts above the queue wait plus conversion time and forward client disconnects. The production configuration uses one HTTP API process. Redis persists scheduling tickets, but a restart of the API interrupts open HTTP requests. Clients must resubmit interrupted requests.

Run `node --test backend/tests/conversionQueue.test.js backend/tests/conversionProgress.test.js frontend/scripts/postWithProgress.test.cjs` from the repository root.

## Chrome extension

The [`extension/`](extension/) folder contains a small Chrome extension that opens the tools above in one click.

## Privacy

Uploaded files are processed on the server and removed automatically after a short time. Read the full [privacy policy](https://smallpdf.us/privacy/).

## Built with

Next.js (React) frontend, Node.js / Express backend, SQLite, Ghostscript, qpdf, LibreOffice, pikepdf and Tesseract for the conversions.

---

Made by [Manikant Yadav](https://github.com/mani-django09). Website: [smallpdf.us](https://smallpdf.us/).
