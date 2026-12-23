"""Guest journeys in a real browser. Run from repo root or via npm --prefix frontend run test:browser."""
import os
import re
import socket
import sqlite3
import subprocess
import sys
import time
from contextlib import closing
from pathlib import Path
from zipfile import ZipFile

import fitz
from PIL import Image
from playwright.sync_api import expect, sync_playwright
from real_files import Conversions, ROOT, PASSWORD, slides

FRONT = ROOT.parent / 'frontend'
FILES = {
    'merge-pdf': ['one.pdf', 'two.pdf'], 'split-pdf': ['pages.pdf'],
    'compress-pdf': ['large.pdf'], 'unlock-pdf': ['locked.pdf'], 'ocr-pdf': ['scan.pdf'],
    'pdf-to-excel': ['table.pdf'], 'word-to-pdf': ['input.docx'],
    'excel-to-pdf': ['input.xlsx'], 'ppt-to-pdf': ['slides.pptx'],
    'heic-to-jpg': ['photo.heic'], 'heic-to-png': ['photo.heic'],
    'webp-to-png': ['photo.webp'], 'png-to-webp': ['photo.png'],
    'png-to-pdf': ['photo.png'], 'jpg-to-pdf': ['photo.jpg'],
}
TOOLS = sorted({p.parent.name for p in (FRONT / 'pages').glob('*/download.js')} |
               {p.stem for p in (FRONT / 'pages').glob('compress-image-to-*kb.js')})
ACTION = {
    'sign-pdf': '^Apply signatures', 'add-watermark-pdf': '^Apply watermark',
    'merge-pdf': r'^Merge 2 PDF Files', 'split-pdf': '^Split PDF & Extract',
    'pdf-to-text': '^Extract Text', 'add-page-numbers': '^Add Page Numbers',
    'rotate-pdf': '^Rotate PDF', 'protect-pdf': '^Protect PDF',
    'unlock-pdf': '^Unlock 1 PDF', 'ocr-pdf': '^Run OCR',
    'redact-pdf': '^Redact & Download', 'edit-pdf': '^Save & Download',
    'png-to-pdf': '^Create PDF', 'pdf-to-png': '^Download Selected',
    'pdf-to-jpg': '^Extract JPG Images',
}


def frontend():
    with socket.socket() as sock:
        for port in ([3006, 3001] if os.getenv('MOBILE_TEST') == '1' else [3002, 3000]):
            try:
                sock.bind(('127.0.0.1', port))
                break
            except OSError:
                continue
        else:
            raise RuntimeError('No free local frontend port')
    url = f'http://localhost:{port}'
    env = dict(os.environ, BROWSER_TEST='1', NEXT_TELEMETRY_DISABLED='1',
               NEXT_PUBLIC_API_URL=Conversions.base, NEXT_PUBLIC_SITE_URL=url, NODE_ENV='development')
    # Next forks a worker for getStaticPaths. Do not let it inherit the inline
    # Node launcher (-e), which would start another server on the same port.
    code = """process.execArgv = []
const app = require('next')({dev:true, hostname:'127.0.0.1', port:PORT})
app.prepare().then(() => require('http').createServer(app.getRequestHandler()).listen(PORT,'127.0.0.1', () => console.log('TEST_READY')))"""
    log = Conversions.d / 'next.log'
    with log.open('wb') as f:
        proc = subprocess.Popen(['node', '-e', code.replace('PORT', str(port))], cwd=FRONT,
                                env=env, stdout=f, stderr=subprocess.STDOUT)
    Conversions.addClassCleanup(proc.wait, timeout=15)
    Conversions.addClassCleanup(proc.terminate)
    for _ in range(450):
        if proc.poll() is not None:
            break
        try:
            with socket.create_connection(('127.0.0.1', port), timeout=1):
                if 'TEST_READY' in log.read_text(errors='replace'):
                    return url
            time.sleep(.2)
        except OSError:
            time.sleep(.2)
    raise RuntimeError(log.read_text(errors='replace')[-1400:])


def outputs():
    return {p for folder in ['uploads', 'converted', 'compressed', 'downloads', 'unlocked']
            for p in (Conversions.d / folder).rglob('*') if p.is_file()}


