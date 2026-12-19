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

## API status and incident monitoring

Open `/status/` for current health, local HTTP latency over the last hour,
30 UTC days of observed uptime and the latest 15 incident windows. The page
refreshes every 30 seconds. No account, API key or credit is required.

- `GET /api/status` serves the cached snapshot. Treat `unknown` as unavailable.
- `GET /api/status/ready` returns HTTP 200 for operational or degraded service,
  HTTP 503 on outage, missing data or data older than two minutes. Use this
  for monitoring. Keep `/api/health` as the separate process liveness check.
- The API process probes its own `/api/v1/openapi.json` at startup and every
  minute. The latency is local and excludes public DNS, CDN and upload time.
  A failed probe, failed database access or unavailable BullMQ worker pool
  signals an outage. HTTP latency above 1.5 seconds, queue saturation or
  80% backlog, unfinished jobs older than 15 minutes and webhook dispatch
  over two minutes late signal degraded service.
- Conversion health uses HTTP 2xx and 5xx results from direct-key requests
  and the playground over five minutes. With at least five results, 10% or
  more server failures mark degradation and 100% marks outage. Client
  errors are excluded. A small sample shows insufficient data.
- One SQLite row per minute stores service states and local latency only.
  The worst component determines the observed state. Uptime is the share
  of recorded checks without an outage. Degraded minutes count as available.
  Missing minutes are excluded. An incident ends at the first healthy check.
  A gap longer than two minutes interrupts the incident without assuming
  recovery. The local monitor cannot record samples during a host failure.

### Independent outage and recovery emails

Run `node statusWatcher.js` from `backend/` on an independent host under
a process supervisor with the existing Node dependencies installed.
Set `API_STATUS_ORIGIN` to the public origin (for example
`https://smallpdf.us`), `API_STATUS_ALERT_EMAIL` to the operator address
and `SMTP_USER`, `SMTP_PASS`, `SMTP_HOST`, `SMTP_PORT` for the sender.
Only provide monitoring credentials to this host. The web server does
not automatically run the watcher or send status emails.

The watcher checks readiness every minute with a 10-second timeout.
Two consecutive matching checks trigger a notification on a change
to degraded, outage or recovered. Network errors, invalid responses
and stale data count as outage. Delivery failures retry on the next
matching check. Alert state lives in memory and resets on watcher restart.
Run a single watcher per destination. Verify delivery with a staging
origin and test inbox before enabling production alerts.

## Developer API subscriptions

Visit `/api-pricing/` for the public catalog or `/account/api/#subscriptions`
to subscribe. The free option uses existing monthly website-plan calls.
Starter, Business and Enterprise have separate monthly and yearly credit
offers. All six prices are previews by default. A successful recurring
payment grants the full cycle's credits, including the entire annual
allowance on an annual payment. Credits carry over after cancellation.
Existing API keys keep their billing mode. Switch individual keys to
**Use credits** to spend the wallet.

### Enabling recurring checkout

1. Use an isolated staging database and matching Razorpay test credentials
   as described in the credit checkout section. Set both
   `API_CREDIT_CHECKOUT=test` and `API_SUBSCRIPTIONS=test`. A separate
   live database needs both values set to `live` to enable recurring sales.
   Keep credentials and webhook delivery available for existing renewals
   and refunds when disabling new sales.
2. Create dedicated INR plans on Razorpay with interval 1 and the desired
   monthly or yearly period. Under **Admin → Developer API → Subscription
   plans**, enter the corresponding plan ID, price in rupees, credits per
   payment and a reason. Publish only after reviewing the terms. The server
   verifies provider pricing and cadence. Every revision is retained.
   A new amount or credit allocation requires a new provider plan ID.
   Unpublishing stops new sales and preserves existing agreements.
