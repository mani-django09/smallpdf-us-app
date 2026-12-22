"""Regression tests on a disposable server with generated files and a fixture account."""
import json
import sys
from pathlib import Path
from browser import Conversions, PASSWORD, frontend, sync_playwright, expect, journey


def batch(page, url, tool, paid):
    page.set_default_timeout(90000)
    page.goto(f'{url}/{tool}/', wait_until='domcontentloaded', timeout=180000)
    page.wait_for_function('() => !!window.next?.router?.isReady')
    if paid:
        page.wait_for_function("() => !document.body.innerText.includes('Sign Up Free')", timeout=30000)
        page.wait_for_timeout(750)
    sample = {'word-to-pdf': 'input.docx', 'excel-to-pdf': 'input.xlsx'}.get(tool)
    names = [sample, sample] if sample else ['one.pdf', 'two.pdf']
    page.locator('input[type=file]').first.set_input_files([Conversions.d / n for n in names])
    dialog = page.locator('dialog[open]')
    expect(dialog.locator('li')).to_have_count(2)
    dialog.get_by_role('button', name='Convert files (2)').click()
    try:
        page.wait_for_function("() => document.querySelectorAll('dialog li a[download]').length >= 2 || document.querySelector('dialog [role=alert]')", timeout=240000)
        expect(dialog.locator('li a[download]').first).to_be_visible()
        for index in range(2):
            link = dialog.locator('li').nth(index).locator('a[download]').first
            expect(link).to_be_visible(timeout=120000)
            response = Conversions.http.get(link.get_attribute('href'), timeout=45)
            assert response.ok and response.content.startswith((b'%PDF', b'\xff\xd8', b'\x89PNG', b'PK'))
    except Exception:
        print(dialog.inner_text()[:500], flush=True)
        raise


def main():
    failures = []
    try:
        Conversions.setUpClass()
        token = Conversions.http.post(Conversions.base + '/api/auth/login',
            json={'email': 'batch@example.invalid', 'password': PASSWORD}, timeout=20).json()['token']
        url = frontend()
        with sync_playwright() as pw:
            args = ['--host-resolver-rules=MAP localhost 127.0.0.1, MAP * ~NOTFOUND, EXCLUDE 127.0.0.1']
            with pw.chromium.launch(channel=None if Path(pw.chromium.executable_path).exists() else 'chrome', args=args) as browser:
                for tool in sys.argv[1:] or ['pdf-to-jpg', 'split-pdf', 'pdf-to-png', 'ocr-pdf', 'word-to-pdf', 'excel-to-pdf', 'single']:
                    print(tool, flush=True)
                    with browser.new_context() as context:
                        page = context.new_page()
                        page.on('pageerror', lambda e: print('Page error', str(e)[:180], flush=True))
                        paid = tool not in ('pdf-to-jpg', 'single')
                        if paid:
                            page.add_init_script("localStorage.setItem('auth_token'," + json.dumps(token) + ")")
                        try:
                            if tool == 'single':
                                journey(page, url, 'pdf-to-jpg')
                            else:
                                batch(page, url, tool, paid)
                            print('PASS', tool, flush=True)
                        except Exception as exc:
                            print('FAIL', tool, str(exc)[:350], flush=True)
                            failures.append(tool)
        return int(bool(failures))
    finally:
        Conversions.doClassCleanups()


if __name__ == '__main__':
    sys.exit(main())
