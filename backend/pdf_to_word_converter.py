#!/usr/bin/env python3
"""
High-Fidelity PDF to Word Converter
Uses pdf2docx as primary engine (best layout preservation),
falls back to pdfplumber for table-heavy documents if needed.
"""

import sys
import os
import traceback


def is_scanned_pdf(pdf_path):
    """
    Returns True if the PDF has no extractable text (likely a scanned image PDF).
    Uses PyMuPDF (fitz) if available, otherwise assumes not scanned.
    """
    try:
        import fitz  # PyMuPDF
        doc = fitz.open(pdf_path)
        for page in doc:
            if page.get_text().strip():
                doc.close()
                return False
        doc.close()
        return True
    except ImportError:
        # PyMuPDF not available — assume not scanned, let pdf2docx try
        return False
    except Exception:
        return False


def convert_with_pdf2docx(pdf_path, docx_path, stream_tables=True):
    """
    Primary conversion using pdf2docx.
    Preserves: fonts, images, columns, tables, text positioning, colors.
    stream_tables=False: borderless tables become tab-aligned lines instead
    of guessed Word tables (see has_merged_rows).
    """
    from pdf2docx import Converter

    cv = Converter(pdf_path)
    cv.convert(
        docx_path,
        start=0,
        end=None,
        zero_based_index=False,
        multi_processing=False,
        cpu_count=1,
        # Improved accuracy settings
        debug=False,
        min_section_height=20,
        parse_stream_table=stream_tables,
    )
    cv.close()
    return True


