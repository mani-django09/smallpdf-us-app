import sys
import os
import re

def color_to_hex(color):
    """Convert pdfplumber color (grayscale/RGB/CMYK) to 6-char hex string."""
    if color is None:
        return None
    try:
        if isinstance(color, (int, float)):
            v = max(0, min(255, int(color * 255)))
            return f"{v:02X}{v:02X}{v:02X}"
        if isinstance(color, (list, tuple)):
            if len(color) == 3:
                r, g, b = [max(0, min(255, int(c * 255))) for c in color]
                return f"{r:02X}{g:02X}{b:02X}"
            if len(color) == 4:
                c, m, y, k = color
                r = max(0, min(255, int(255 * (1 - c) * (1 - k))))
                g = max(0, min(255, int(255 * (1 - m) * (1 - k))))
                b = max(0, min(255, int(255 * (1 - y) * (1 - k))))
                return f"{r:02X}{g:02X}{b:02X}"
    except Exception:
        pass
    return None

def is_bold(fontname):
    f = (fontname or '').lower()
    return any(kw in f for kw in ('bold', ',b', '-b', 'black', 'heavy', 'demi', 'semibold'))

def is_italic(fontname):
    f = (fontname or '').lower()
    return any(kw in f for kw in ('italic', 'oblique', ',i', '-i'))

_BAND = 20.0
_char_index = [None, None]  # [chars list, {band: [(pos, char)]}] for the current page

