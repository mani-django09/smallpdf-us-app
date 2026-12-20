"""File-only conversions for API workers. No browser, scripts or external resources."""
from html import escape
from html.parser import HTMLParser
from pathlib import Path
import re
import sys


class StaticHTML(HTMLParser):
    tags = set("p div span section article header footer h1 h2 h3 h4 h5 h6 b i u em strong small "
               "sub sup blockquote pre code ol ul li table thead tbody tfoot tr th td br hr".split())
    hidden = {"head", "script", "style", "iframe", "template", "object", "svg"}
    css = set("color background-color font-size font-weight font-style text-align text-decoration "
              "border border-collapse padding margin width line-height".split())

    def __init__(self):
        super().__init__()
        self.skip = []
        self.parts = []
        self.visible = False

    def handle_starttag(self, tag, attrs):
        if tag in self.hidden:
            self.skip.append(tag)
        if self.skip or tag not in self.tags:
            return
        styles = []
        for rule in (dict(attrs).get("style") or "").split(";"):
            key, _, value = rule.partition(":")
            if key.strip().lower() in self.css and re.fullmatch(r"[a-zA-Z0-9 #.%+-]{1,64}", value):
                styles.append(key.strip().lower() + ":" + value)
        self.parts.append(f'<{tag} style="{";".join(styles)}">')

    def handle_endtag(self, tag):
        if self.skip:
            if self.skip[-1] == tag:
                self.skip.pop()
        elif tag in self.tags and tag not in ("br", "hr"):
            self.parts.append(f"</{tag}>")

    def handle_data(self, data):
        if not self.skip:
            self.parts.append(escape(data))
            self.visible |= bool(data.strip())


def html_pdf(source, output, size):
    import fitz
    parsed = StaticHTML()
    parsed.feed(source.read_text(encoding="utf-8-sig"))
    parsed.close()
    if not parsed.visible:
        return False
    page = fitz.paper_rect(size)
    frame = page + (36, 36, -36, -36)
    styles = """
        body { font-family: sans-serif; font-size: 11pt; line-height: 1.4 }
        table { border-collapse: collapse; margin: 10pt 0 }
        th, td { padding: 5pt 12pt; border: 0.5pt solid #cbd5e1; text-align: left }
        th { background-color: #edf3f8 }
    """
    story = fitz.Story(html="".join(parsed.parts), user_css=styles)
    writer = fitz.DocumentWriter(str(output))
    try:
        for _ in range(100):
            more, _ = story.place(frame)
            story.draw(writer.begin_page(page))
            writer.end_page()
            if not more:
                return True
        return False
    finally:
        writer.close()


def excel(source, output):
    from pdf_to_excel_converter import convert_pdf_to_excel
    from openpyxl import load_workbook
    if not convert_pdf_to_excel(str(source), str(output)):
        return False
    # Extracted PDF values are data, including cells starting with '='.
    book = load_workbook(output)
    for sheet in book:
        for row in sheet:
            for cell in row:
                if cell.data_type == "f":
                    cell.data_type = "s"
    book.save(output)
    return True


if __name__ == "__main__":
    op, src, dest, size = sys.argv[1:]
    try:
        ok = (html_pdf(Path(src), Path(dest), size) if op == "html-to-pdf"
              else excel(Path(src), Path(dest)))
    except ValueError:
        ok = False
    sys.exit(0 if ok else 2)