def convert_with_pdfplumber_fallback(pdf_path, docx_path):
    """
    Fallback for table-heavy PDFs (payslips, invoices, reports).
    Uses pdfplumber + python-docx with precise formatting.
    """
    import pdfplumber
    from docx import Document
    from docx.shared import Pt, Cm, Inches, RGBColor
    from docx.enum.text import WD_ALIGN_PARAGRAPH
    from docx.enum.table import WD_TABLE_ALIGNMENT
    from docx.oxml.ns import nsdecls
    from docx.oxml import parse_xml

    def set_cell_shading(cell, color="D9E2F3"):
        shading_elm = parse_xml(f'<w:shd {nsdecls("w")} w:fill="{color}"/>')
        cell._tc.get_or_add_tcPr().append(shading_elm)

    def set_table_borders(table, color="4472C4", size="4"):
        tbl = table._tbl
        tblPr = tbl.tblPr
        if tblPr is None:
            tblPr = parse_xml(f'<w:tblPr {nsdecls("w")}/>')
            tbl.insert(0, tblPr)
        for child in list(tblPr):
            if 'tblBorders' in child.tag:
                tblPr.remove(child)
        tblBorders = parse_xml(
            f'<w:tblBorders {nsdecls("w")}>'
            f'<w:top w:val="single" w:sz="{size}" w:color="{color}"/>'
            f'<w:left w:val="single" w:sz="{size}" w:color="{color}"/>'
            f'<w:bottom w:val="single" w:sz="{size}" w:color="{color}"/>'
            f'<w:right w:val="single" w:sz="{size}" w:color="{color}"/>'
            f'<w:insideH w:val="single" w:sz="{size}" w:color="{color}"/>'
            f'<w:insideV w:val="single" w:sz="{size}" w:color="{color}"/>'
            f'</w:tblBorders>'
        )
        tblPr.append(tblBorders)

    def is_amount(text):
        if not text:
            return False
        text = str(text).strip()
        cleaned = text.replace(',', '').replace('.', '').replace('-', '').replace('/', '').replace(' ', '')
        return cleaned.isdigit() or text in ['0.00', '0', '0.0']

    doc = Document()

    # Set A4 page with narrow margins for dense documents
    for section in doc.sections:
        section.top_margin = Cm(1.5)
        section.bottom_margin = Cm(1.5)
        section.left_margin = Cm(1.8)
        section.right_margin = Cm(1.8)
        section.page_width = Inches(8.27)
        section.page_height = Inches(11.69)

    with pdfplumber.open(pdf_path) as pdf:
        for page_num, page in enumerate(pdf.pages):
            if page_num > 0:
                doc.add_page_break()

            page_text = page.extract_text() or ''
            lines = page_text.split('\n')

            # ── Extract text blocks that are NOT inside tables ──
            table_bboxes = []
            try:
                tables_raw = page.find_tables({
                    "vertical_strategy": "lines",
                    "horizontal_strategy": "lines",
                    "snap_tolerance": 3,
                })
                table_bboxes = [t.bbox for t in tables_raw] if tables_raw else []
            except Exception:
                pass

            def in_any_table(word):
                x0, top, x1, bottom = word['x0'], word['top'], word['x1'], word['bottom']
                for bbox in table_bboxes:
                    if x0 >= bbox[0] - 5 and top >= bbox[1] - 5 and x1 <= bbox[2] + 5 and bottom <= bbox[3] + 5:
                        return True
                return False

            if table_bboxes:
                non_table_words = [w for w in page.extract_words() if not in_any_table(w)]
                if non_table_words:
                    line_groups = {}
                    for word in non_table_words:
                        y_key = round(word['top'] / 6) * 6
                        if y_key not in line_groups:
                            line_groups[y_key] = []
                        line_groups[y_key].append(word)

                    for y_key in sorted(line_groups.keys()):
                        line_words = sorted(line_groups[y_key], key=lambda w: w['x0'])
                        line_text = ' '.join(w['text'] for w in line_words).strip()
                        if not line_text:
                            continue

                        para = doc.add_paragraph()
                        run = para.add_run(line_text)
                        run.font.name = 'Calibri'
                        run.font.size = Pt(10)

                        if len(line_text) < 80 and line_text.isupper():
                            run.bold = True
                            run.font.size = Pt(11)
                        elif len(line_text) < 60 and any(
                            kw in line_text.lower() for kw in
                            ['payslip', 'invoice', 'report', 'statement', 'summary', 'ltd', 'pvt', 'inc', 'private', 'limited']
                        ):
                            run.bold = True
                            run.font.size = Pt(12)
                            para.alignment = WD_ALIGN_PARAGRAPH.CENTER
            else:
                for line in lines:
                    line = line.strip()
                    if not line:
                        doc.add_paragraph()
                        continue
                    para = doc.add_paragraph()
                    run = para.add_run(line)
                    run.font.name = 'Calibri'
                    run.font.size = Pt(10)

            # ── Process Tables ──
            table_extraction_settings = [
                {"vertical_strategy": "lines", "horizontal_strategy": "lines", "snap_tolerance": 3},
                {"vertical_strategy": "lines_strict", "horizontal_strategy": "lines_strict"},
                {"vertical_strategy": "text", "horizontal_strategy": "text", "snap_tolerance": 5},
            ]

            tables = []
            for settings in table_extraction_settings:
                try:
                    extracted = page.extract_tables(settings)
                    if extracted and any(t and len(t) > 1 for t in extracted):
                        tables = extracted
                        break
                except Exception:
                    continue

            for table_data in tables:
                if not table_data:
                    continue
                table_data = [
                    row for row in table_data
                    if row and any(cell and str(cell).strip() for cell in row)
                ]
                if not table_data:
                    continue

                num_rows = len(table_data)
                num_cols = max((len(row) for row in table_data if row), default=0)
                if num_cols == 0:
                    continue

                word_table = doc.add_table(rows=num_rows, cols=num_cols)
                word_table.alignment = WD_TABLE_ALIGNMENT.CENTER
                word_table.style = 'Table Grid'
                set_table_borders(word_table)

                for i, row in enumerate(table_data):
                    if not row:
                        continue
                    for j in range(num_cols):
                        cell_value = row[j] if j < len(row) else ''
                        cell = word_table.cell(i, j)
                        text = str(cell_value).strip() if cell_value else ''
                        cell.text = text

                        para = cell.paragraphs[0]
                        para.paragraph_format.space_before = Pt(2)
                        para.paragraph_format.space_after = Pt(2)

                        is_first_row = (i == 0)
                        is_numeric = is_amount(text)
                        font_size = 8 if num_cols > 6 else 9

                        for run in para.runs:
                            run.font.size = Pt(font_size)
                            run.font.name = 'Calibri'
                            if is_first_row:
                                run.bold = True
                            if is_numeric:
                                para.alignment = WD_ALIGN_PARAGRAPH.RIGHT

                        if is_first_row:
                            set_cell_shading(cell, "BDD7EE")
                        elif text and not is_numeric and len(text) < 50 and text.istitle():
                            set_cell_shading(cell, "DDEBF7")

                spacer = doc.add_paragraph()
                spacer.paragraph_format.space_after = Pt(4)

    doc.save(docx_path)
    return True