def chars_in_bbox(chars, x0, top, x1, bottom, tol=2):
    # Called once per table cell; scanning every character of the page each
    # time was ~40% of a ruled 25-page report's conversion. Index the page's
    # characters by 20 pt bands once, then look only at the bands the cell
    # spans (results keep the page's character order).
    if _char_index[0] is not chars:
        bands = {}
        for pos, c in enumerate(chars):
            bands.setdefault(int(c['top'] // _BAND), []).append((pos, c))
        _char_index[0], _char_index[1] = chars, bands
    bands = _char_index[1]
    hits = []
    for k in range(int((top - tol) // _BAND) - 1, int((bottom + tol) // _BAND) + 1):
        for pos, c in bands.get(k, ()):
            if (c['x0'] >= x0 - tol and c['x1'] <= x1 + tol
                    and c['top'] >= top - tol and c['bottom'] <= bottom + tol):
                hits.append((pos, c))
    hits.sort(key=lambda h: h[0])
    return [c for _, c in hits]

def rects_in_bbox(rects, x0, top, x1, bottom, tol=3):
    return [r for r in rects
            if r['x0'] >= x0 - tol and r['x1'] <= x1 + tol
            and r['top'] >= top - tol and r['bottom'] <= bottom + tol]

def fill_behind(rects, x0, top, x1, bottom):
    """Background of a cell = the smallest filled rect covering its centre.
    Header rows are often ONE rect spanning every cell, which the old
    'rect inside the cell' test never matched."""
    cx, cy = (x0 + x1) / 2, (top + bottom) / 2
    hits = [r for r in rects if r['x0'] <= cx <= r['x1'] and r['top'] <= cy <= r['bottom']]
    if not hits:
        return None
    return min(hits, key=lambda r: (r['x1'] - r['x0']) * (r['bottom'] - r['top']))

def is_light(hex6):
    try:
        r, g, b = int(hex6[0:2], 16), int(hex6[2:4], 16), int(hex6[4:6], 16)
        return (0.299 * r + 0.587 * g + 0.114 * b) > 200
    except Exception:
        return False

def excel_font_name(fontname):
    """PDF font name (e.g. 'ABCDEF+Carlito-Bold', 'Helvetica') → a font Excel has."""
    f = (fontname or '').split('+', 1)[-1].lower()
    for keys, name in (
        (('calibri', 'carlito'), 'Calibri'), (('cambria', 'caladea'), 'Cambria'),
        (('arial', 'helvetica', 'liberationsans', 'liberation sans'), 'Arial'),
        (('times', 'liberationserif', 'liberation serif'), 'Times New Roman'),
        (('courier', 'liberationmono', 'liberation mono'), 'Courier New'),
        (('verdana',), 'Verdana'), (('tahoma',), 'Tahoma'), (('georgia',), 'Georgia'),
        (('segoe',), 'Segoe UI'), (('garamond',), 'Garamond'),
    ):
        if any(k in f for k in keys):
            return name
    return 'Calibri'

def write_text_line(ws, row, words):
    """A line of text outside any table (title, address, notes): one cell per
    phrase, phrases split where the gap is wider than a normal word space."""
    from openpyxl.styles import Font, Alignment
    words = sorted(words, key=lambda w: w['x0'])
    phrases = []
    for w in words:
        if phrases and w['x0'] - phrases[-1]['x1'] < max(6, (w.get('size') or 10) * 0.9):
            phrases[-1]['text'] += ' ' + w['text']
            phrases[-1]['x1'] = w['x1']
        else:
            phrases.append({'text': w['text'], 'x1': w['x1'], 'w': w})
    for col, ph in enumerate(phrases, 1):
        safe_cell_write(ws, row, col, ph['text'])
        w = ph['w']
        fn, fs = w.get('fontname', ''), w.get('size') or 11
        color = color_to_hex(w.get('non_stroking_color')) or '000000'
        if is_light(color):
            color = '000000'  # no background here - light text would be invisible
        ws.cell(row=row, column=col).font = Font(
            name=excel_font_name(fn), bold=is_bold(fn), italic=is_italic(fn),
            size=max(min(round(fs), 36), 8), color=color)
        ws.cell(row=row, column=col).alignment = Alignment(vertical='top')

def dominant(lst):
    if not lst:
        return None
    return max(set(lst), key=lst.count)

def cell_text_from_chars(chars, x0, top, x1, bottom):
    """Reconstruct multi-line cell text preserving line breaks."""
    cell_chars = chars_in_bbox(chars, x0, top, x1, bottom)
    if not cell_chars:
        return ''
    # Group by line (cluster by top coordinate)
    lines = {}
    for c in cell_chars:
        line_key = round(c['top'])
        lines.setdefault(line_key, []).append(c)
    result_lines = []
    for k in sorted(lines.keys()):
        line_chars = sorted(lines[k], key=lambda c: c['x0'])
        text = ''
        prev_x1 = None
        for c in line_chars:
            if prev_x1 is not None and c['x0'] - prev_x1 > 3:
                text += ' '
            text += c['text']
            prev_x1 = c['x1']
        result_lines.append(text)
    return '\n'.join(result_lines).strip()

def detect_h_align(chars, cell_x0, cell_x1):
    if not chars or cell_x1 <= cell_x0:
        return 'left'
    mid = (cell_x0 + cell_x1) / 2
    # center of mass of all char midpoints
    avg = sum((c['x0'] + c['x1']) / 2 for c in chars) / len(chars)
    rel = (avg - cell_x0) / (cell_x1 - cell_x0)
    if rel < 0.35:
        return 'left'
    if rel > 0.65:
        return 'right'
    return 'center'

def sanitize_excel(val):
    """Remove characters illegal in Excel cells (openpyxl raises ValueError on them).
    openpyxl rejects Unicode control chars in ranges 0x00-0x08, 0x0B-0x0C, 0x0E-0x1F, 0x7F.
    Also strips any remaining XML-illegal surrogate code points (Python 3.13 strict XML).
    """
    import re
    if not isinstance(val, str):
        return val
    # Strip XML-illegal control characters
    cleaned = re.sub(r'[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]', '', val)
    # Strip UTF-16 surrogates that openpyxl's XML writer rejects
    cleaned = re.sub(r'[\ud800-\udfff]', '', cleaned)
    return cleaned or None


# Third form: Indian lakh/crore grouping (1,05,651.00 / 12,34,567) used by
# Indian bank statements; it used to stay text, so the column couldn't be summed.
NUM_RE = re.compile(r'^\(?-?[$€£₹¥]?\s?-?\d{1,3}(?:[,\s]\d{3})*(?:\.\d+)?\)?%?$|^\(?-?[$€£₹¥]?\s?-?\d+(?:\.\d+)?\)?%?$|^\(?-?[$€£₹¥]?\s?-?\d{1,2}(?:,\d{2})+,\d{3}(?:\.\d+)?\)?$')

def to_number(text):
    """'1,234.56' / '(1,234.56)' / '₹1,200' / '-12' / '12.5%' → number, so Excel
    can SUM the column. IDs with leading zeros, dates, phone numbers and
    anything multi-line stay text."""
    s = text.strip()
    if not s or '\n' in s or len(s) > 20 or not NUM_RE.match(s):
        return None
    neg = s.startswith('(') and s.endswith(')')
    core = s.strip('()').replace('$', '').replace('€', '').replace('£', '').replace('₹', '').replace('¥', '')
    pct = core.endswith('%')
    core = core.rstrip('%').replace(',', '').replace(' ', '')
    digits = core.lstrip('-')
    if len(digits) > 1 and digits[0] == '0' and not digits.startswith('0.'):
        return None
    try:
        v = float(core)
    except ValueError:
        return None
    if neg:
        v = -v
    if pct:
        v = v / 100
    return int(v) if v == int(v) and '.' not in core and not pct else v

def safe_cell_write(ws, row, col, value):
    """Write a value to an Excel cell, silently skipping illegal values."""
    try:
        if isinstance(value, str):
            n = to_number(value)
            if n is not None:
                c = ws.cell(row=row, column=col, value=n)
                if value.strip().endswith('%'):
                    c.number_format = '0.##%'
                elif ',' in value:
                    c.number_format = '#,##0.00' if '.' in value else '#,##0'
                return
        ws.cell(row=row, column=col, value=sanitize_excel(value) if isinstance(value, str) else value)
    except Exception:
        try:
            ws.cell(row=row, column=col, value=None)  # blank is better than a crash
        except Exception:
            pass

def is_prose_table(tbl, words):
    """A table found from text alignment that is really running text: its
    column boundaries cut through words (a real table's never do)."""
    xs = sorted(set(x for cell in tbl.cells for x in (cell[0], cell[2])))
    inner = xs[1:-1]
    if not inner:
        return False
    b = tbl.bbox
    inside = [w for w in words
              if b[0] <= (w['x0'] + w['x1']) / 2 <= b[2] and b[1] <= (w['top'] + w['bottom']) / 2 <= b[3]]
    if not inside:
        return False
    cut = sum(1 for w in inside if any(w['x0'] + 1 < x < w['x1'] - 1 for x in inner))
    return cut >= 3 and cut / len(inside) > 0.05

def group_lines(words):
    """Words → text lines (tops within 3 pt), each sorted left to right."""
    lines = []
    for w in sorted(words, key=lambda w: (round(w['top']), w['x0'])):
        if lines and abs(lines[-1][0] - w['top']) <= 3:
            lines[-1][1].append(w)
        else:
            lines.append([w['top'], [w]])
    return [(top, sorted(ws_, key=lambda w: w['x0'])) for top, ws_ in lines]

def split_phrases(words):
    """A line's words → phrases, split where the gap is wider than a word space
    (same rule as write_text_line)."""
    phrases = []
    for w in words:
        if phrases and w['x0'] - phrases[-1]['x1'] < max(6, (w.get('size') or 10) * 0.9):
            phrases[-1]['text'] += ' ' + w['text']
            phrases[-1]['x1'] = w['x1']
        else:
            phrases.append({'text': w['text'], 'x0': w['x0'], 'x1': w['x1'], 'w': w})
    return phrases

def find_river_tables(lines):
    """Borderless tables (bank statements, price lists) by whitespace rivers.
    pdfplumber's text strategy needs 3+ words on a column edge, so a sparse,
    right-aligned column (a "Credit" column with two entries) merged into its
    neighbour. Here a block is a run of lines with 3+ phrases (plus wrapped
    description lines), and a column boundary is any x that no phrase in the
    block covers (one overflowing phrase is tolerated in long blocks).
    Returns [(first_line, last_line, [(x0, x1), ...columns])]."""
    info = [split_phrases(ws_) for _, ws_ in lines]
    heights = [max(w['bottom'] for w in ws_) - min(w['top'] for w in ws_) for _, ws_ in lines]
    blocks, i = [], 0
    while i < len(lines):
        if len(info[i]) < 3:
            i += 1
            continue
        j = i
        while j + 1 < len(lines):
            nxt = info[j + 1]
            gap = lines[j + 1][0] - lines[j][0]
            if gap > max(heights[j], 8) * 3:
                break
            if len(nxt) >= 2 or (len(nxt) == 1 and not NUM_RE.match(nxt[0]['text'].strip())):
                j += 1
            else:
                break
        # a trailing run of 1-phrase lines is prose after the table, not part of it
        while j > i and len(info[j]) < 2:
            j -= 1
        rows = [k for k in range(i, j + 1) if len(info[k]) >= 2]
        if len(rows) >= 3:
            lo = int(min(p['x0'] for k in rows for p in info[k]))
            hi = int(max(p['x1'] for k in rows for p in info[k])) + 1
            cover = [0] * (hi - lo + 1)
            for k in rows:
                for p in info[k]:
                    for x in range(int(p['x0']) - lo, int(p['x1']) - lo + 1):
                        cover[x] += 1
            allowed = 1 if len(rows) >= 8 else 0
            cols, start = [], None
            for x, c in enumerate(cover):
                if c > allowed and start is None:
                    start = x
                elif c <= allowed and start is not None:
                    cols.append([start + lo, x + lo])
                    start = None
            if start is not None:
                cols.append([start + lo, hi])
            # gaps narrower than a word space are just spacing inside a column
            merged = []
            for c in cols:
                if merged and c[0] - merged[-1][1] < 4:
                    merged[-1][1] = c[1]
                else:
                    merged.append(c)
            # every phrase must sit inside one column, else this isn't a table
            def col_of(p):
                cx = (p['x0'] + p['x1']) / 2
                return next((ci for ci, (a, b) in enumerate(merged) if a - 2 <= cx <= b + 2), None)
            if len(merged) >= 3 and all(col_of(p) is not None for k in rows for p in info[k]):
                filled = sum(len(info[k]) for k in rows)
                # mostly-empty grids are scattered text, not a table
                if filled >= len(rows) * len(merged) * 0.4:
                    blocks.append((i, j, [tuple(c) for c in merged]))
                    i = j + 1
                    continue
        i = max(i + 1, j + 1) if j > i else i + 1
    return blocks

def write_river_page(ws, lines, blocks):
    """Write a page that has whitespace-river tables: table rows on a column
    grid (wrapped description lines joined into the row above), everything
    else as text lines, in reading order."""
    from openpyxl.styles import Font, Alignment, Border, Side
    from openpyxl.utils import get_column_letter
    thin = Side(style='thin', color='AAAAAA')
    by_start = {b[0]: b for b in blocks}
    widths = {}
    xl_row, k = 1, 0
    while k < len(lines):
        if k not in by_start:
            write_text_line(ws, xl_row, lines[k][1])
            xl_row += 1
            k += 1
            continue
        first, last, cols = by_start[k]
        if xl_row > 1:
            xl_row += 1  # blank row before the table
        def col_of(p):
            cx = (p['x0'] + p['x1']) / 2
            return min(range(len(cols)), key=lambda ci: 0 if cols[ci][0] - 2 <= cx <= cols[ci][1] + 2
                       else min(abs(cx - cols[ci][0]), abs(cx - cols[ci][1])))
        grid = []  # [{col: [phrase, ...]}]
        for li in range(first, last + 1):
            phrases = split_phrases(lines[li][1])
            row = {}
            for p in phrases:
                row.setdefault(col_of(p), []).append(p)
            # wrapped line: a single text phrase with nothing in the first column
            if grid and len(phrases) == 1 and 0 not in row and not NUM_RE.match(phrases[0]['text'].strip()):
                ci = next(iter(row))
                grid[-1].setdefault(ci, []).append(phrases[0])
                continue
            grid.append(row)
        for row in grid:
            for ci in range(len(cols)):
                ps = row.get(ci)
                cell = ws.cell(row=xl_row, column=ci + 1)
                cell.border = Border(left=thin, right=thin, top=thin, bottom=thin)
                if not ps:
                    continue
                text = ' '.join(p['text'] for p in ps) if len(ps) > 1 and len(set(round(p['w']['top']) for p in ps)) == 1                     else '\n'.join(p['text'] for p in ps)
                safe_cell_write(ws, xl_row, ci + 1, text)
                cell = ws.cell(row=xl_row, column=ci + 1)
                w = ps[0]['w']
                fn, fs = w.get('fontname', ''), w.get('size') or 11
                color = color_to_hex(w.get('non_stroking_color')) or '000000'
                if is_light(color):
                    color = '000000'
                cell.font = Font(name=excel_font_name(fn), bold=is_bold(fn), italic=is_italic(fn),
                                 size=max(min(round(fs), 36), 8), color=color)
                numeric = isinstance(cell.value, (int, float))
                cell.alignment = Alignment(horizontal='right' if numeric else 'left', vertical='top', wrap_text='\n' in text)
                widths[ci + 1] = max(widths.get(ci + 1, 0), max(len(t) for t in text.split('\n')))
            xl_row += 1
        xl_row += 1  # blank row after the table
        k = last + 1
    for ci, n in widths.items():
        letter = get_column_letter(ci)
        ws.column_dimensions[letter].width = max(ws.column_dimensions[letter].width or 0, min(max(n + 2, 8), 60))

def write_word_layout(ws, words):
    """Lay words out on a grid by clustering their positions: x-starts within
    15 pt share a column, tops within 5 pt share a row. Used for text pages
    without ruled tables and for OCR'd (scanned) pages."""
    from openpyxl.styles import Font, Alignment
    x_starts = sorted(set(round(w['x0']) for w in words))
    col_buckets = []
    for x in x_starts:
        if not col_buckets or x - col_buckets[-1] > 15:
            col_buckets.append(x)
    y_tops = sorted(set(round(w['top']) for w in words))
    row_buckets = []
    for y in y_tops:
        if not row_buckets or y - row_buckets[-1] > 5:
            row_buckets.append(y)
    col_map = {x: min(range(len(col_buckets)), key=lambda i: abs(col_buckets[i] - x)) + 1 for x in x_starts}
    row_map = {y: min(range(len(row_buckets)), key=lambda i: abs(row_buckets[i] - y)) + 1 for y in y_tops}

    # Join words per cell first, THEN write - so "1,234" + ".56" style splits
    # become one value before the number conversion runs.
    cells = {}
    style = {}
    for w in sorted(words, key=lambda w: (round(w['top']), w['x0'])):
        key = (row_map.get(round(w['top']), 1), col_map.get(round(w['x0']), 1))
        cells[key] = (cells.get(key, '') + ' ' + w['text']).strip()
        style.setdefault(key, (w.get('fontname', ''), w.get('size', 11)))
    for (r, c), text in cells.items():
        safe_cell_write(ws, r, c, text)
        cell = ws.cell(row=r, column=c)
        fn, fs = style[(r, c)]
        cell.font = Font(name=excel_font_name(fn), bold=is_bold(fn), italic=is_italic(fn), size=max(min(round(fs or 11), 36), 10))
        cell.alignment = Alignment(vertical='top', wrap_text=True)

    for col_cells in ws.columns:
        max_len = max((len(str(c.value or '')) for c in col_cells), default=0)
        ws.column_dimensions[col_cells[0].column_letter].width = max(min(max_len + 2, 60), 8)

def convert_ocr_words(words_json, output_xlsx):
    """Scanned PDF: words come from Tesseract (via the Node route) as
    [[{text, x0, top}, ...] per page] in PDF points."""
    import json
    from openpyxl import Workbook
    pages = json.load(open(words_json, encoding='utf-8'))
    wb = Workbook()
    wb.remove(wb.active)
    has_content = False
    for i, words in enumerate(pages, 1):
        ws = wb.create_sheet(title=f"Page {i}")
        if words:
            has_content = True
            write_word_layout(ws, words)
    if not has_content:
        print("NO_TABLES_FOUND")
        return False
    wb.save(output_xlsx)
    print("SUCCESS")
    return True

def convert_pdf_to_excel(input_pdf, output_xlsx):
    try:
        import pdfplumber
        from openpyxl import Workbook
        from openpyxl.styles import Font, Alignment, Border, Side, PatternFill
        from openpyxl.utils import get_column_letter

        print(f"Reading PDF: {input_pdf}")
        COL_WIDTH_FACTOR = 5.4   # pts -> Excel column width units (~1 char of 11 pt Calibri)
        ROW_HEIGHT_FACTOR = 0.75 # pts -> Excel row height pts

        wb = Workbook()
        wb.remove(wb.active)
        has_content = False

        with pdfplumber.open(input_pdf) as pdf:
            print(f"PDF has {len(pdf.pages)} pages")

            for page_num, page in enumerate(pdf.pages, 1):
                ws = wb.create_sheet(title=f"Page {page_num}")

                # Collect all characters and filled rectangles on this page
                all_chars = page.chars or []
                all_rects = [r for r in (page.rects or []) if r.get('fill') and r.get('non_stroking_color') is not None]

                try:
                    page_words = page.extract_words(x_tolerance=3, y_tolerance=3,
                                 extra_attrs=['fontname', 'size', 'non_stroking_color']) or []
                except Exception:
                    page_words = []

                # ── Try table extraction: prefer line-based, fall back to text-based ──
                found_tables = []
                river_blocks = []
                text_based = False
                for strategy_idx, strategy in enumerate([
                    {"vertical_strategy": "lines",  "horizontal_strategy": "lines",  "snap_tolerance": 3, "join_tolerance": 3, "edge_min_length": 3},
                    {"vertical_strategy": "lines",  "horizontal_strategy": "lines",  "snap_tolerance": 5, "join_tolerance": 5, "edge_min_length": 3},
                    {"vertical_strategy": "text",   "horizontal_strategy": "lines",  "snap_tolerance": 3},
                    {"vertical_strategy": "text",   "horizontal_strategy": "text",   "snap_tolerance": 3},
                ]):
                    if strategy_idx == 2:
                        # No ruled tables: try whitespace-river tables before
                        # pdfplumber's text strategy (see find_river_tables).
                        page_lines = group_lines(page_words)
                        river_blocks = find_river_tables(page_lines)
                        if river_blocks:
                            break
                    try:
                        found_tables = page.find_tables(strategy)
                        if found_tables and strategy_idx >= 2:
                            # Text-alignment "tables" also match plain paragraphs
                            # (justified prose → 15 columns cutting words in half:
                            # "quarterly r | oadmap"). Real tables don't cut words.
                            found_tables = [t for t in found_tables if not is_prose_table(t, page_words)]
                        if found_tables:
                            # Tables guessed from text alignment (no ruling lines)
                            # get spurious empty rows between every data row.
                            text_based = strategy_idx >= 2
                            break
                    except Exception:
                        pass

                if river_blocks:
                    has_content = True
                    write_river_page(ws, page_lines, river_blocks)

                elif found_tables:
                    current_xl_row = 1

                    # Text OUTSIDE the tables (invoice title, "Billed to", notes,
                    # totals written as plain text) used to be dropped. Put it
                    # in reading order with the tables.
                    boxes = [t.bbox for t in found_tables]
                    def in_tables(w):
                        cx, cy = (w['x0'] + w['x1']) / 2, (w['top'] + w['bottom']) / 2
                        return any(b[0] - 2 <= cx <= b[2] + 2 and b[1] - 2 <= cy <= b[3] + 2 for b in boxes)
                    try:
                        loose = [w for w in (page.extract_words(x_tolerance=3, y_tolerance=3,
                                 extra_attrs=['fontname', 'size', 'non_stroking_color']) or []) if not in_tables(w)]
                    except Exception:
                        loose = []
                    text_lines = []
                    for w in sorted(loose, key=lambda w: (round(w['top']), w['x0'])):
                        if text_lines and abs(text_lines[-1][0] - w['top']) <= 3:
                            text_lines[-1][1].append(w)
                        else:
                            text_lines.append([w['top'], [w]])
                    blocks = [(t.bbox[1], 'table', t) for t in found_tables] + [(top, 'line', ws_) for top, ws_ in text_lines]
                    blocks.sort(key=lambda b: b[0])
                    prev_kind = None

                    for _, kind, tbl in blocks:
                        if kind == 'line':
                            has_content = True
                            write_text_line(ws, current_xl_row, tbl)
                            current_xl_row += 1
                            prev_kind = 'line'
                            continue
                        if prev_kind == 'line':
                            current_xl_row += 1  # blank row between text and a table
                        prev_kind = 'table'
                        # Collect all unique x and y boundaries from cells
                        xs = sorted(set(x for cell in tbl.cells for x in (cell[0], cell[2])))
                        ys = sorted(set(y for cell in tbl.cells for y in (cell[1], cell[3])))

                        if len(xs) < 2 or len(ys) < 2:
                            continue

                        has_content = True

                        # Set column widths proportional to PDF widths
                        for ci, (cx0, cx1) in enumerate(zip(xs[:-1], xs[1:]), 1):
                            col_letter = get_column_letter(ci)
                            w = max((cx1 - cx0) / COL_WIDTH_FACTOR, 6)
                            ws.column_dimensions[col_letter].width = w

                        # PDF row band → Excel row. For text-based tables, bands with
                        # no characters are dropped (they came out as a blank row
                        # after every data row); ruled tables keep real empty rows.
                        row_of = {}
                        next_row = current_xl_row
                        for ri, (ry0, ry1) in enumerate(zip(ys[:-1], ys[1:])):
                            if text_based and not any(
                                ry0 <= (c['top'] + c['bottom']) / 2 <= ry1 and xs[0] <= c['x0'] <= xs[-1]
                                for c in all_chars if c['text'].strip()
                            ):
                                row_of[ri] = None
                                continue
                            row_of[ri] = next_row
                            ws.row_dimensions[next_row].height = max((ry1 - ry0) * ROW_HEIGHT_FACTOR, 12)
                            next_row += 1

                        merged_done = set()

                        for cell_bbox in tbl.cells:
                            cx0, cy0, cx1, cy1 = cell_bbox

                            if cx0 not in xs or cx1 not in xs or cy0 not in ys or cy1 not in ys:
                                continue

                            xl_col = xs.index(cx0) + 1
                            first_ri = ys.index(cy0)
                            xl_row = row_of.get(first_ri)
                            if xl_row is None:
                                continue
                            col_span = xs.index(cx1) - xs.index(cx0)
                            covered = [row_of[r] for r in range(first_ri, ys.index(cy1)) if row_of.get(r) is not None]
                            row_span = (max(covered) - xl_row + 1) if covered else 1

                            if (xl_row, xl_col) in merged_done:
                                continue
                            merged_done.add((xl_row, xl_col))

                            # ── Cell text ──
                            cell_chars = chars_in_bbox(all_chars, cx0, cy0, cx1, cy1)
                            text = cell_text_from_chars(all_chars, cx0, cy0, cx1, cy1)

                            safe_cell_write(ws, xl_row, xl_col, text if text else None)
                            xl_cell = ws.cell(row=xl_row, column=xl_col)

                            # ── Font styling ──
                            fontnames = [c.get('fontname', '') for c in cell_chars if c.get('fontname')]
                            sizes     = [c.get('size', 11) for c in cell_chars if c.get('size') and c.get('size') > 0]
                            colors    = [c.get('non_stroking_color') for c in cell_chars if c.get('non_stroking_color') is not None]

                            fontname  = dominant(fontnames) or ''
                            raw_size  = dominant(sizes) or 11
                            # PDF sizes are in pts; enforce readable minimum of 10pt
                            # and cap at 36pt to avoid oversized headers blowing up layout
                            font_size = max(min(round(raw_size), 36), 10)
                            text_hex  = color_to_hex(dominant(colors)) or '000000'

                            # ── Background fill ──
                            bg_hex = None
                            bg_rect = fill_behind(all_rects, cx0, cy0, cx1, cy1)
                            if bg_rect:
                                bg_hex = color_to_hex(bg_rect.get('non_stroking_color'))
                                if bg_hex and bg_hex.upper() not in ('FFFFFF', 'FEFEFE', 'FDFDFD'):
                                    xl_cell.fill = PatternFill(start_color=bg_hex, end_color=bg_hex, fill_type='solid')
                                else:
                                    bg_hex = None
                            # White header text whose dark fill wasn't found would
                            # be invisible - fall back to black.
                            if not bg_hex and is_light(text_hex):
                                text_hex = '000000'

                            xl_cell.font = Font(
                                name=excel_font_name(fontname),
                                bold=is_bold(fontname),
                                italic=is_italic(fontname),
                                size=font_size,
                                color=text_hex,
                            )

                            # ── Alignment ──
                            h_align = detect_h_align(cell_chars, cx0, cx1)
                            xl_cell.alignment = Alignment(horizontal=h_align, vertical='center', wrap_text=True)

                            # ── Borders ──
                            xl_cell.border = Border(
                                left=Side(style='thin', color='AAAAAA'),
                                right=Side(style='thin', color='AAAAAA'),
                                top=Side(style='thin', color='AAAAAA'),
                                bottom=Side(style='thin', color='AAAAAA'),
                            )

                            # ── Merge cells ──
                            if col_span > 1 or row_span > 1:
                                end_col = xl_col + col_span - 1
                                end_row = xl_row + row_span - 1
                                try:
                                    ws.merge_cells(start_row=xl_row, start_column=xl_col,
                                                   end_row=end_row, end_column=end_col)
                                except Exception:
                                    pass
                                for mr in range(xl_row, end_row + 1):
                                    for mc in range(xl_col, end_col + 1):
                                        merged_done.add((mr, mc))

                        current_xl_row = next_row + 1   # table rows + 1 blank separator

                else:
                    # ── No tables: one row per text line, one cell per phrase ──
                    # (write_word_layout gave every word of a paragraph its own
                    # column; it stays for OCR'd scans, whose words come without
                    # reliable spacing.)
                    if not page_words:
                        continue

                    has_content = True
                    text_lines = []
                    for w in sorted(page_words, key=lambda w: (round(w['top']), w['x0'])):
                        if text_lines and abs(text_lines[-1][0] - w['top']) <= 3:
                            text_lines[-1][1].append(w)
                        else:
                            text_lines.append([w['top'], [w]])
                    for xl_row, (_, line_words) in enumerate(text_lines, 1):
                        write_text_line(ws, xl_row, line_words)
                    for col_cells in ws.columns:
                        max_len = max((len(str(c.value or '')) for c in col_cells), default=0)
                        ws.column_dimensions[col_cells[0].column_letter].width = max(min(max_len + 2, 100), 8)

        if not has_content:
            print("NO_TABLES_FOUND")
            return False

        # Numbers are real numbers now, and Excel shows "###" when a number
        # doesn't fit its column - widen (never shrink) those columns.
        for sheet in wb.worksheets:
            need = {}
            for row in sheet.iter_rows():
                for c in row:
                    if isinstance(c.value, (int, float)) and not isinstance(c.value, bool):
                        size = (c.font.sz or 11) if c.font else 11
                        need[c.column_letter] = max(need.get(c.column_letter, 0), (len(f"{c.value:,.2f}") + 2) * size / 11)
            for col, w in need.items():
                dim = sheet.column_dimensions[col]
                if (dim.width or 8.43) < w:
                    dim.width = min(w, 40)

        wb.save(output_xlsx)
        print("SUCCESS")
        return True

    except ImportError as e:
        print(f"IMPORT_ERROR: {e}")
        print("Please install required packages: pip install pdfplumber openpyxl")
        return False
    except Exception as e:
        # Include the exception class: some (e.g. pdfminer's PDFPasswordIncorrect)
        # have an empty message, which left a bare "ERROR:" in the log.
        print(f"ERROR: {type(e).__name__}: {e}")
        import traceback
        traceback.print_exc()
        return False

# Run conversion
if __name__ == "__main__":
    # Paths come from argv (NOT interpolated into the source) so a filename with
    # odd bytes/quotes can never corrupt this script - that previously produced
    # "SyntaxError: source code cannot contain null bytes" and was an injection risk.
    if len(sys.argv) > 3:
        result = convert_ocr_words(sys.argv[3], sys.argv[2])
    else:
        result = convert_pdf_to_excel(sys.argv[1], sys.argv[2])
    sys.exit(0 if result else 1)
