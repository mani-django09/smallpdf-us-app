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
    'organize-pdf': ['pages.pdf'],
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
    'organize-pdf': '^Save PDF',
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


ZH_LOCALE = os.getenv('BROWSER_LOCALE')
SIMPLIFIED = ZH_LOCALE == 'zh-cn'
ZH_TEXT = '简体中文' if SIMPLIFIED else '繁體中文'
ZH_TAG = 'zh-CN' if SIMPLIFIED else 'zh-TW'


def check_download(path, tool, chinese=False):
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
            if tool == 'organize-pdf':
                assert len(pdf) == 3 and [p.rotation for p in pdf] == [90, 0, 0]
                assert [p.get_text().split()[0] for p in pdf] == ['BETA', 'BETA', 'ALPHA']
            if tool == 'add-page-numbers':
                assert 'Page 7' in pdf[0].get_text() and 'ALPHA' in pdf[0].get_text()
            if tool == 'rotate-pdf':
                assert pdf[0].rotation == 90
            if tool == 'edit-pdf':
                assert (ZH_TEXT if chinese else 'EDITED') in pdf[0].get_text()
            if chinese and tool == 'ocr-pdf':
                text = re.sub(r'\s+', '', pdf[0].get_text())
                assert ZH_TEXT in text and '12345' in text, text
            if tool == 'redact-pdf':
                assert 'ALPHA' not in pdf[0].get_text()


TC_ACTION = {
    'organize-pdf': '^儲存 PDF',
    'add-page-numbers': '^新增頁碼', 'add-watermark-pdf': '^套用浮水印',
    'merge-pdf': '^合併 2 份 PDF', 'split-pdf': '^分割 PDF 並擷取',
    'pdf-to-text': '^擷取文字', 'rotate-pdf': '^向右旋轉 PDF|^旋轉 PDF',
    'protect-pdf': '^為 PDF 加密', 'unlock-pdf': '^解除 1 份 PDF',
    'ocr-pdf': '^執行 OCR', 'redact-pdf': '^遮蔽並下載', 'edit-pdf': '^儲存並下載',
    'sign-pdf': '^套用簽名', 'png-to-pdf': '^建立 PDF', 'pdf-to-png': '^下載選取',
    'pdf-to-jpg': '^擷取 JPG',
}


SC_ACTION = {
    'organize-pdf': '^保存 PDF',
    'add-page-numbers': '^添加页码', 'add-watermark-pdf': '^应用水印',
    'merge-pdf': '^合并 2 份 PDF', 'split-pdf': '^拆分 PDF 并提取',
    'pdf-to-text': '^提取文本', 'rotate-pdf': '^向右旋转 PDF|^旋转 PDF',
    'protect-pdf': '^为 PDF 加密', 'unlock-pdf': '^解锁 1 份 PDF',
    'ocr-pdf': '^运行 OCR', 'redact-pdf': '^屏蔽并下载', 'edit-pdf': '^保存并下载',
    'sign-pdf': '^应用签名', 'png-to-pdf': '^创建 PDF', 'pdf-to-png': '^下载选中',
    'pdf-to-jpg': '^提取 JPG',
}


