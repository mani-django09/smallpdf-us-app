# PDF API examples: merge, compress and password-protect

Two small scripts that build one locked PDF from many, using the REST API at
https://smallpdf.us/developers (independent service, not affiliated with smallpdf.com).

Typical use: month-end payslip packs, invoice bundles, client report packs.

## Setup
1. Create a free account and an API key at https://smallpdf.us/developers
2. `export SMALLPDF_API_KEY=your_key`

## Run
    node payslip-pack.mjs pack.pdf "open-password" a.pdf b.pdf        # Node 18+
    pip install requests
    python payslip_pack.py pack.pdf "open-password" a.pdf b.pdf

Each run makes 3 API calls. The free plan includes 50 calls a month.

## Good to know
- `/compress` is lossless. Text-heavy PDFs may shrink a little; scans and photos usually do not.
- Errors come back as JSON with `error` and `code`. A 429 with `QUOTA_EXCEEDED` means the monthly quota is used up.
- Full endpoint list: https://smallpdf.us/api/v1/openapi.json

MIT licence.
