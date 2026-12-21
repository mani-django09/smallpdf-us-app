# SmallPDF.us for self-hosted n8n

Install the downloaded archive with npm install /absolute/path/n8n-nodes-smallpdf-us-0.1.0.tgz in your n8n custom nodes directory (typically ~/.n8n/nodes). Restart n8n and add SmallPDF.us. This is a private community package.

Create a SmallPDF.us API credential using a sandbox key with Render PDF templates access. Select receipt and start with the supplied JSON fields. Run once and open the data binary output. Replace values with n8n expressions to generate one PDF per incoming item. For a custom design, supply the ID from the console and match the field names exactly.

Each input sends its fields to https://smallpdf.us and uses one sandbox attempt or one live call/credit on success. Check execution history retention before using customer data. Keep credentials out of JSON fields.
