"""Check host routing and the public API home without using live DNS or credentials."""
from http.client import HTTPConnection
from pathlib import Path
from tempfile import TemporaryDirectory
from urllib.parse import urlsplit
import os
from browser import FRONT, Conversions, frontend, sync_playwright, expect

def check(site):
    for host, landing in [('developers.smallpdf.us', True), ('smallpdf.us', False)]:
        conn = HTTPConnection('127.0.0.1', urlsplit(site).port, timeout=180)
        conn.request('GET', '/', headers={'Host': host})
        response = conn.getresponse()
        html = response.read().decode()
        conn.close()
        print(host, response.status, len(html), flush=True)
        assert response.status == 200 and ('Build PDF tools' in html) == landing
    with sync_playwright() as pw:
        channel = None if Path(pw.chromium.executable_path).exists() else 'chrome'
        with pw.chromium.launch(channel=channel) as browser:
            page = browser.new_page(viewport={'width': 1440, 'height': 960})
            page.route('**/api/developer-plans', lambda route: route.fulfill(json={'includedCalls': 50}))
            page.goto(site + '/developers/home/', wait_until='domcontentloaded', timeout=150000)
            expect(page.get_by_text('50 free live calls', exact=False)).to_be_visible(timeout=30000)
            for width in [1440, 375, 320]:
                page.set_viewport_size({'width': width,'height': 960})
                assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')
                if os.environ.get('DEVELOPER_PREVIEW') and width != 320:
                    page.screenshot(path=FRONT / '.next-browser' / ('developer-home-%d.png' % width), full_page=True)
            page.get_by_role('button', name='Menu').click()
            expect(page.get_by_role('link', name='API reference')).to_be_visible()
            page.get_by_role('button', name='Menu').click()
            for op, method in [('Merge','merge'),('HTML to PDF','html-to-pdf'),('Compress','compress')]:
                page.get_by_role('button', name=op, exact=True).click()
                for language in ['cURL', 'Python SDK', 'Node SDK']:
                    page.get_by_role('button', name=language, exact=True).click()
                    example = page.locator('pre').inner_text()
                    assert method.split('-')[0] in example and 'input' in example, example
            assert not page.locator('#gpt-js').count()
            for link in page.locator('a[download]').all():
                assert (FRONT / 'public' / link.get_attribute('href').lstrip('/')).is_file()
            expect(page.get_by_text('Get a free API key')).to_have_attribute('href','https://smallpdf.us/developers/console/#overview')

if __name__ == '__main__':
    (FRONT / '.next-browser').mkdir(exist_ok=True)
    with TemporaryDirectory() as tmp, TemporaryDirectory(dir=FRONT / '.next-browser', prefix='api-home-') as build:
        os.environ['DASHBOARD_TEST_DIR'] = Path(build).name
        Conversions.d = Path(tmp)
        Conversions.base = 'http://localhost:5011'
        try:
            check(frontend())
            print('Developer landing checks passed')
        except Exception:
            print((Path(tmp) / 'next.log').read_text(errors='replace')[-1400:])
            raise
        finally:
            Conversions.doClassCleanups()
