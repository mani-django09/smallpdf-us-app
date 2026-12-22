"""Run against a built frontend, e.g. python backend/tests/download_features.py frontend."""
from browser import FILES, TOOLS, journey, check_download
from real_files import Conversions, PASSWORD, slides
from playwright.sync_api import sync_playwright
from contextlib import closing
from pathlib import Path
from zipfile import ZipFile
from PIL import Image
import io
import json
import os
import re
import socket
import sqlite3
import subprocess
import sys
import time
from urllib.parse import urlsplit
import traceback

LOCAL = {'add-watermark-pdf', 'sign-pdf'}


def verify(p, tool, fmt='pdf'):
    if tool == 'ocr-pdf' and fmt != 'pdf':
        p.get_by_label('Preview and sharing format').select_option(fmt)
    kind = {'docx': 'pdf-to-word', 'txt': 'ocr-text'}.get(fmt, tool)
    def validate(file):
        if kind == 'pdf-to-jpg' and os.getenv('TEST_JPG_ZIP'):
            with ZipFile(file) as archive:
                assert len(archive.namelist()) == 2 and not archive.testzip()
                for member in archive.namelist():
                    with Image.open(io.BytesIO(archive.read(member))) as image:
                        image.load()
                        assert image.format == 'JPEG'
        elif kind == 'ocr-text':
            assert file.read_text(encoding='utf8').strip()
        else:
            check_download(file, kind)
    p.set_default_timeout(15000)
    field = p.get_by_label('File name', exact=True)
    for label in ('Was this result useful?', 'Get notified about new tools', 'Notify me', 'Google Drive'):
        assert p.get_by_text(label, exact=True).count() == 0, label
    field.fill('review-01')
    panel = field.locator('../..')
    button = lambda name: panel.get_by_role('button', name=name, exact=True)
    button('Preview').click()
    preview = panel.locator('iframe[src^="blob:"],img[src^="blob:"],pre').first
    preview.wait_for()
    if preview.evaluate('e=>e.tagName') == 'IMG':
        preview.evaluate('e=>e.decode()')
    if preview.evaluate('e=>e.tagName') == 'PRE':
        assert preview.inner_text().strip()
    clock = panel.locator('bdi.tabular-nums').first
    before = clock.inner_text() if clock.count() else ''
    with p.expect_download() as dl:
        if fmt != 'pdf':
            p.get_by_role('button', name=re.compile('^Download .*' + fmt, re.I)).first.click()
        elif tool in LOCAL:
            p.locator('a[download]').first.click()
        else:
            p.locator('#main-content').get_by_role('button', name=re.compile('^Download', re.I)).first.click()
    path = dl.value.path()
    name = dl.value.suggested_filename
    assert name.startswith('review-01.'), name
    validate(path)
    print('  preview+rename', name, flush=True)
    button('Password link').click()
    panel.locator('input[type=password]').fill('test-only-example')
    button('Create link').click()
    link = panel.locator('input[readonly]').input_value()
    endpoint = Conversions.base + urlsplit(link).path
    assert Conversions.http.post(endpoint, data={'password': 'wrong'}, timeout=10).status_code == 403
    res = Conversions.http.post(endpoint, data={'password': 'test-only-example'}, timeout=10)
    assert res.status_code == 200 and res.content == path.read_bytes()
    assert name in res.headers['content-disposition']
    print('  share OK', flush=True)
    text = panel.inner_text()
    if tool not in LOCAL:
        assert before and ('Conversion time' in text or 'Conversion incl. upload' in text), text[:220]
        p.wait_for_function('s=>document.querySelector("bdi.tabular-nums")?.innerText!==s', arg=before)
    else:
        assert 'Conversion time' in text and 'local' in text.lower(), text[:200]
    print('  timing OK', flush=True)
    assert button('Convert again').count(), text[:200]
    if tool == 'ocr-pdf' and not os.getenv('TEST_OCR_PRO'):
        button('Convert again').click()
        panel.get_by_text(re.compile('Free OCR is limited')).wait_for()
        return
    with p.expect_download(timeout=45000) as repeat:
        button('Convert again').click()
    assert repeat.value.suggested_filename == name
    validate(repeat.value.path())
    if tool == 'ocr-pdf' and fmt == 'pdf' and os.getenv('TEST_OCR_PRO'):
        verify(p, tool, 'docx')
        verify(p, tool, 'txt')