3. On the signed `/api/payments/webhook` endpoint, enable
   `subscription.authenticated`, `subscription.activated`,
   `subscription.charged`, `subscription.updated`, `subscription.pending`,
   `subscription.halted`, `subscription.cancelled`, `subscription.completed`
   and the existing payment and refund events. The checkout signature
   confirms authorization. Only the charged event with a verified payment
   grants credits. Keep failed webhook deliveries under review and replay
   missed charged events through Razorpay. **Sync status** only queries
   subscription state and never grants credits.
4. Validate the first charge, renewal, plan change, cancellation and refund
   with test credentials before enabling live checkout. Agreements are
   created for up to 60 monthly or 5 annual payments. Plan changes are
   requested at cycle end. Unsupported payment methods may require ending
   renewal and subscribing again after the current cycle.

### Balance settings and invoices

Automatic top-up draws from an optional reserve funded with existing
credits. A debit crossing the chosen spendable threshold releases a
top-up from the reserve. No extra off-session card charges are made.
Set reserve to zero to release all remaining funds. Large batches must
fit the spendable amount before admission. The low-credit email uses
total wallet balance, including the reserve. It requires verified email
and SMTP credentials. The web process checks every minute, retries failed
delivery after 15 minutes and limits successful alerts to one per day.
The alert resets once the balance exceeds the threshold.

Payment history includes downloadable PDF invoices for settled packs
and subscription orders. These are payment records without GST tax
breakdowns. They are scoped to the authenticated buyer. Refunds adjust
the cumulative net amount. Test-mode documents are labelled TEST.

## Developer API administration

Sign in at `/admin/` and choose **Developer API**. The panel uses the admin
session for `/api/admin/dash/developer/*`. Account JWTs and developer keys
cannot authorize these operations.

- **Customers** searches by account ID, email, name or visible key prefix.
  Accounts with a key, wallet or order are listed. Open **Manage** to see
  remaining funds, reservations, recent ledger entries and key status.
- **Adjust credits** takes a signed integer up to one million in either
  direction. Deductions cannot consume reserved credits. Manual adjustments
  appear in the wallet and are excluded from sales. Enter a reason without
  secrets or file contents.
- **Block key** disables future authenticated requests, including polling
  and playground access. Accepted conversions continue. Unblocking cannot
  restore a revoked key. **Set limit** changes the threshold for this key
  against the shared account usage for the UTC month. Zero restores the
  plan default. Prepaid conversions continue to use the credit balance.
- **Revenue & payments** shows orders paid in the selected period and
  cumulative refunds on those orders. Figures are before fees and taxes.
  Unconfirmed orders are filtered by creation date. Test payments are
  labelled. Refunds are initiated through Razorpay.
- **Pack prices** edits INR prices for future orders only. Stored orders
  retain their amount and credits. Checkout still requires server configuration.
- **Usage review** flags keys over the last 15 minutes with at least 300
  recorded results, 10 quota or balance denials, or 50% client errors with
  at least 20 results. Successful batch items also count. Investigate before
  acting. No account is automatically blocked.
- **Audit log** records the administrator, reason, timestamp and before/after
  values. Changes use a unique request ID and expected prior value. The
  change and audit entry commit together. Check history before retrying
  an uncertain request. Payments and audit exports cover the displayed page.

## Developer API credits and billing

Manage per-key billing at `/account/api/#billing`. Monthly calls remain the
default. Opted-in keys share the account wallet. Each successful conversion
uses the rate in `backend/api/creditRates.js`. Rates are locked at reservation.
No automatic fallback, recurring debit or automatic top-up. HTTP 402 means
the wallet cannot fund every item. A prepaid `Idempotency-Key` (max 128
characters) prevents repeat charges per key while pending or after success.
Duplicates return HTTP 409. Use a new value for a partial batch retry.

Checkout is off by default. Review the proposed INR packs under
**Developer API → Pack prices** before enabling sales. Price defaults are
seeded once by `backend/api/credits.js` and stored in paise.
Use a separate database for test mode. Never carry test balances into live.
Set `API_CREDIT_CHECKOUT=test` or `live` with matching Razorpay
`RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET` and `RAZORPAY_WEBHOOK_SECRET`.
Use automatic capture and subscribe the existing `/api/payments/webhook`
to `payment.captured`, `order.paid` and `refund.processed` alongside
subscription events. Keep credentials configured for outstanding orders
and refunds even when disabling new sales. Reconcile unconfirmed payments
against Razorpay before asking customers to pay again.

