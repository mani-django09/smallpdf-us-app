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
