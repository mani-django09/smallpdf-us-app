"""Local mobile upload and quota regression checks with disposable files."""
import os
import sqlite3
from contextlib import closing
import fitz
from playwright.sync_api import sync_playwright, expect
from browser import frontend, Conversions


def check(page, url):
    page.set_default_timeout(90000)
    page.route('**/*', lambda route: route.continue_() if
               route.request.url.startswith((url + '/', Conversions.base + '/')) else route.abort())
    for tool in ['merge-pdf', 'compress-pdf', 'ocr-pdf']:
        page.goto(url + '/hi/' + tool + '/', wait_until='domcontentloaded')
        note = page.get_by_test_id('plan-limits-note')
        expect(note).to_be_visible()
        expect(page.locator('a[href="#main-content"]').first).to_have_text('मुख्य सामग्री पर जाएँ')
        if tool == 'ocr-pdf':
            expect(note).to_contain_text('दिन में 1 बार OCR')
            expect(note).not_to_contain_text('5 रूपांतरण')
        else:
            expect(note).to_contain_text('5 रूपांतरण')
        toggle = note.locator('button')
        upload = note.locator('..').locator('button').filter(has_text='चुनें').first
        for width in [320, 360, 390]:
            page.set_viewport_size(dict(width=width, height=780))
            expect(upload).to_be_visible()
            box = upload.bounding_box()
            assert page.evaluate('document.documentElement.scrollWidth') <= width, (tool, width,
                page.evaluate('''() => [...document.querySelectorAll('*')].filter(e =>
                  e.getBoundingClientRect().right > innerWidth).slice(0,4).map(e => e.outerHTML.slice(0,100))'''))
            assert box['height'] >= 44 and box['y'] + box['height'] <= 780, (tool, width, box)
            print('PASS', tool, width, round(box['y'] + box['height']), flush=True)
        toggle.click()
        expect(toggle).to_have_attribute('aria-expanded', 'true')
        expect(note.locator('a[href*="privacy"]')).to_be_visible()
        toggle.click()
        with page.expect_file_chooser() as chooser:
            upload.click()
        if tool == 'ocr-pdf':
            with fitz.open(Conversions.d / 'pages.pdf') as doc:
                doc.new_page()
                doc.save(Conversions.d / 'three.pdf')
            chooser.value.set_files(Conversions.d / 'three.pdf')
            page.wait_for_url('**/preview/**')
            select = page.locator('#main-content select').first
            expect(select).to_have_value('hin')
            expect(select.locator('option')).to_have_count(16)
            submit = page.get_by_role('button', name='OCR चलाएँ - टेक्स्ट निकालें')
            submit.click()
            expect(page.locator('#main-content [role=alert]').first).to_contain_text('2 पेज')
            expect(page.locator('#main-content a[href*="pricing"]').first).to_be_visible()
            print('PASS Hindi OCR page limit', flush=True)
            with (Conversions.d / 'scan.pdf').open('rb') as scan:
                result = Conversions.http.post(Conversions.base + '/api/ocr-pdf',
                                               files={'file': ('scan.pdf', scan, 'application/pdf')}, data={'language': 'eng'}, timeout=120)
                assert result.ok, result.text[:200]
            page.get_by_role('button', name='दोबारा कोशिश करें').first.click()
            submit.click()
            timer = page.get_by_role('timer')
            expect(timer).to_be_visible()
            first = timer.inner_text()
            expect(timer).not_to_have_text(first)
            with closing(sqlite3.connect(Conversions.d / 'database.sqlite')) as db:
                used = db.execute("SELECT MAX(count) FROM rate_limits WHERE bucket='conv-daily'").fetchone()[0]
                assert used == 1, used
            print('PASS daily quota, countdown and rejected request refunds', flush=True)


if __name__ == '__main__':
    try:
        Conversions.setUpClass()
        url = frontend()
        with sync_playwright() as pw:
            with pw.chromium.launch(channel=os.getenv('PW_CHANNEL')) as browser:
                check(browser.new_page(viewport=dict(width=360, height=780)), url)
    finally:
        Conversions.doClassCleanups()
