"""Read-only production smoke test. Run with python -X utf8 backend/tests/public_pages.py."""
import os
import re
import sys

from playwright.sync_api import expect, sync_playwright


def check_expiry(browser):
    # Exercise the deployed JS with browser-local responses, without uploading a file.
    with browser.new_context(service_workers='block') as context:
        page = context.new_page()
        job = 'smoke-expiry'
        page.route('**/api/compress-meta/*', lambda r: r.fulfill(json={
            'success': True, 'jobId': job, 'fileCount': 1, 'fileName': 'sample.pdf',
            'totalOriginalSize': 2048, 'compressedSize': 1024,
        }))
        for status in (404, 410):
            page.route('**/api/download-compressed/*', lambda r: r.fulfill(status=status))
            page.goto('https://smallpdf.us/compress-pdf/download/?jobId=' + job,
                      wait_until='domcontentloaded')
            page.locator('#main-content').get_by_role('button', name=re.compile('^Download')).first.click()
            expect(page.locator('h1[role=alert]')).to_contain_text('could not be found or has expired')
            page.unroute('**/api/download-compressed/*')
            print('PASS simulated file expiry', status, flush=True)


def main():
    failed = []
    with sync_playwright() as pw:
        with pw.chromium.launch(channel=os.getenv('PW_CHANNEL')) as browser:
            for width, paths in [
                (1440, ['/', '/compress-pdf/', '/pricing/', '/about/']),
                (360, ['/', '/hi/merge-pdf/', '/hi/pricing/', '/ocr-pdf/']),
            ]:
                with browser.new_context(viewport={'width': width, 'height': 900},
                                         is_mobile=width == 360, has_touch=width == 360) as context:
                    for path in paths:
                        page = context.new_page()
                        errors = []
                        page.on('pageerror', lambda error: errors.append(str(error)[:120]))
                        try:
                            response = page.goto('https://smallpdf.us' + path,
                                                 wait_until='domcontentloaded', timeout=45000)
                            print(width, path, response.status, response.headers.get('cf-ray', ''),
                                  flush=True)
                            if response.status != 200:
                                raise RuntimeError(page.title())
                            page.wait_for_function('() => window.next?.router?.isReady', timeout=20000)
                            heading = page.locator('h1:visible').first.inner_text(timeout=10000).strip()
                            if path == '/about/':
                                expect(page.get_by_text('Languages', exact=True).locator('..')).to_contain_text('18')
                            overflow = page.evaluate('document.documentElement.scrollWidth - innerWidth')
                            if not heading or overflow > 1 or errors:
                                raise RuntimeError((heading, overflow, errors))
                            print('PASS', heading[:85], flush=True)
                        except Exception as error:
                            failed.append((width, path))
                            print('FAIL', str(error)[:220], flush=True)
                        finally:
                            page.close()
            check_expiry(browser)
    print('Failed:', failed)
    return int(bool(failed))


if __name__ == '__main__':
    sys.exit(main())