# Symbol-font bullets come out of PDFs as Private-Use code points (e.g. U+F0B7
# in "Symbol"/"OpenSymbol"). Word on Windows/Mac usually lacks OpenSymbol, so
# they rendered as empty boxes — map them to real Unicode characters.
PUA_MAP = {
    "": "•",  # • bullet
    "": "▪",  # ▪ square bullet
    "": "➢",  # ➢ arrow bullet
    "": "❖",  # ❖
    "": "✓",  # ✓
    "": "◦",  # ◦
    "": "■",  # ■
    "": "→",  # →
}
SYMBOL_FONTS = {"opensymbol", "symbol", "wingdings", "wingdings 2", "wingdings 3"}
# Metric-compatible Linux substitutes (what our server embeds when a PDF was
# made here) → the Office font a Word user actually has installed.
FONT_MAP = {
    "carlito": "Calibri", "caladea": "Cambria",
    "liberation sans": "Arial", "liberation serif": "Times New Roman",
    "liberation mono": "Courier New", "liberation sans narrow": "Arial Narrow",
}


def polish_docx(docx_path):
    """Post-process a converted .docx so it looks right in Microsoft Word."""
    from docx import Document
    from docx.oxml.ns import qn

    doc = Document(docx_path)
    changed = False

    def fix_run(run):
        nonlocal changed
        text = run.text or ""
        if any(ch in PUA_MAP for ch in text):
            run.text = "".join(PUA_MAP.get(ch, ch) for ch in text)
            run.font.name = "Arial"
            changed = True
        rpr = run._element.rPr
        fonts = rpr.find(qn("w:rFonts")) if rpr is not None else None
        if fonts is None:
            return
        for attr in ("w:ascii", "w:hAnsi", "w:cs", "w:eastAsia"):
            name = fonts.get(qn(attr))
            if not name:
                continue
            base = name.split("+", 1)[-1].replace("-", " ").strip()  # drop subset prefix
            key = base.lower()
            for suffix in (" bold", " italic", " regular", " bolditalic"):
                if key.endswith(suffix):
                    key = key[: -len(suffix)]
            if key in FONT_MAP:
                fonts.set(qn(attr), FONT_MAP[key])
                changed = True
            elif key in SYMBOL_FONTS and not any(ord(c) >= 0xF000 for c in text):
                fonts.set(qn(attr), "Arial")
                changed = True

    def walk(container):
        for p in container.paragraphs:
            for r in p.runs:
                fix_run(r)
        for t in container.tables:
            for row in t.rows:
                for cell in row.cells:
                    walk(cell)

    walk(doc)
    for section in doc.sections:
        for part in (section.header, section.footer):
            # Reading .paragraphs of a header that doesn't exist makes
            # python-docx CREATE an empty one — that pushed the body down and
            # turned a 2-page document into 4. Only touch real headers/footers.
            if not part.is_linked_to_previous:
                walk(part)
    if changed:
        doc.save(docx_path)


# pdf2docx gets extremely slow on PDFs packed with vector shapes (SAP invoices
# draw ~1,500 tiny lines/boxes per page: 3 pages took ~2 min, 20+ pages never
# finished and the request timed out). The Node caller kills us at 180 s, so
# pdf2docx gets a time budget and heavy files go straight to pdfplumber.
PDF2DOCX_BUDGET_SEC = int(os.environ.get("PDF2DOCX_BUDGET_SEC", "72"))


def pdf2docx_budget(pdf_path):
    """Seconds pdf2docx may take before the fast fallback runs. Cloudflare drops
    the request at 100 s: with the old flat 90 s, a 17-page bank statement that
    stalled in "Analyzing document" finished on the fallback at 107 s, after
    the user had already been shown an error. 20 s + 2 s per page, max 72:
    the fallback needs ~0.15 s/page (106 pages: 16 s), so the answer still
    comes back inside Cloudflare's 100 s."""
    try:
        import fitz
        with fitz.open(pdf_path) as doc:
            pages = doc.page_count
    except Exception:
        return PDF2DOCX_BUDGET_SEC
    return int(min(PDF2DOCX_BUDGET_SEC, 20 + 2 * pages))
HEAVY_VECTOR_SHAPES = int(os.environ.get("PDF2DOCX_MAX_SHAPES", "8000"))


def estimate_vector_shapes(pdf_path):
    """Estimated vector drawings in the whole file (samples up to 3 pages, ~1 s)."""
    try:
        import fitz
        doc = fitz.open(pdf_path)
        n = doc.page_count
        k = min(3, n)
        sample = sum(len(doc[i].get_drawings()) for i in range(k))
        doc.close()
        return int(sample / k * n) if k else 0
    except Exception:
        return 0