def install(p, url):
    def route(r):
        req = r.request
        u = urlsplit(req.url)
        headers = {'access-control-allow-origin': url, 'access-control-allow-headers': req.headers.get('access-control-request-headers', '*'),
                   'access-control-allow-methods': 'GET,POST,OPTIONS,DELETE', 'access-control-allow-credentials': 'true',
                   'access-control-expose-headers': 'content-disposition,x-target-reached'}
        if req.method == 'OPTIONS':
            return r.fulfill(status=204, headers=headers)
        if u.path.startswith('/api/tool-progress/'):
            return r.abort()
        if req.url.startswith(Conversions.base + '/'):
            return r.continue_()
        return r.continue_() if req.url.startswith(url + '/') else r.abort()
    # Route the browser's actual multipart streams directly to the disposable
    # backend. Chrome's request inspector omits file-backed multipart bytes.
    p.add_init_script(r'''(() => {
        const local = value => {
          if (typeof value !== 'string') return value
          const u = new URL(value, location.href)
          return /^\/(api|uploads)\//.test(u.pathname) ? 'BASE' + u.pathname + u.search : value
        }
        const open = XMLHttpRequest.prototype.open
        XMLHttpRequest.prototype.open = function(method,url,...rest) { return open.call(this,method,local(url),...rest) }
        const fetch = window.fetch.bind(window)
        window.fetch = (url,...args) => fetch(local(url),...args)
    })()'''.replace('BASE', Conversions.base))
    p.route('**/*', route)
    p.on('pageerror', lambda e: print('  JS', str(e)[:120], flush=True))


def main():
    root = Path(sys.argv[1]).resolve()
    tools = sys.argv[2:] or TOOLS
    assert set(tools) <= set(TOOLS)
    if os.getenv('TEST_JPG_ZIP'):
        FILES['pdf-to-jpg'] = ['pages.pdf']
    with socket.socket() as sock:
        for candidate in (3002, 3001, 3006, 3000):
            try:
                sock.bind(('127.0.0.1', candidate))
                break
            except OSError:
                continue
        else:
            raise RuntimeError('All development ports busy')
        port = sock.getsockname()[1]
    url = f'http://localhost:{port}'
    failed = []
    Conversions.setUpClass()
    try:
        if 'ppt-to-pdf' in tools:
            slides(Conversions.d)
        server = subprocess.Popen(['node','node_modules/next/dist/bin/next','start','-H','127.0.0.1','-p',str(port)],
            cwd=root, creationflags=getattr(subprocess,'CREATE_NO_WINDOW',0))
        Conversions.addClassCleanup(server.wait, timeout=15)
        Conversions.addClassCleanup(server.terminate)
        with sync_playwright() as pw:
            for _ in range(90):
                if server.poll() is not None:
                    raise RuntimeError('Next server failed to start')
                try:
                    socket.create_connection(('127.0.0.1', port), 1).close()
                    break
                except OSError:
                    time.sleep(.5)
            else:
                raise RuntimeError('Next server did not become ready')
            chrome = Path(os.getenv('ProgramFiles', 'C:/Program Files')) / 'Google/Chrome/Application/chrome.exe'
            with pw.chromium.launch(channel='chrome' if chrome.is_file() else None,
                                    args=['--host-resolver-rules=MAP localhost 127.0.0.1']) as browser:
                for tool in tools:
                    print(tool, flush=True)
                    with closing(sqlite3.connect(Conversions.d / 'database.sqlite')) as db:
                        db.execute('DELETE FROM rate_limits')
                        db.commit()
                    with browser.new_context(accept_downloads=True, viewport={'width':1440,'height':960}) as ctx:
                        p = ctx.new_page()
                        install(p, url)
                        if tool == 'ocr-pdf' and os.getenv('TEST_OCR_PRO'):
                            token = Conversions.http.post(Conversions.base + '/api/auth/login',
                                json={'email':'batch@example.invalid','password': PASSWORD},timeout=20).json()['token']
                            p.add_init_script("if (location.origin === " + json.dumps(url) + ") localStorage.setItem('auth_token'," + json.dumps(token) + ")")
                        try:
                            journey(p, url, tool, verify)
                            print('PASS', tool, flush=True)
                        except Exception as e:
                            failed.append(tool)
                            print('FAIL', tool, p.url.split('?')[0], str(e)[:245],flush=True)
                            print([x.line for x in traceback.extract_tb(e.__traceback__) if x.filename.endswith(('download_features.py','browser.py'))][-2:],flush=True)
                            try:
                                print(p.locator('body').inner_text(timeout=2000)[:420],flush=True)
                            except Exception:
                                pass
        print(len(tools)-len(failed), 'passed. Failed:',failed)
        return int(bool(failed))
    finally:
        Conversions.doClassCleanups()


if __name__ == '__main__':
    sys.exit(main())