def journey(page, url, tool, verify=None, chinese=False):
    if chinese:
        url += '/' + ZH_LOCALE
    def label(en, zh, cn=None):
        if chinese and SIMPLIFIED:
            return cn or zh
        return zh if chinese else en
    with closing(sqlite3.connect(Conversions.d / 'database.sqlite')) as db:
        db.execute("DELETE FROM rate_limits WHERE bucket IN ('conv-daily','ocr-daily')")
        db.commit()
    rewarded = os.getenv('REWARDED_TEST') == '1'
    if rewarded:
        from rewarded_flow import prepare, resume_conversion, finish
        events = prepare(page, url, Conversions.base, Conversions.d / 'database.sqlite')
        pending = []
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
        if chinese:
            assert f'/{ZH_LOCALE}/' in page.url, page.url
            expect(page.locator('html')).to_have_attribute('lang', re.compile(ZH_TAG, re.I))
            page.evaluate('document.fonts.ready.then(() => true)')
        width = page.evaluate('document.documentElement.scrollWidth')
        if width > page.viewport_size['width'] + 1:
            print('OVERFLOW', tool, stage, width, page.evaluate('''() =>
                [...document.querySelectorAll('main *')].filter(e => e.getBoundingClientRect().right > innerWidth + 1)
                .slice(0,3).map(e => e.outerHTML.slice(0,90))'''), flush=True)
            if chinese:
                raise AssertionError('horizontal overflow ' + stage)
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
    if chinese:
        expect(page.locator('html')).to_have_attribute('lang', re.compile(ZH_TAG, re.I))
        expect(page.locator('link[rel=canonical]')).to_have_attribute('href', re.compile(f'/{ZH_LOCALE}/' + tool + '/$'))
        expect(page.locator(f'link[hreflang="{ZH_TAG}"]')).to_have_attribute('href', re.compile(f'/{ZH_LOCALE}/' + tool + '/$'))
        expect(page.locator('h1').first).to_contain_text(re.compile('[一-龥]'))
        # Header links with locale={false} and plain related-tool anchors
        # must keep the selected Chinese variant after navigation.
        links = page.locator('a[href^="/"]').evaluate_all(
            'els => els.map(el => el.getAttribute("href").split(/[?#]/)[0])')
        wrong = [link for link in links if link.strip('/') in {*TOOLS, 'pricing'}]
        assert not wrong, (tool, 'unlocalized links', wrong)
    check_width('upload')
    expect(page.get_by_test_id('plan-limits-note')).to_have_count(0)
    page.locator('input[type=file]').first.set_input_files([Conversions.d / n for n in names])
    if rewarded and tool == 'pdf-to-png':
        resume_conversion(page, pending)
    page.wait_for_url('**/preview/**', wait_until='commit', timeout=180000)
    action = '^Compress 1' if tool.startswith('compress-') else ACTION.get(tool, r'^Convert (?:1|to)\b')
    if chinese:
        action = '^壓縮 1' if tool.startswith('compress-') else TC_ACTION.get(tool, '^轉[換檔]')
        if SIMPLIFIED:
            action = '^压缩 1' if tool.startswith('compress-') else SC_ACTION.get(tool, '^转换')
    for reload in ((False,) if rewarded else (False, True)):
        if reload:
            page.reload(wait_until='domcontentloaded')
        expect(button(action)).to_be_visible(timeout=60000)
        expect(page).to_have_url(re.compile('/preview/'))
        if tool == 'pdf-to-word':
            expect(page.locator('#main-content').get_by_text(names[0], exact=True)).to_be_visible()
        print('  preview restored' if reload else '  first selection OK', flush=True)
    if chinese and tool == 'ocr-pdf':
        expect(page.locator('main select').first).to_have_value('chi_sim' if SIMPLIFIED else 'chi_tra')
    if tool == 'split-pdf':
        button('^1$').click()
        expect(button('^1$')).to_have_attribute('aria-pressed', 'false')
        button('^1$').click()
    if tool in ('protect-pdf', 'unlock-pdf'):
        page.locator('input[type=password]').first.fill(PASSWORD)
        if tool == 'protect-pdf':
            page.locator('input[type=password]').nth(1).fill(PASSWORD)
    if tool == 'organize-pdf':
        cards = page.locator('main ol li[draggable=true]')
        expect(cards).to_have_count(2)
        if page.viewport_size['width'] >= 900:
            cards.nth(1).drag_to(cards.first)
        else:
            page.locator('main button[data-operation="earlier"]').nth(1).click()
        for key in ('duplicate', 'rotate', 'remove'):
            page.locator(f'main button[data-operation="{key}"]').first.click()
        expect(cards).to_have_count(2)
        page.locator('main button[data-operation="undo"]').click()
    if tool == 'add-page-numbers':
        page.get_by_label(label('Starting number', '起始頁碼', '起始页码')).fill('7')
        page.get_by_role('combobox', name=label('Format', '格式')).select_option('page')
    if tool == 'rotate-pdf':
        button(label('^Right$', '^向右$')).click()
    if tool == 'edit-pdf':
        page.locator('[title^="ALPHA"]').first.click(timeout=90000)
        page.keyboard.press('Control+a')
        page.keyboard.type(label('EDITED', '繁體中文', '简体中文'))
        page.keyboard.press('Enter')
    if tool == 'redact-pdf':
        search = page.locator('input[type=search]')
        search.fill('ALPHA', timeout=90000)
        search.press('Enter')
    if tool == 'sign-pdf':
        button(label('^Type$', '^輸入$', '^输入$')).click()
        page.get_by_placeholder(label('Your name', '您的姓名')).fill('Demo Tester')
        button(label('^Place signature$', '^放置簽名$', '^放置签名$')).click()
    check_width('preview')
    print('  converting', flush=True)
    button(action).click()
    if rewarded and tool != 'pdf-to-png':
        resume_conversion(page, pending)
    if rewarded and tool in ('sign-pdf', 'add-watermark-pdf'):
        expect(page.locator('#main-content a[download]').first).to_be_visible(timeout=30000)
    else:
        page.wait_for_url('**/download/**', wait_until='domcontentloaded', timeout=45000 if verify else 180000)
    if tool == 'merge-pdf':
        expect(page.get_by_text(label('2 files combined into one document', '已將 2 個檔案合併成一份文件', '已将 2 个文件合并成一份文档'), exact=True)).to_be_visible()
        expect(page.get_by_text(label('Pages', '頁數', '页数'), exact=True).first).to_be_visible()
        expect(page.get_by_text('<3s', exact=True)).to_have_count(0)
    if verify:
        return verify(page, tool)
    check_width('download')
    print('  downloading', flush=True)
    with page.expect_download(timeout=20000) as event:
        if tool in ('sign-pdf', 'add-watermark-pdf'):
            page.locator('#main-content a[download]').first.click()
        else:
            button(label('^Download', '^下載', '^下载')).click()
    check_width('result')
    expect(button('^Delete now$')).to_have_count(0)
    expect(page.locator('main a[href$="#retention"]')).to_have_count(0)
    path = event.value.path()
    print('  checking', event.value.suggested_filename, flush=True)
    check_download(path, tool, chinese)
    if rewarded:
        finish(events, pending)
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
    chinese = ZH_LOCALE in ('zh-tw', 'zh-cn')
    mobile = os.getenv('MOBILE_TEST') == '1'
    screens = [False, True] if os.getenv('BOTH_SCREENS') == '1' else [mobile]
    try:
        Conversions.setUpClass()
        if chinese:
            from PIL import ImageDraw, ImageFont
            font = ROOT / 'fonts' / ('NotoSansSC-Regular.ttf' if SIMPLIFIED else 'NotoSansTC-Regular.ttf')
            (Conversions.d / 'fonts').mkdir(exist_ok=True)
            (Conversions.d / 'fonts' / font.name).write_bytes(font.read_bytes())
            scan = Image.new('RGB', (1750, 900), 'white')
            draw = ImageDraw.Draw(scan)
            face = ImageFont.truetype(str(font), 88)
            for i in range(3):
                draw.text((90, 80 + i * 200), ('简体中文文件测试 ABC 12345' if SIMPLIFIED else '繁體中文文件測試 ABC 12345'), font=face, fill='black')
            scan.save(Conversions.d / 'scan.pdf', resolution=300)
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
                    for mobile in screens:
                        viewport = {'width': 360, 'height': 800} if mobile else {'width': 1440, 'height': 960}
                        print(tool, viewport, flush=True)
                        with browser.new_context(accept_downloads=True, viewport=viewport, is_mobile=mobile, has_touch=mobile) as context:
                            page = context.new_page()
                            page.on('requestfailed', lambda r: print(r.url[:90], r.failure, flush=True)
                                    if 'cdnjs.' in r.url or (r.url.startswith(Conversions.base)
                                    and '/api/tool-progress/' not in r.url) else None)
                            page.on('pageerror', lambda e: print('Page error', str(e)[:120]))
                            try:
                                journey(page, url, tool, chinese=chinese)
                                print('PASS', tool, flush=True)
                            except Exception as e:
                                failed.append((tool, viewport['width']))
                                print('FAIL', tool, page.url.split('?')[0], str(e)[:300], flush=True)
                                try:
                                    print(page.locator('body').inner_text(timeout=2000)[:540], flush=True)
                                except Exception:
                                    pass
        print(len(tools) * len(screens) - len(failed), 'passed. Failed:', failed)
        return int(bool(failed))
    finally:
        Conversions.doClassCleanups()


if __name__ == '__main__':
    sys.exit(main())