Only verified captured payments credit a stored order. Refunds initiated in
Razorpay reverse the cumulative proportional credits rounded up. A negative
balance blocks new prepaid work until replenished. Back up the SQLite DB,
including the ledger, before migrating. Keep web and worker versions in sync.
Run `node --test backend/tests/serverRoutes.test.cjs` for the local fake
gateway integration test. No payment credentials are required for that test.

## Batch API

Submit a multipart POST to `/api/v1/batches/{operation}` with a direct API
key. Repeat the field `files` in input order. The batch shares the operation's
normal form settings. Upload at most 100 files and 100 MiB total. For
`merge`, send comma-separated group sizes in `groups` (e.g. `2,3` merges
five inputs into two outputs). Image-to-PDF can use the same grouping,
otherwise each file becomes an independent item. Scanning and admission
apply to the entire upload before any conversions start.

HTTP 202 returns a batch ID. Use the same key for these GET requests:

- `/api/v1/batches/{id}` lists ordered items, individual job URLs, counts
  and percentage settled. Poll every two seconds until completed, partial
  or failed. The index is one-based. No original file names are in this report.
- `/api/v1/batches/{id}/result` streams the completed outputs in a ZIP
  with numbered entries. HTTP 409 means no archive is available.
- `/api/v1/batches/{id}/report.csv` returns a snapshot including failures.

Each batch reserves all output calls or credits together. Only successful
items count. Two items per batch can enter the shared queue at a
time. Batch and item downloads expire 55 minutes after submission. The
existing 20-minute interruption cutoff applies to the whole batch.
To retry, POST the failed inputs in order with their settings and
`?retry_of={id}`. This creates a separate batch. The server checks the
operation, key and number of replacements, and does not retain source files
for retry. Add `webhook=true` to request one signed batch.completed,
batch.partial or batch.failed notification.

See `/developers/#batches`, the dashboard's Batch conversion option and
the SDK 0.3.0 examples for Python and Node.js.

## Async jobs and signed webhooks

Use a direct API key or the dashboard playground. Append `?async=true`
to a normal binary conversion POST. After authentication, upload and scanning,
HTTP 202 includes `job_id`, `status_url` and a Location header. Poll
`GET /api/v1/jobs/{id}` with the submitting key every two seconds. States
are queued (optional queue_position), processing, completed and failed.
Fetch the binary from `GET /api/v1/jobs/{id}/result` after completion.
Job reads do not consume quota. The account dashboard lists the latest
30 jobs at `/account/api/#jobs`. SDK 0.2.0 adds submit, get_job (Node getJob)
and download. Synchronous calls remain the default.

An accepted async job reserves credits or a call in its UTC submission month. A SQLite
trigger accounts for completion and records the terminal analytics row.
Failures release the reservation. Jobs use the existing conversion queue.
Keep `backend/async-results/` on persistent private storage with the API
database. The API process owns in-flight uploads. An interrupted conversion
is not replayed on restart. Unfinished jobs older than 20 minutes become
failed with code INTERRUPTED. Results expire 55 minutes after completion.
Cleanup runs every minute. Never expose the storage directory as static files.

Configure one receiver per account in Webhook settings. Send
`?async=true&webhook=true` to opt in per job. Set a stable server-side
`WEBHOOK_SIGNING_KEY` across API instances before enabling delivery.
The fallback is JWT_SECRET. Changing the root key changes all derived secrets.
Save the one-time receiver secret when configuring a URL. Changing or removing
the receiver cancels future delivery attempts for its previous configuration.
Use a public IPv4-resolvable HTTPS domain on port 443 without a query string
or credentials. Redirects are not followed.

