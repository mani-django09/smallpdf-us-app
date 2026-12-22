"""Test Dutch navigation, OCR defaults and a real merged download on disposable servers."""
import os
import re
import fitz
from playwright.sync_api import expect, sync_playwright
from browser import Conversions, frontend


def dutch_journey(page, url):
    page.set_default_timeout(60000)
    page.set_default_navigation_timeout(180000)
    page.route('**/*', lambda r: r.continue_() if r.request.url.startswith(
        (url + '/', Conversions.base + '/')) else r.abort())
    page.goto(url + '/', wait_until='domcontentloaded')
    page.wait_for_function('() => !!window.next?.router?.isReady')
    page.locator('button[aria-label="Switch language"]:visible').first.hover()
    page.locator('a[lang="nl"]:visible').first.click()
    page.wait_for_url('**/nl/')
    for tool in ['', 'ocr-pdf/', 'merge-pdf/']:
        if tool:
            page.goto(url + '/nl/' + tool, wait_until='domcontentloaded')
        page.wait_for_function('() => !!window.next?.router?.isReady')
        expect(page.locator('html')).to_have_attribute('lang', 'nl')
        expect(page.locator('link[hreflang="nl"]')).to_have_attribute('href', re.compile('/nl/' + tool + '$'))
        expect(page.locator('link[rel=canonical]')).to_have_attribute('href', re.compile('/nl/' + tool + '$'))
        for width in [1440, 360]:
            page.set_viewport_size(dict(width=width, height=820))
            expect(page.locator('h1')).to_be_visible()
            assert page.evaluate('document.documentElement.scrollWidth') <= width, tool
            assert '▁' not in page.locator('body').inner_text()
        if not tool:
            expect(page.locator('h1')).to_contain_text('Gratis online PDF-tools')
            print('PASS Dutch language switch and homepage', flush=True)
            continue
        files = ['scan.pdf'] if tool == 'ocr-pdf/' else ['one.pdf', 'two.pdf']
        page.locator('input[type=file]').first.set_input_files([Conversions.d / name for name in files])
        page.wait_for_url('**/nl/' + tool + 'preview/**')
        if tool == 'ocr-pdf/':
            select = page.locator('main select').first
            expect(select).to_have_value('nld')
            expect(select.locator('option')).to_have_count(16)
            print('PASS Dutch OCR selection', flush=True)
    page.get_by_role('button', name='2 PDF-bestanden samenvoegen').first.click()
    page.wait_for_url('**/nl/merge-pdf/download/**')
    with page.expect_download() as download:
        page.locator('main').get_by_role('button', name=re.compile('downloaden', re.I)).first.click()
    with fitz.open(download.value.path(), filetype='pdf') as pdf:
        assert len(pdf) == 2 and 'ALPHA' in pdf[0].get_text() and 'BETA' in pdf[1].get_text()
    print('PASS Dutch two-page merged PDF', flush=True)


if __name__ == '__main__':
    try:
        Conversions.setUpClass()
        url = frontend()
        with sync_playwright() as pw:
            with pw.chromium.launch(channel=os.getenv('PW_CHANNEL')) as browser:
                dutch_journey(browser.new_page(viewport=dict(width=1440, height=900)), url)
    finally:
        Conversions.doClassCleanups()
