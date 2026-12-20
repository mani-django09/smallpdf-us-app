# SmallPDF conversion services

## Runtime

Deploy the complete backend source tree to the API and both workers together.
Include `routes/`, `services/`, `middleware/`, `guestDelete.js`, `fileRetention.js`
and `pdf_to_excel_converter.py` alongside `server.js`. Keep the backend directory
as the working directory. The API and workers need shared write access to
`data/guest-delete/` for temporary deletion tickets. Keep this directory outside
public static file mappings.

On startup, the API and workers wait for the SQLite schema, indexes, My Files
and API key tables. The users table is created automatically on a fresh
database. Existing user rows are preserved when adding the plan expiry and
Razorpay subscription columns. Only the API starts cleanup and reminder tasks.
Look for `Database schema ready` before the listener starts. A schema error
exits with status 1 before any cleanup runs.

Rate limiting groups IPv6 clients by /64. After deploying the normalized key
format, existing IPv6 counters under the old key format expire on their usual
schedule. IPv4 keys are unchanged.

One API process accepts uploads, checks permissions and limits, and enqueues a random ticket in BullMQ. Two systemd workers each handle one ticket at a time. Redis runs with AOF, a 64 MB data limit, no eviction and a private Unix socket. It does not listen on a TCP port. The host's general Redis instance is independent.

Workers share the backend's local upload paths and SQLite database. A private, single-use Unix socket carries the pending request data and HTTP response. Redis holds only scheduling metadata, deadlines and progress. The API keeps open requests in memory and sends SSE updates. Multiple physical hosts would require a different file store, database and transport.

Each queue ticket gets one attempt to avoid double billing. Worker or API failures may interrupt a request. Expired or abandoned tickets cannot retrieve inputs. The API rejects new submissions with HTTP 503 when workers are unavailable. Existing synchronous HTTP clients must retry interrupted work explicitly. Stale BullMQ locks can take up to the lock duration plus the stalled check to clear after a crash.

## Checks

- Run `node --test backend/tests/distributedQueue.test.cjs` on Linux with Node 24, the backend dependencies, redis-server and port 35119 available. This uses a temporary app copy, generated PDFs, isolated database and private Redis socket.
- Run `systemctl status smallpdf-redis smallpdf-worker@1 smallpdf-worker@2 be-smallpdf-backend`.
- Check `curl -fsS http://127.0.0.1:5011/api/health`. Expect `engine=bullmq`, `redis=true` and two workers. Worker counts refresh every three seconds. Queue counters reset when the API restarts.
- Check `redis-cli -s /run/smallpdf-queue/redis.sock ping`. Inspect worker logs with `journalctl -u smallpdf-worker@1 -u smallpdf-worker@2`.

## Deployment and rollback

Service files target the SmallPDF VPS under `/var/www/smallpdf.us`. Use the existing service accounts and Node 24 runtime. Install the pinned BullMQ and ioredis packages from the backend manifest. The production units also search `queue-deps/node_modules` to allow a separate dependency installation alongside the existing native modules.

1. Back up the backend source and SQLite database. Verify the staging integration test before switching.
2. Install `smallpdf-redis.service` and `smallpdf-worker@.service` under `/etc/systemd/system/`. Reload systemd, start Redis, verify its socket, then enable and start both worker instances. Confirm both report all conversion routes.
3. Once running and waiting counts are zero, install `bullmq.conf` under `/etc/systemd/system/be-smallpdf-backend.service.d/`, reload systemd and restart the API. Check health and verify a sample conversion and its downloaded output. Restart workers one at a time after future handler changes.
4. To roll back, drain the queue, move only the API's `bullmq.conf` drop-in outside the drop-in directory, reload systemd and restart the API. Confirm the in-process queue is serving requests before stopping the two workers and the dedicated Redis instance. Keep the database and Redis state intact.

## Document API worker dependencies

Deploy the API server and all conversion workers together before updating the developer console.
Include `api_documents.py` and `pdf_to_excel_converter.py` at the backend root, alongside `server.js`.
Set `PYTHON_BIN` to a Python interpreter with PyMuPDF (tested on 1.26.7), pdfplumber and openpyxl.
Check that the same interpreter and modules are available to the worker service account.
HTML conversion uses PyMuPDF Story and accepts static markup with limited inline styles.
OCR uses Ghostscript and the English and Hindi Tesseract models in the existing Node dependencies.
Keep the previous SDK downloads available for existing integrations.

Run `python -X utf8 backend/tests/sdk_packages.py` from the repository root with the test dependencies
installed to exercise both SDKs against a temporary API server. Verify one sandbox conversion per
new operation after rollout. Sandbox keys only support synchronous requests.