def check_download(path, tool):
    if tool == 'pdf-to-text':
        assert 'ALPHA' in path.read_text(encoding='utf8')
    elif tool in ('pdf-to-word', 'pdf-to-ppt', 'pdf-to-excel'):
        part = {'pdf-to-word': 'word/document.xml', 'pdf-to-ppt': 'ppt/presentation.xml',
                'pdf-to-excel': 'xl/workbook.xml'}[tool]
        with ZipFile(path) as archive:
            assert part in archive.namelist() and not archive.testzip()
    elif tool.startswith('compress-image') or tool.endswith(('-jpg', '-png', '-webp')):
        with Image.open(path) as image:
            image.load()
            assert image.width and image.height
    else:
        with fitz.open(stream=path.read_bytes(), filetype='pdf') as pdf:
            if tool == 'protect-pdf':
                assert pdf.needs_pass and pdf.authenticate(PASSWORD)
            assert not pdf.is_encrypted and len(pdf) > 0
            if tool == 'merge-pdf':
                assert len(pdf) == 2 and 'BETA' in pdf[1].get_text()
            if tool == 'add-page-numbers':
                assert 'Page 7' in pdf[0].get_text() and 'ALPHA' in pdf[0].get_text()
            if tool == 'rotate-pdf':
                assert pdf[0].rotation == 90
            if tool == 'edit-pdf':
                assert 'EDITED' in pdf[0].get_text()
            if tool == 'redact-pdf':
                assert 'ALPHA' not in pdf[0].get_text()


def journey(page, url, tool, verify=None):
    with closing(sqlite3.connect(Conversions.d / 'database.sqlite')) as db:
        db.execute("DELETE FROM rate_limits WHERE bucket IN ('conv-daily','ocr-daily')")
        db.commit()
    before = outputs()
    uploads = []
    if tool in ('sign-pdf', 'add-watermark-pdf'):
        # Inspect this tab, not the output directory shared with other test clients.
        def track_upload(request):
            if request.headers.get('content-type', '').startswith('multipart/form-data'):
                uploads.append(request.url.split('?')[0])
        page.on('request', track_upload)
    page.on('dialog', lambda d: d.accept())
    page.set_default_timeout(20000)
    page.set_default_navigation_timeout(180000)
    def check_width(stage):
        width = page.evaluate('document.documentElement.scrollWidth')
        if width > page.viewport_size['width'] + 1:
            print('OVERFLOW', tool, stage, width, page.evaluate('''() =>
                [...document.querySelectorAll('main *')].filter(e => e.getBoundingClientRect().right > innerWidth + 1)
                .slice(0,3).map(e => e.outerHTML.slice(0,90))'''), flush=True)
    def button(pattern):
        return page.locator('#main-content').get_by_role('button', name=re.compile(pattern, re.I)).first
    names = FILES.get(tool, ['photo.jpg' if tool.startswith('compress-image') else 'one.pdf'])
    if tool in ('pdf-to-word', 'excel-to-pdf', 'ppt-to-pdf'):
        # Compile the route first on slow Windows dev servers. This request
        # does not execute page JS or populate any browser selection.
        print('  compiling preview', flush=True)
        preview = page.request.get(f'{url}/{tool}/preview/', timeout=180000)
        expect(preview).to_be_ok()
        preview.dispose()
    page.goto(url + '/' + tool + '/', wait_until='domcontentloaded')
    page.wait_for_function('() => !!window.next?.router?.isReady')
    check_width('upload')
    expect(page.get_by_test_id('plan-limits-note')).to_have_count(0)
    page.locator('input[type=file]').first.set_input_files([Conversions.d / n for n in names])
    page.wait_for_url('**/preview/**', wait_until='commit', timeout=60000)
    action = '^Compress 1' if tool.startswith('compress-') else ACTION.get(tool, r'^Convert (?:1|to)\b')
    for reload in (False, True):
        if reload:
            page.reload(wait_until='domcontentloaded')
        expect(button(action)).to_be_visible(timeout=60000)
        expect(page).to_have_url(re.compile('/preview/'))
        if tool == 'pdf-to-word':
            expect(page.locator('#main-content').get_by_text(names[0], exact=True)).to_be_visible()
        print('  preview restored' if reload else '  first selection OK', flush=True)
    if tool == 'split-pdf':
        button('^1$').click()
        expect(button('^1$')).to_have_attribute('aria-pressed', 'false')
        button('^1$').click()
    if tool in ('protect-pdf', 'unlock-pdf'):
        page.locator('input[type=password]').first.fill(PASSWORD)
        if tool == 'protect-pdf':
            page.locator('input[type=password]').nth(1).fill(PASSWORD)
    if tool == 'add-page-numbers':
        page.get_by_label('Starting number').fill('7')
        page.get_by_role('combobox', name='Format').select_option('page')
    if tool == 'rotate-pdf':
        button('^Right$').click()
    if tool == 'edit-pdf':
        page.locator('[title^="ALPHA"]').first.click(timeout=90000)
        page.keyboard.press('Control+a')
        page.keyboard.type('EDITED')
        page.keyboard.press('Enter')
    if tool == 'redact-pdf':
        search = page.locator('input[type=search]')
        search.fill('ALPHA', timeout=90000)
        search.press('Enter')
    if tool == 'sign-pdf':
        button('^Type$').click()
        page.get_by_placeholder('Your name').fill('Demo Tester')
        button('^Place signature$').click()
    check_width('preview')
    print('  converting', flush=True)
    button(action).click()
    page.wait_for_url('**/download/**', wait_until='domcontentloaded', timeout=45000 if verify else 180000)
    if tool == 'merge-pdf':
        expect(page.get_by_text('2 files combined into one document', exact=True)).to_be_visible()
        expect(page.get_by_text('Pages', exact=True).first).to_be_visible()
        expect(page.get_by_text('<3s', exact=True)).to_have_count(0)
    if verify:
        return verify(page, tool)
    check_width('download')
    print('  downloading', flush=True)
    with page.expect_download(timeout=20000) as event:
        if tool in ('sign-pdf', 'add-watermark-pdf'):
            page.locator('#main-content a[download]').first.click()
        else:
            button('^Download').click()
    check_width('result')
    expect(button('^Delete now$')).to_have_count(0)
    expect(page.locator('main a[href$="#retention"]')).to_have_count(0)
    path = event.value.path()
    print('  checking', event.value.suggested_filename, flush=True)
    check_download(path, tool)
    created = outputs() - before
    if tool in ('sign-pdf', 'add-watermark-pdf'):
        assert not uploads, f'Local editor sent a file: {uploads}'
        return
    assert created, 'No stored output'
    # Clean up via the API even though results no longer show a Delete now button.
    token = page.evaluate("""() => {
        for (const raw of Object.values(sessionStorage)) {
            try {
                const result = JSON.parse(raw)
                if (result?.guestDeleteToken) return result.guestDeleteToken
            } catch {}
        }
    }""")
    assert token, 'Missing guest cleanup token'
    response = page.request.delete(Conversions.base + '/api/guest-file', data={'token': token})
    assert response.ok and response.json()['success']
    left = [str(p.relative_to(Conversions.d)) for p in created if p.exists()]
    assert not left, f'Files still present: {left}'


