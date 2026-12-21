# Developer API integration checks

Run `npm ci --ignore-scripts` inside `integrations/zapier`. From the repository root run
`node --test integrations/automation.test.cjs` to check the Zapier app schema and mock both adapters.
Run `python integrations/automation_release.py --build` to package the n8n node and Zapier CLI app.
Omit --build to check download contents against the source. See each adapter's README for installation.

Run `python integrations/release.py` from the repository root. It checks the
published ZIP against the two plugin source files and checks the n8n webhook,
connection, credentials configuration, upload and binary response settings.
After editing the PHP plugin or its readme, run
`python integrations/release.py --build` to replace the ZIP.

Run `python -X utf8 backend/tests/real_files.py Conversions.test_workflow_integrations`
with the backend conversion dependencies installed. It uses the template's
multipart fields against a temporary local API and inspects the resulting PDF.
These checks do not run WordPress or n8n.

## Staging smoke tests

Both integrations send the document to smallpdf.us. Use a synthetic one-page
PDF under 2 MiB and a sandbox key. Keep keys out of the exported files.

1. Install `frontend/public/integrations/smallpdf-us.zip` on a test WordPress
   site. Activate it and set `SMALLPDF_US_API_KEY` in wp-config.php. As an
   administrator, open Tools → SmallPDF.us and verify the Sandbox label.
   Run Watermark and compress with the mark TEST. Open the download and
   confirm TEST appears on the page. Check that a subscriber cannot access
   the tool.
2. Import `frontend/public/integrations/smallpdf-n8n.json` into n8n. Assign
   separate Header Auth credentials to the webhook (X-Test-Secret) and HTTP
   node (X-API-Key). Keep the workflow inactive. Listen for a test event
   and send the PDF to the test URL. For example, in PowerShell with the
   test URL and inbound secret in environment variables, run
   `curl.exe --fail -H "X-Test-Secret: $env:TEST_SECRET" -F "file=@sample.pdf" -o result.pdf "$env:TEST_URL"`.
   Verify the output opens as a PDF and contains CONFIDENTIAL. Repeat with
   the inbound header omitted and check that the API node never runs.
3. Confirm the two successful requests appear as sandbox calls in the API
   console and live usage is unchanged. Remove the test credentials.