def _pdf2docx_worker(pdf_path, docx_path, stream_tables=True):
    convert_with_pdf2docx(pdf_path, docx_path, stream_tables)


def has_merged_rows(docx_path):
    """True if any table has vertically merged cells. pdf2docx's guessed
    (borderless) tables do this when they misread rows: on a bank statement a
    deposit cell was merged across five transactions and amounts sat on the
    wrong row. Re-converting with stream tables off keeps every value on its
    own line."""
    import zipfile
    try:
        xml = zipfile.ZipFile(docx_path).read("word/document.xml")
    except Exception:
        return False
    return b"<w:vMerge" in xml


def run_pdf2docx_with_budget(pdf_path, docx_path, budget, stream_tables=True):
    """Run pdf2docx in a child process; kill it if it exceeds `budget` seconds."""
    import multiprocessing as mp
    ctx = mp.get_context("spawn" if sys.platform == "win32" else "fork")
    proc = ctx.Process(target=_pdf2docx_worker, args=(pdf_path, docx_path, stream_tables), daemon=True)
    proc.start()
    proc.join(budget)
    if proc.is_alive():
        proc.kill()
        proc.join(5)
        if os.path.exists(docx_path):
            os.remove(docx_path)
        print(f"WARNING: pdf2docx exceeded {budget}s, using fallback converter", file=sys.stderr)
        return False
    return proc.exitcode == 0


def convert_pdf_to_word(pdf_path, docx_path):
    """
    Main conversion function.
    Strategy:
      1. Detect scanned PDFs and warn early
      2. Try pdf2docx — best layout fidelity (time-boxed, skipped for
         vector-heavy files it cannot finish)
      3. If pdf2docx fails or runs out of time, fall back to pdfplumber
    """
    # ── Scanned PDF detection ─────────────────────────────────────────────
    if is_scanned_pdf(pdf_path):
        print("WARNING:scanned_pdf", file=sys.stderr)
        # Still attempt conversion — pdf2docx may handle it partially

    # ── Strategy 1: pdf2docx ──────────────────────────────────────────────
    shapes = estimate_vector_shapes(pdf_path)
    if shapes > HEAVY_VECTOR_SHAPES:
        print(f"WARNING: ~{shapes} vector shapes, skipping pdf2docx", file=sys.stderr)
    try:
        import time
        t0 = time.time()
        budget = pdf2docx_budget(pdf_path)
        if shapes <= HEAVY_VECTOR_SHAPES and run_pdf2docx_with_budget(pdf_path, docx_path, budget) \
                and os.path.exists(docx_path) and os.path.getsize(docx_path) > 1000:
            left = budget - (time.time() - t0)
            if has_merged_rows(docx_path) and left >= 10:
                alt = docx_path + ".nostream.docx"
                if run_pdf2docx_with_budget(pdf_path, alt, left, stream_tables=False) \
                        and os.path.exists(alt) and os.path.getsize(alt) > 1000:
                    os.replace(alt, docx_path)
                    print("INFO: merged table rows found, re-converted without stream tables", file=sys.stderr)
                elif os.path.exists(alt):
                    os.remove(alt)
            try:
                polish_docx(docx_path)
            except Exception as e:  # cosmetic step — never fail the conversion
                print(f"WARNING: polish_docx skipped ({e})", file=sys.stderr)
            print("SUCCESS:pdf2docx")
            return True
    except ImportError:
        print("WARNING: pdf2docx not installed, using fallback converter", file=sys.stderr)
    except Exception as e:
        print(f"WARNING: pdf2docx failed ({e}), trying fallback...", file=sys.stderr)

    # ── Strategy 2: pdfplumber fallback ──────────────────────────────────
    try:
        convert_with_pdfplumber_fallback(pdf_path, docx_path)
        if os.path.exists(docx_path) and os.path.getsize(docx_path) > 500:
            print("SUCCESS:pdfplumber")
            return True
    except Exception as e:
        print(f"ERROR: Fallback also failed: {e}", file=sys.stderr)
        traceback.print_exc(file=sys.stderr)

    print("ERROR: All conversion strategies failed")
    return False


if __name__ == "__main__":
    if len(sys.argv) < 3:
        print("Usage: python pdf_to_word_converter.py <input.pdf> <output.docx>")
        sys.exit(1)

    success = convert_pdf_to_word(sys.argv[1], sys.argv[2])
    sys.exit(0 if success else 1)