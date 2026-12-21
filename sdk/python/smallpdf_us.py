"""SmallPDF.us v1 client. Inputs are local paths. No automatic retries."""
from __future__ import annotations

from contextlib import ExitStack
from dataclasses import dataclass
import os
from pathlib import Path
from tempfile import NamedTemporaryFile
from urllib.parse import urlsplit
from uuid import UUID

import httpx


class SmallPDFError(Exception):
    def __init__(self, message, code, status=None, headers=None):
        super().__init__(message)
        self.code = code
        self.status = status
        self.headers = dict(headers or {})


@dataclass(frozen=True)
class Result:
    data: bytes | None
    output: Path | None
    size: int
    content_type: str
    headers: dict[str, str]

    @property
    def target_reached(self) -> bool | None:
        value = self.headers.get("x-target-reached")
        return None if value is None else value == "true"


_TYPES = {
    "pdf-info": {"application/json"},
    "thumbnail": {"image/png"},
    "convert-image": {"image/jpeg", "image/png", "image/webp"},
    "pdf-to-text": {"text/plain"},
    "pdf-to-excel": {"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"},
    "resize-image": {"image/jpeg", "image/png", "image/webp"},
    "pdf-to-jpg": {"application/zip"},
    "pdf-to-png": {"application/zip"},
    "pdf-to-word": {"application/vnd.openxmlformats-officedocument.wordprocessingml.document"},
    "compress-image": {"image/jpeg", "image/png", "image/webp"},
}


def _save(response, destination):
    """Publish only complete results, even if the connection breaks."""
    if destination is None:
        data = response.read()
        if not data:
            raise SmallPDFError("Empty result", "INVALID_RESPONSE", 200)
        return data, len(data)
    with NamedTemporaryFile(dir=destination.parent, delete=False) as stream:
        temp = Path(stream.name)
        try:
            for chunk in response.iter_bytes():
                stream.write(chunk)
            size = stream.tell()
            if not size:
                raise SmallPDFError("Empty result", "INVALID_RESPONSE", 200)
            stream.close()
            temp.replace(destination)
            return None, size
        finally:
            stream.close()
            temp.unlink(missing_ok=True)