def main():
    tools = sys.argv[1:] or TOOLS
    assert tools and set(tools) <= set(TOOLS)
    failed = []
    mobile = os.getenv('MOBILE_TEST') == '1'
    viewport = {'width': 360, 'height': 800} if mobile else {'width': 1440, 'height': 960}
    try:
        Conversions.setUpClass()
        if 'ppt-to-pdf' in tools:
            slides(Conversions.d)
        url = frontend()
        with sync_playwright() as pw:
            args = ['--host-resolver-rules=MAP localhost 127.0.0.1, MAP * ~NOTFOUND, EXCLUDE 127.0.0.1, EXCLUDE cdnjs.cloudflare.com']
            channel = os.getenv('PW_CHANNEL')
            if not channel and sys.platform == 'win32' and not Path(pw.chromium.executable_path).exists():
                chrome = Path(os.environ.get('ProgramFiles', 'C:/Program Files')) / 'Google/Chrome/Application/chrome.exe'
                if chrome.is_file():
                    channel = 'chrome'
            with pw.chromium.launch(channel=channel, args=args) as browser:
                for tool in tools:
                    print(tool, flush=True)
                    with browser.new_context(accept_downloads=True, viewport=viewport, is_mobile=mobile, has_touch=mobile) as context:
                        page = context.new_page()
                        page.on('requestfailed', lambda r: print(r.url[:90], r.failure, flush=True)
                                if 'cdnjs.' in r.url or (r.url.startswith(Conversions.base)
                                and '/api/tool-progress/' not in r.url) else None)
                        page.on('pageerror', lambda e: print('Page error', str(e)[:120]))
                        try:
                            journey(page, url, tool)
                            print('PASS', tool, flush=True)
                        except Exception as e:
                            failed.append(tool)
                            print('FAIL', tool, page.url.split('?')[0], str(e)[:300], flush=True)
                            try:
                                print(page.locator('body').inner_text(timeout=2000)[:540], flush=True)
                            except Exception:
                                pass
        print(len(tools) - len(failed), 'passed. Failed:', failed)
        return int(bool(failed))
    finally:
        Conversions.doClassCleanups()


if __name__ == '__main__':
    sys.exit(main())
