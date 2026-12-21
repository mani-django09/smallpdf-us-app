# SmallPDF.us private Zapier app

Extract the archive. Use Node.js 22 and the Zapier Platform CLI. Run npm install and zapier validate. Sign in with zapier login, register a private app with zapier register (or link your existing app), then use zapier push to upload your private version.

Select Generate PDF in a test Zap. Connect a sandbox key with Render PDF templates access. Use receipt as Template ID and this Fields JSON:

    {"customer":"Acme","amount":"USD 100","date":"2026-12-20"}

Test the step and map File to the next action. To customize it, use your saved template ID and send exactly its fields. Properly JSON-encode dynamic values. Use live credentials only after verifying the output.

Each run sends data to SmallPDF.us. Zapier receives and stores the generated PDF. Each live success uses a monthly call or one prepaid credit. Review both services' retention settings before processing private data.