class SmallPDF:
    def __init__(self, api_key=None, *, base_url="https://smallpdf.us/api/v1", timeout=300):
        self._key = api_key if api_key is not None else os.getenv("SMALLPDF_API_KEY")
        if not self._key or not self._key.strip():
            raise ValueError("Set SMALLPDF_API_KEY or pass api_key")
        url = urlsplit(base_url)
        local = url.scheme == "http" and url.hostname in ("localhost", "127.0.0.1", "::1")
        if not url.hostname or url.username is not None or url.query or url.fragment or (url.scheme != "https" and not local):
            raise ValueError("Use an HTTPS API URL or local test server")
        self.base_url = base_url.rstrip("/")
        self.timeout = timeout

    def workflow(self, file, steps, *, output=None, background=False, webhook=False, **options):
        if not isinstance(steps, (list, tuple)) or not 2 <= len(steps) <= 5 or not all(
                isinstance(s, str) and s.isascii() and s.replace("-", "").isalpha() for s in steps):
            raise ValueError("Expected 2 to 5 operation names")
        if background and output is not None:
            raise ValueError("Specify output when downloading the job")
        if options.keys() - {"language", "width", "height", "angle", "password", "quality", "text", "opacity", "target_kb", "page_size"}:
            raise ValueError("Unknown workflow parameter")
        return self._post("workflows", file, output, background=background, webhook=webhook, steps=steps, **options)

    def submit(self, operation, paths, *, webhook=False, **params):
        """Submit an endpoint name such as 'merge' with paths and API field names."""
        return self._submit(operation, paths, webhook, params)

    def batch(self, operation, files, *, groups=None, retry_of=None, webhook=False, **params):
        return self._submit(operation, files, webhook, params, batch=True, groups=groups, retry_of=retry_of)

    def get_batch(self, batch_id):
        return self._post("batches/" + str(UUID(batch_id)), None, None)

    def download_batch(self, batch_id, *, output=None, report=False):
        suffix = "/report.csv" if report else "/result"
        return self._post("batches/" + str(UUID(batch_id)) + suffix, None, output)

    def _submit(self, operation, paths, webhook, params, *, batch=False, groups=None, retry_of=None):
        if operation not in {'pdf-info', 'thumbnail', 'extract-pages', 'delete-pages', 'reorder-pages', 'page-numbers',
                             'excel-to-pdf', 'ppt-to-pdf', 'convert-image',
                             'html-to-pdf', 'pdf-to-excel', 'ocr-pdf', 'pdf-to-text', 'resize-image', 'watermark-pdf',
                             "merge", "rotate", "protect", "compress", "compress-image", "split",
                             "pdf-to-jpg", "pdf-to-png", "pdf-to-word", "word-to-pdf", "jpg-to-pdf", "png-to-pdf"}:
            raise ValueError("Unknown conversion")
        if params.keys() - {"angle", "password", "quality", "target_kb", "pages", "width", "height", "text", "opacity", "page_size", "language",
                            "page", "size", "start", "position", "output_format", "target_mode"}:
            raise ValueError("Unknown API parameter")
        if groups is not None:
            params["groups"] = ",".join(map(str, groups))
        return self._post(operation, paths, None, background=True, webhook=webhook, batch=batch, retry_of=retry_of, **params)

    def get_job(self, job_id):
        return self._post("jobs/" + str(UUID(job_id)), None, None)

    def download(self, job_id, *, output=None):
        return self._post("jobs/" + str(UUID(job_id)) + "/result", None, output)

    def _post(self, endpoint, paths, output, *, background=False, webhook=False, batch=False, retry_of=None, **params):
        reading = endpoint.startswith(("jobs/", "batches/"))
        download = reading and endpoint.endswith(("/result", "/report.csv"))
        multi = batch or endpoint in ("merge", "jpg-to-pdf", "png-to-pdf")
        if multi and isinstance(paths, (str, bytes, os.PathLike)):
            raise TypeError("Pass a list of file paths")
        files = [] if reading else ([Path(p) for p in paths] if multi else [Path(paths)])
        if not reading and not 1 <= len(files) <= 100:
            raise ValueError("Provide 1 to 100 files")
        dest = Path(output) if output is not None else None
        if dest and (dest.resolve() in [p.resolve() for p in files] or dest.is_dir() or not dest.parent.is_dir()):
            raise ValueError("Choose a separate output file in an existing directory")
        steps = params.pop("steps") if endpoint == "workflows" else None
        fields = {k: str(v) for k, v in params.items() if v is not None}
        if endpoint == "protect" and not fields.get("password"):
            raise ValueError("A PDF password is required")
        types = _TYPES.get(steps[-1] if steps else endpoint, {"application/pdf"})
        if endpoint == "split" and not fields.get("pages", "").strip():
            types = {"application/zip"}
        if download:
            types = {"application/pdf"}.union(*_TYPES.values())
            if endpoint.startswith("batches/"):
                types = {"text/csv"} if endpoint.endswith(".csv") else {"application/zip"}
        suffix = ("?async=true" + ("&webhook=true" if webhook else "")) if background else ""
        if steps:
            suffix += ("&" if suffix else "?") + "steps=" + ",".join(steps)
        if batch:
            endpoint = "batches/" + endpoint
            if retry_of is not None:
                suffix += "&retry_of=" + str(UUID(retry_of))
            if sum(path.stat().st_size for path in files) > 100 * 1024**2:
                raise ValueError("Batch exceeds 100 MiB")
        try:
            with ExitStack() as stack:
                parts = []
                for path in files:
                    if not path.is_file() or not 0 < path.stat().st_size <= 100 * 1024**2:
                        raise ValueError("Each file must be non-empty and at most 100 MiB")
                    handle = stack.enter_context(path.open("rb"))
                    parts.append(("files" if multi else "file", (path.name, handle)))
                with httpx.stream("GET" if reading else "POST", self.base_url + "/" + endpoint + suffix,
                                  data=fields or None, files=parts or None,
                                  headers={"X-API-Key": self._key}, timeout=self.timeout,
                                  follow_redirects=False) as response:
                    status = response.status_code
                    if status != (202 if background else 200):
                        response.read()
                        try:
                            body = response.json()
                        except ValueError:
                            body = {}
                        if not isinstance(body, dict):
                            body = {}
                        raise SmallPDFError(body.get("error") or f"HTTP {status}",
                                            body.get("code") or "HTTP_ERROR", status, response.headers)
                    mime = response.headers.get("content-type", "").split(";")[0].strip().lower()
                    if (background or (reading and not download)) and mime == "application/json":
                        response.read()
                        return response.json()
                    if mime not in types:
                        raise SmallPDFError("Unexpected output type", "INVALID_RESPONSE", status)
                    data, size = _save(response, dest)
                    return Result(data, dest, size, mime, dict(response.headers))
        except httpx.TimeoutException as exc:
            raise SmallPDFError("Request timed out", "TIMEOUT") from exc
        except httpx.RequestError as exc:
            raise SmallPDFError("Request failed", "NETWORK_ERROR") from exc

    def merge(self, files, *, output=None):
        return self._post("merge", files, output)

    def split(self, file, *, pages=None, output=None):
        return self._post("split", file, output, pages=pages)

    def rotate(self, file, *, angle=90, output=None):
        return self._post("rotate", file, output, angle=angle)

    def protect(self, file, *, password, output=None):
        return self._post("protect", file, output, password=password)

    def pdf_info(self, file, *, output=None):
        return self._post("pdf-info", file, output)

    def thumbnail(self, file, *, page=1, size=320, output=None):
        return self._post("thumbnail", file, output, page=page, size=size)

    def extract_pages(self, file, *, pages, output=None):
        return self._post("extract-pages", file, output, pages=pages)

    def delete_pages(self, file, *, pages, output=None):
        return self._post("delete-pages", file, output, pages=pages)

    def reorder_pages(self, file, *, pages, output=None):
        return self._post("reorder-pages", file, output, pages=pages)

    def page_numbers(self, file, *, start=1, position="bottom-center", output=None):
        return self._post("page-numbers", file, output, start=start, position=position)

    def excel_to_pdf(self, file, *, output=None):
        return self._post("excel-to-pdf", file, output)

    def ppt_to_pdf(self, file, *, output=None):
        return self._post("ppt-to-pdf", file, output)

    def convert_image(self, file, *, output_format="webp", quality=None, output=None):
        return self._post("convert-image", file, output, output_format=output_format, quality=quality)

    def compress(self, file, *, target_kb=None, target_mode=None, output=None):
        return self._post("compress", file, output, target_kb=target_kb, target_mode=target_mode)

    def compress_image(self, file, *, target_kb=None, quality=None, target_mode=None, output=None):
        return self._post("compress-image", file, output, target_kb=target_kb, quality=quality, target_mode=target_mode)

    def html_to_pdf(self, file, *, page_size="a4", output=None):
        return self._post("html-to-pdf", file, output, page_size=page_size)

    def pdf_to_excel(self, file, *, output=None):
        return self._post("pdf-to-excel", file, output)

    def ocr_pdf(self, file, *, language="eng", output=None):
        return self._post("ocr-pdf", file, output, language=language)

    def pdf_to_text(self, file, *, output=None):
        return self._post("pdf-to-text", file, output)

    def resize_image(self, file, *, width=None, height=None, output=None):
        return self._post("resize-image", file, output, width=width, height=height)

    def watermark_pdf(self, file, *, text="CONFIDENTIAL", opacity=25, output=None):
        return self._post("watermark-pdf", file, output, text=text, opacity=opacity)

    def pdf_to_word(self, file, *, output=None):
        return self._post("pdf-to-word", file, output)

    def word_to_pdf(self, file, *, output=None):
        return self._post("word-to-pdf", file, output)

    def pdf_to_jpg(self, file, *, quality=None, output=None):
        return self._post("pdf-to-jpg", file, output, quality=quality)

    def pdf_to_png(self, file, *, quality=None, output=None):
        return self._post("pdf-to-png", file, output, quality=quality)

    def jpg_to_pdf(self, files, *, output=None):
        return self._post("jpg-to-pdf", files, output)

    def png_to_pdf(self, files, *, output=None):
        return self._post("png-to-pdf", files, output)