Verify `X-SmallPDF-Signature` as `v1=` plus the lowercase hex HMAC-SHA256
of the ASCII timestamp header `X-SmallPDF-Timestamp`, a dot and the exact
JSON bytes, using the displayed secret as UTF-8 text. Check timestamp freshness
and deduplicate by the signed event ID before processing. See the verification
example at `/developers/#async`. The event is conversion.completed or
conversion.failed. Fetch the result separately with your key. Return HTTP
2xx within eight seconds. Delivery can repeat. Four retries are scheduled
after 15 seconds, 1 minute, 5 minutes and 15 minutes. The jobs table stores
delivery state and an expiring lease so another process can retry after a crash.

## Python and Node.js SDKs

Download the local packages from `/developers/#sdks` or install from
[Python source](sdk/python/README.md) and [Node.js source](sdk/node/README.md).
Both clients cover all 12 v1 conversions and read `SMALLPDF_API_KEY` on
the server. The dashboard and API reference generate SDK calls with the
selected parameters. No registry publication is required.

Run `python -m pip install "setuptools>=77" wheel` in a build environment,
then `python sdk/build.py` with npm available to rebuild both files in
`frontend/public/sdks`. Update the versioned filenames in the frontend
and tests when releasing a new version. Verify with
`python -X utf8 backend/tests/sdk_packages.py` after installing httpx,
backend dependencies and the real conversion test prerequisites. This
installs local artifacts offline into a disposable directory and checks
real files, failed authentication, and usage across all endpoints.

## Developer playground

Open `/account/api/#playground` after signing in. Select an active key and
an operation, choose files and run the conversion. Each successful run uses
one monthly API call or the displayed prepaid rate. Cancel stops the client waiting. A conversion that
already finished may still be counted.

The dashboard posts multipart data with the account JWT to
`/api/keys/playground/:keyId/:operation`. The backend verifies key ownership
and revocation before using the same conversion, metering and analytics path
as the public API. Generated cURL, Python and Node.js examples use the public
`/api/v1` routes, sample file paths and environment variables
(`SMALLPDF_API_KEY`, plus `PDF_PASSWORD` for protect).
Run `node backend/tests/playground.test.cjs` to check the operation catalogue
and code examples against the OpenAPI spec.

## API integration examples

The searchable reference at `/developers/#endpoints` and the playground
share `frontend/lib/playground.js`. Choose cURL, Python, Node.js, PHP
or Laravel. PHP snippets use Composer with Guzzle 7.5+ and write to the
script directory. Run them in a private directory outside the web root.
Laravel snippets go inside a controller method. Copy the configuration
entry from Quick start into the array in `config/services.php`, set the
environment variables and refresh cached configuration if applicable.
Use files in `storage/app/private/` for these examples.

Import `/api/v1/openapi.json` for the multipart schema and binary and JSON
response formats. Multi-file calls repeat the same `files` field. Send
`X-Response-Format: json` for a Base64-encoded result. Check the HTTP
status before writing any output and check `X-Target-Reached` separately
when requesting a maximum file size.

## Developer request analytics

After backend restart, authenticated first-party conversion requests populate
`api_requests` in SQLite. The account dashboard at `/account/api/` polls
`GET /api/keys/analytics?days=7` with the account JWT every 15 seconds while
visible. The supported periods are 7, 30 and 90 UTC calendar days including
today. Older requests cannot be reconstructed from monthly usage counters.

Counts include quota errors and disconnected clients (499). Successful
responses are HTTP 2xx. Duration covers API authentication through response
finish or disconnect, including upload and queue time. RapidAPI proxy calls
and invalid keys have no attributed account and are excluded. Usage for the
plan remains a separate account-wide monthly count. A per-key quota override
can change the effective limit for that key.

Only account and key IDs, route template, status, duration and completion time
are recorded alongside the row ID. Rows older than 90 days are purged on
startup and hourly. For verification, run `node --test backend/tests/serverRoutes.test.cjs`
and `python -X utf8 backend/tests/api_dashboard.py` from the root. The latter
uses the browser test dependencies and mock API responses.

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
