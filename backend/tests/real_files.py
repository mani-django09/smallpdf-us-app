"""Real conversion and download checks against a disposable copy of the backend."""
import gzip
import io
import json
import mimetypes
import os
from pathlib import Path
import re
import secrets
import shutil
import socket
import sqlite3
import subprocess
import sys
import tempfile
import time
import unittest
from contextlib import closing
from xml.etree import ElementTree
from zipfile import ZipFile

import docx
import fitz
import openpyxl
import pillow_heif
import requests
from PIL import Image, ImageDraw
from reportlab.lib import colors
from reportlab.pdfgen import canvas
from reportlab.platypus import Table, TableStyle

ROOT = Path(__file__).resolve().parents[1]
PASSWORD = 'Fixture-927'
BOX = dict(page=1, canvasWidth=600, canvasHeight=800, x=42, y=45, width=280, height=55)
DOWNLOAD = {
    'compress-pdf-batch': 'compressed', 'compress-image': 'compressed',
    'pdf-to-word': 'word', 'pdf-to-ppt': 'ppt', 'pdf-to-excel': 'excel',
    'ppt-to-pdf': 'ppt-pdf', 'heic-to-jpg': 'heic-jpg', 'heic-to-png': 'heic-png',
    'png-to-webp': 'webp-converted', 'jpg-to-pdf': 'jpg-pdf', 'split-pdf': 'split',
    'webp-to-png': '', 'pdf-to-png': '',
}


def samples(d):
    for name, labels in [('one', ['ALPHA']), ('two', ['BETA']), ('pages', ['ALPHA', 'BETA'])]:
        c = canvas.Canvas(str(d / (name + '.pdf')), pagesize=(600, 800))
        for label in labels:
            c.setFont('Helvetica', 24)
            c.drawString(50, 720, label + ' 927')
            c.drawString(50, 580, 'PUBLIC DOCUMENT')
            c.showPage()
        c.save()
    with fitz.open(d / 'one.pdf') as pdf:
        pdf.save(d / 'locked.pdf', encryption=fitz.PDF_ENCRYPT_AES_256,
                 owner_pw=PASSWORD, user_pw=PASSWORD)
        pix = pdf[0].get_pixmap(matrix=fitz.Matrix(2, 2))
        pix.save(str(d / 'page.png'))
    c = canvas.Canvas(str(d / 'scan.pdf'), pagesize=(600, 800))
    c.drawImage(str(d / 'page.png'), 0, 0, 600, 800)
    c.save()
    c = canvas.Canvas(str(d / 'table.pdf'))
    table = Table([['Item', 'Qty'], ['Books', '7'], ['Pens', '3']], [130, 80], [25] * 3)
    table.setStyle(TableStyle([('GRID', (0, 0), (-1, -1), 1, colors.black)]))
    table.wrapOn(c, 450, 700)
    table.drawOn(c, 40, 620)
    c.save()

    image = Image.effect_noise((960, 640), 30).convert('RGB')
    draw = ImageDraw.Draw(image)
    draw.rectangle((100, 100, 350, 350), fill='red')
    image.save(d / 'photo.png')
    image.save(d / 'photo.jpg', quality=99)
    image.save(d / 'photo.webp')
    pillow_heif.from_pillow(image).save(str(d / 'photo.heic'))
    c = canvas.Canvas(str(d / 'large.pdf'), pagesize=(600, 800))
    c.drawImage(str(d / 'photo.png'), 0, 0, 600, 400)
    c.drawString(40, 600, 'ALPHA 927')
    c.save()
    word = docx.Document()
    word.add_paragraph('ALPHA 927')
    word.save(d / 'input.docx')
    book = openpyxl.Workbook()
    book.active.append(['ALPHA', 927])
    book.save(d / 'input.xlsx')
    book.close()


def slides(d):
    # Generate a standalone presentation without network access or extra packages.
    (d / 'slides.fodp').write_text('''<?xml version="1.0" encoding="UTF-8"?>
<office:document xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0"
 xmlns:draw="urn:oasis:names:tc:opendocument:xmlns:drawing:1.0"
 xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0"
 xmlns:svg="urn:oasis:names:tc:opendocument:xmlns:svg-compatible:1.0"
 office:version="1.2" office:mimetype="application/vnd.oasis.opendocument.presentation">
 <office:body><office:presentation><draw:page draw:name="Slide1">
 <draw:frame svg:x="2cm" svg:y="2cm" svg:width="18cm" svg:height="4cm">
 <draw:text-box><text:p>ALPHA 927</text:p></draw:text-box></draw:frame>
 </draw:page></office:presentation></office:body></office:document>''', encoding='utf8')
    subprocess.run([shutil.which('soffice') or 'soffice', '--headless',
                    '-env:UserInstallation=' + (d / 'fixture-profile').as_uri(),
                    '--convert-to', 'pptx', '--outdir', str(d), str(d / 'slides.fodp')],
                   timeout=60, check=True, capture_output=True)
    with ZipFile(d / 'slides.pptx') as z:
        if b'ALPHA' not in z.read('ppt/slides/slide1.xml'):
            raise ValueError('LibreOffice did not create the expected fixture slide')


class Conversions(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        # Resolve the project's node_modules first. An ancestor of the system
        # temp folder can otherwise shadow NODE_PATH with unrelated versions.
        (ROOT / 'temp').mkdir(exist_ok=True)
        tmp = tempfile.TemporaryDirectory(prefix='smallpdf-tools-', dir=ROOT / 'temp')
        cls.addClassCleanup(tmp.cleanup)
        d = cls.d = Path(tmp.name)
        for sub in ['.', 'middleware', 'routes', 'services', 'api', 'admin', 'auth', 'payments']:
            (d / sub).mkdir(exist_ok=True)
            for p in (ROOT / sub).iterdir():
                if p.suffix in ('.js', '.py') and p.is_file():
                    shutil.copyfile(p, d / sub / p.name)
        model = ROOT / 'node_modules/@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz'
        (d / 'eng.traineddata').write_bytes(gzip.decompress(model.read_bytes()))
        samples(d)
        cls.covered = set()
        with socket.socket() as sock:
            sock.bind(('127.0.0.1', 0))
            port = sock.getsockname()[1]
        cls.base = f'http://127.0.0.1:{port}'
        cls.http = requests.Session()
        cls.http.trust_env = False
        cls.addClassCleanup(cls.http.close)
        env = {k: os.environ[k] for k in ['PATH', 'SystemRoot', 'WINDIR', 'COMSPEC', 'PATHEXT',
                                           'USERPROFILE', 'APPDATA', 'LOCALAPPDATA'] if k in os.environ}
        env.update(PORT=str(port), BIND_HOST='127.0.0.1', ALLOW_LOCALHOST_ORIGINS='1', JWT_SECRET=secrets.token_hex(32),
                   NODE_PATH=str(ROOT / 'node_modules'), HOME=str(d), TEMP=str(d), TMP=str(d),
                   PYTHON_BIN=sys.executable, PYTHONUTF8='1')
        subprocess.run(['node', 'auth/addUsersTables.js'], cwd=d, env=env, check=True,
                       timeout=20, capture_output=True)
        password_hash = subprocess.check_output(
            ['node', '-p', "require('bcryptjs').hashSync('Fixture-927', 4)"],
            cwd=d, env=env, timeout=20, text=True).strip()
        with closing(sqlite3.connect(d / 'database.sqlite')) as db:
            db.execute("INSERT INTO users(name,email,password_hash,email_verified,plan) "
                       "VALUES('Test','batch@example.invalid',?,1,'pro')", (password_hash,))
            db.commit()
        cls.log = d / 'test.log'
        with cls.log.open('wb') as log:
            cls.server = subprocess.Popen(['node', 'server.js'], cwd=d, env=env,
                                          stdout=log, stderr=subprocess.STDOUT)
        cls.addClassCleanup(cls.stop_server)
        for _ in range(150):
            if cls.server.poll() is not None:
                break
            try:
                if cls.http.get(cls.base + '/api/health', timeout=2).json()['status'] == 'ok':
                    return
            except requests.ConnectionError:
                pass
            time.sleep(.2)
        raise RuntimeError(cls.tail())

    @classmethod
    def stop_server(cls):
        cls.server.terminate()
        cls.server.wait(timeout=10)

    @classmethod
    def tail(cls):
        return cls.log.read_text(encoding='utf8', errors='replace')[-1300:]

    @classmethod
    def tearDownClass(cls):
        logs = cls.log.read_text(encoding='utf8', errors='replace')
        warning = re.search(r'ERR_ERL_\w+|no such (?:table|column): [^\n]+|Skipping temp sweep', logs)
        if warning:
            raise AssertionError(warning.group())
        # A new conversion endpoint must get a successful end-to-end case.
        if len(sys.argv) == 1:
            routes = set()
            for path in (ROOT / 'routes').glob('*.js'):
                routes.update(re.findall(r"""conversionPost\(\s*["']/api/([\w-]+)""",
                                         path.read_text(encoding='utf8')))
            if not routes or routes != cls.covered:
                raise AssertionError(f'Route coverage mismatch: {routes ^ cls.covered}')
            print(f'Checked all {len(routes)} web conversion endpoints.')

    def convert(self, tool, names, expected_status=200, **fields):
        # Each case represents a fresh guest in this temporary test database.
        with closing(sqlite3.connect(self.d / 'database.sqlite')) as db:
            db.execute("DELETE FROM rate_limits WHERE bucket='conv-daily'")
            db.commit()
        if isinstance(names, str):
            names = [names]
        key = 'files' if tool in {
            'merge-pdf', 'jpg-to-pdf', 'png-to-pdf', 'png-to-webp', 'webp-to-png',
            'heic-to-jpg', 'heic-to-png', 'compress-image', 'compress-pdf-batch',
            'unlock-pdf', 'rotate-pdf-batch', 'protect-pdf-batch', 'pdf-to-text-batch', 'add-page-numbers-batch', 'organize-pdf-batch',
            'pdf-to-word', 'pdf-to-excel', 'pdf-to-ppt', 'ppt-to-pdf',
        } else ('pdf' if tool == 'pdf-to-png' else 'file')
        files = [(key, (n, (self.d / n).read_bytes(), mimetypes.guess_type(n)[0] or 'application/octet-stream')) for n in names]
        batch = tool in ('organize-pdf-batch', 'rotate-pdf-batch', 'protect-pdf-batch', 'pdf-to-text-batch', 'add-page-numbers-batch')
        endpoint = self.base + '/api/' + tool
        headers = {}
        if batch:
            guest = self.http.post(endpoint, files=files, data=fields, timeout=30)
            self.assertEqual(guest.status_code, 429)
            self.assertEqual(guest.json()['error'], 'BATCH_LIMIT_EXCEEDED')
            headers = self.pro_headers
        response = self.http.post(endpoint, files=files, data=fields, headers=headers, timeout=240)
        if expected_status != 200:
            self.assertEqual(response.status_code, expected_status, response.text[:120])
            self.assertNotIn('guestDeleteToken', response.json())
            return response.json()
        if response.status_code != 200:
            self.fail(f'{tool} {response.status_code} {response.text[:240]}\n{self.tail()}')
        data = response.json()
        if batch:
            self.assertNotIn('guestDeleteToken', data)
            self.assertEqual(data['fileCount'], 2)
        else:
            self.assertIn('guestDeleteToken', data, tool)
        self.covered.add(tool)
        if tool == 'analyze-pdf':
            return data
        if tool in DOWNLOAD:
            suffix = DOWNLOAD[tool]
            url = '/api/download' + ('-' + suffix if suffix else '') + '/' + data['jobId']
        else:
            url = data.get('downloadUrl') or data['pdfUrl']
        self.assertTrue(url.startswith(('/api/', '/uploads/')))
        download = self.http.get(self.base + url, timeout=60)
        self.assertEqual(download.status_code, 200, self.tail())
        self.assertTrue(download.content)
        if batch:
            account = self.base + '/api/my-files'
            saved = self.http.get(account, headers=headers, timeout=15).json()['files']
            entry, = [f for f in saved if f['downloadUrl'] == url]
            removed = self.http.delete(account + '/' + str(entry['id']), headers=headers, timeout=30)
        else:
            removed = self.http.delete(self.base + '/api/guest-file',
                                       json={'token': data['guestDeleteToken']}, timeout=30)
        self.assertEqual(removed.status_code, 200, self.tail())
        self.assertEqual(self.http.get(self.base + url, timeout=30).status_code, 404, tool)
        return download.content

    def pdf(self, data, pages=1, text=None):
        pdf = fitz.open(stream=data, filetype='pdf')
        self.addCleanup(pdf.close)
        self.assertEqual(len(pdf), pages)
        if text:
            self.assertIn(text, pdf[0].get_text())
        return pdf

    def test_organize_pdf(self):
        for plans in ['null', '[[]]', '[[[2,0]]]', '[[[0,45]]]', '[[[-1,0]]]']:
            self.convert('organize-pdf', 'pages.pdf', expected_status=422, plans=plans)
        data = self.convert('organize-pdf', 'pages.pdf', plans='[[[1,90],[1,0]]]')
        result = self.pdf(data, 2, 'BETA')
        self.assertEqual([p.rotation for p in result], [90, 0])
        self.assertIn('BETA', result[1].get_text())
        self.assertTrue(result[0].get_pixmap().width)
        self.login_for_batch()
        batch = self.convert('organize-pdf-batch', ['pages.pdf', 'one.pdf'],
                             plans='[[[1,0]],[[0,180]]]')
        with ZipFile(io.BytesIO(batch)) as archive:
            first, second = sorted(archive.namelist())
            self.pdf(archive.read(first), 1, 'BETA')
            self.assertEqual(self.pdf(archive.read(second), 1, 'ALPHA')[0].rotation, 180)

    def test_pdf_utilities(self):
        txt = self.convert('pdf-to-text', 'pages.pdf', labels='true').decode('utf8')
        self.assertRegex(txt, r'(?s)--- Page 1 ---.*ALPHA.*--- Page 2 ---.*BETA')
        for name, code in [('scan.pdf', 'NO_TEXT'), ('locked.pdf', 'PASSWORD_PROTECTED')]:
            self.assertEqual(self.convert('pdf-to-text', name, expected_status=422)['error'], code)
        self.convert('add-page-numbers', 'one.pdf', expected_status=422, skip='true')
        self.convert('add-page-numbers', 'one.pdf', expected_status=422, start='0')
        with fitz.open() as doc:
            for angle in [0, 0, 90, 180, 270]:
                page = doc.new_page(width=600, height=800)
                page.set_cropbox(fitz.Rect(20, 20, 580, 780))
                page.set_rotation(angle)
            doc.save(self.d / 'angles.pdf')
        output = self.convert('add-page-numbers', 'angles.pdf', skip='true', start='7',
                              position='top-right', format='total')
        pdf = self.pdf(output, 5)
        self.assertFalse(pdf[0].get_text().strip())
        for i in range(1, 5):
            page = pdf[i]
            label = f'Page {6+i} of 10'
            rect, = page.search_for(label)
            visible = rect * page.rotation_matrix
            self.assertAlmostEqual(page.rect.width - visible.x1, 24, delta=1)
            self.assertAlmostEqual(visible.y0, 24, delta=2)

    def test_invalid_inputs(self):
        self.convert('merge-pdf', 'one.pdf', expected_status=400)
        self.convert('unlock-pdf', 'locked.pdf', expected_status=422)
        bad_angle = self.convert('rotate-pdf', 'one.pdf', angle='45', expected_status=400)
        self.assertEqual(bad_angle['error'], 'INVALID_ANGLE')
        bad_size = self.convert('compress-pdf-batch', 'one.pdf', targetSizeKB='1', expected_status=400)
        self.assertEqual(bad_size['error'], 'INVALID_TARGET_SIZE')

    def test_multi_page_exports(self):
        for tool, fmt in [('pdf-to-png', 'PNG'), ('pdf-to-jpg', 'JPEG')]:
            with self.subTest(tool=tool):
                data = self.convert(tool, 'pages.pdf')
                with ZipFile(io.BytesIO(data)) as archive:
                    self.assertEqual(len(archive.namelist()), 2)
                    for name in archive.namelist():
                        with Image.open(io.BytesIO(archive.read(name))) as image:
                            image.load()
                            self.assertEqual(image.format, fmt)

    def test_merge(self):
        pdf = self.pdf(self.convert('merge-pdf', ['one.pdf', 'two.pdf']), 2, 'ALPHA')
        self.assertIn('BETA', pdf[1].get_text())

    def test_split(self):
        meta = self.convert('analyze-pdf', 'pages.pdf')
        self.assertEqual(meta['pageCount'], 2)
        self.assertEqual(len(meta['thumbnails']), 2)
        thumb = meta['thumbnails'][0]['url']
        Image.open(io.BytesIO(self.http.get(self.base + thumb, timeout=10).content)).load()
        data = self.convert('split-pdf', 'pages.pdf', pages='[2]', thumbnailToken=meta['guestDeleteToken'])
        self.pdf(data, text='BETA')
        self.assertEqual(self.http.get(self.base + thumb, timeout=10).status_code, 404)

    def test_rotate(self):
        pdf = self.pdf(self.convert('rotate-pdf', 'pages.pdf', pages='[2]', angle='90'), 2)
        self.assertEqual([p.rotation for p in pdf], [0, 90])

    def test_edit(self):
        edit = dict(BOX, text='ADDED', fontSize=22, baselineY=77)
        self.pdf(self.convert('edit-pdf', 'one.pdf', edits=json.dumps([edit])), text='ADDED')

    def test_redact(self):
        pdf = self.pdf(self.convert('redact-pdf', 'pages.pdf', boxes=json.dumps([BOX])), 2)
        self.assertNotIn('ALPHA', pdf[0].get_text())
        self.assertLess(max(pdf[0].get_pixmap().pixel(75, 70)), 30)
        self.assertIn('BETA', pdf[1].get_text())

    def check_password(self, data):
        pdf = self.pdf(data)
        self.assertTrue(pdf.needs_pass)
        self.assertFalse(pdf.authenticate('incorrect'))
        self.assertTrue(pdf.authenticate(PASSWORD))

    def test_protect(self):
        self.check_password(self.convert('protect-pdf', 'one.pdf', password=PASSWORD))

    def test_unlock(self):
        data = self.convert('unlock-pdf', 'locked.pdf', passwords=json.dumps({'locked.pdf': PASSWORD}))
        self.assertFalse(self.pdf(data, text='ALPHA').needs_pass)

    def login_for_batch(self):
        login = self.http.post(self.base + '/api/auth/login', timeout=15,
                               json={'email': 'batch@example.invalid', 'password': PASSWORD})
        self.assertEqual(login.status_code, 200, login.text[:80] if not login.ok else '')
        self.pro_headers = {'Authorization': 'Bearer ' + login.json()['token']}

    def test_batches(self):
        self.login_for_batch()
        for tool in ('rotate-pdf-batch', 'protect-pdf-batch', 'pdf-to-text-batch', 'add-page-numbers-batch'):
            with self.subTest(tool=tool):
                data = self.convert(tool, ['one.pdf', 'two.pdf'], angle='90', password=PASSWORD)
                with ZipFile(io.BytesIO(data)) as z:
                    self.assertEqual(len(z.namelist()), 2)
                    for name in z.namelist():
                        if tool.startswith('pdf-to-text'):
                            self.assertIn('927', z.read(name).decode('utf8'))
                        elif tool.startswith('add-page'):
                            self.assertIn('1', self.pdf(z.read(name))[0].get_text().splitlines())
                        elif tool.startswith('rotate'):
                            self.assertEqual(self.pdf(z.read(name))[0].rotation, 90)
                        else:
                            self.check_password(z.read(name))

    def test_compress_page_selection(self):
        for pages, code in [('1,2', 'KEEP_ONE_PAGE'), ('3', 'INVALID_PAGE_SELECTION'), ('1x', 'INVALID_PAGE_SELECTION')]:
            result = self.convert('compress-pdf-batch', 'pages.pdf', removePages=pages, expected_status=400)
            self.assertEqual(result['error'], code)
        data = self.convert('compress-pdf-batch', 'pages.pdf', removePages='1')
        self.pdf(data, 1, text='BETA')

    def test_compress_pdf(self):
        data = self.convert('compress-pdf-batch', 'large.pdf', level='medium')
        self.assertLess(len(data), (self.d / 'large.pdf').stat().st_size)
        self.pdf(data, text='ALPHA')

    def test_workflow_integrations(self):
        auth = self.http.post(self.base + '/api/auth/login', timeout=20,
                              json={'email': 'batch@example.invalid', 'password': 'Fixture-927'})
        headers = {'Authorization': 'Bearer ' + auth.json()['token']}
        credential = self.http.post(self.base + '/api/keys', headers=headers, json={'name': 'Workflows'}, timeout=10).json()
        key = credential['key']
        design = self.http.post(self.base + '/api/keys/templates', headers=headers, timeout=10,
                                json={'title':'Billing proof', 'body':'Order {{number}} for {{customer}}\nTotal {{amount}}'})
        self.assertEqual(design.status_code, 201)
        rendered = self.http.post(self.base + f'/api/keys/playground/{credential["id"]}/templates/render?expected_cost=0',
                                  headers=headers, timeout=15, json={'template_id':design.json()['id'],
                                  'data':{'customer':'Acme {{amount}}','number':1024,'amount':'USD 425'}})
        self.assertEqual(rendered.status_code, 200, rendered.content[:120])
        with fitz.open(stream=rendered.content, filetype='pdf') as document:
            text = document[0].get_text()
            self.assertIn('Billing proof', text)
            self.assertIn('Order 1024 for Acme {{amount}}', text)
            self.assertIn('Total USD 425', text)
        assets = ROOT.parent / 'frontend/public/integrations'
        with ZipFile(assets / 'smallpdf-us.zip') as package:
            self.assertIsNone(package.testzip())
            for name in ['smallpdf-us.php', 'readme.txt']:
                self.assertEqual(package.read('smallpdf-us/' + name),
                                 (ROOT.parent / 'integrations/smallpdf-us' / name).read_bytes())
        template = json.loads((assets / 'smallpdf-n8n.json').read_text(encoding='utf8'))
        self.assertFalse(template['active'])
        inbound, outbound = template['nodes'][:2]
        self.assertEqual(inbound['parameters']['authentication'], 'headerAuth')
        node = outbound['parameters']
        self.assertEqual(node['genericAuthType'], 'httpHeaderAuth')
        self.assertEqual(node['options']['response']['response']['responseFormat'], 'file')
        part, *fields = node['bodyParameters']['parameters']
        self.assertEqual(part['inputDataFieldName'], 'file')
        self.assertEqual(part['name'], 'file')
        endpoint = node['url'].removeprefix('https://smallpdf.us/api/v1/workflows?steps=')
        self.assertEqual(endpoint, 'watermark-pdf,compress')

        def workflow(steps, source, params):
            with (self.d / source).open('rb') as f:
                response = self.http.post(self.base + '/api/v1/workflows', params={'steps': steps},
                    headers={'X-API-Key':key}, data=params, files={'file':f}, timeout=120)
            self.assertEqual(response.status_code, 200, (response.content[:150], self.tail()))
            self.assertEqual(response.headers['X-Workflow-Steps'], steps)
            return response.content

        result = workflow(endpoint, 'one.pdf', {x['name']: x['value'] for x in fields})
        with fitz.open(stream=result, filetype='pdf') as doc:
            self.assertIn('CONFIDENTIAL', doc[0].get_text())
        result = workflow('word-to-pdf,compress,watermark-pdf,protect', 'input.docx',
                          {'text':'DRAFT','password':'test-only-password'})
        with fitz.open(stream=result, filetype='pdf') as doc:
            self.assertTrue(doc.needs_pass and doc.authenticate('test-only-password'))
            self.assertIn('DRAFT', doc[0].get_text())
        result = workflow('resize-image,compress-image', 'photo.jpg', {'width':'240','quality':'70'})
        with Image.open(io.BytesIO(result)) as image:
            self.assertEqual(image.width, 240)

    def test_api_page_image_office_operations(self):
        login = self.http.post(self.base + '/api/auth/login', timeout=20,
                               json={'email': 'batch@example.invalid', 'password': 'Fixture-927'})
        headers = {'Authorization': 'Bearer ' + login.json()['token']}
        keys = self.base + '/api/keys'
        key = self.http.post(keys, headers=headers, json={'name': 'Document operations'}, timeout=10).json()['key']

        def run(op, name='pages.pdf', expected=200, **options):
            with (self.d / name).open('rb') as source:
                response = self.http.post(self.base + '/api/v1/' + op, files={'file': source}, data=options,
                                          headers={'X-API-Key': key}, timeout=200)
            self.assertEqual(response.status_code, expected, (op, response.content[:180], self.tail()))
            return response

        info = run('pdf-info').json()
        self.assertEqual(info['page_count'], 2)
        self.assertEqual(info['size_bytes'], (self.d / 'pages.pdf').stat().st_size)
        with Image.open(io.BytesIO(run('thumbnail', page=2, size=240).content)) as thumb:
            self.assertEqual(thumb.format, 'PNG')
            self.assertEqual(max(thumb.size), 240)
            self.assertLess(min(thumb.convert('L').getextrema()), 230)
        self.pdf(run('extract-pages', pages='2').content, text='BETA')
        self.pdf(run('delete-pages', pages='2').content, text='ALPHA')
        with fitz.open(stream=run('reorder-pages', pages='2,1').content, filetype='pdf') as doc:
            self.assertIn('BETA', doc[0].get_text())
            self.assertIn('ALPHA', doc[1].get_text())
        with fitz.open(stream=run('page-numbers', start=42, position='top-right').content, filetype='pdf') as doc:
            self.assertIn('42', doc[0].get_text())
            self.assertIn('43', doc[1].get_text())
        for op, pages in [('extract-pages', '3'), ('delete-pages', '1-2'), ('reorder-pages', '1,1'), ('reorder-pages', '2')]:
            self.assertEqual(run(op, pages=pages, expected=400).json()['code'], 'BAD_INPUT')
        for fmt in ['jpg', 'png', 'webp']:
            with Image.open(io.BytesIO(run('convert-image', 'photo.png', output_format=fmt).content)) as image:
                self.assertEqual(image.format, 'JPEG' if fmt == 'jpg' else fmt.upper())
        slides(self.d)
        for op, name in [('excel-to-pdf', 'input.xlsx'), ('ppt-to-pdf', 'slides.pptx')]:
            self.pdf(run(op, name).content, text='ALPHA')
        run('compress-image', 'photo.png', target_mode='strict', expected=400)
        result = run('compress', target_mode='strict', target_kb=500)
        self.assertEqual(result.headers['X-Target-Reached'], 'true')
        self.assertLessEqual(len(result.content), 500 * 1024)
        with fitz.open() as form:
            page = form.new_page()
            widget = fitz.Widget()
            widget.field_name = 'example'
            widget.field_type = fitz.PDF_WIDGET_TYPE_TEXT
            widget.rect = fitz.Rect(20, 20, 150, 45)
            page.add_widget(widget)
            form.embfile_add('payload.bin', os.urandom(12000))
            form.save(self.d / 'oversize.pdf')
        original = run('compress', 'oversize.pdf', target_kb=5)
        self.assertEqual(original.headers['X-Target-Reached'], 'false')
        rejected = run('compress', 'oversize.pdf', expected=422, target_kb=5, target_mode='strict')
        self.assertEqual(rejected.json()['code'], 'TARGET_UNREACHABLE')

    def test_document_api_sandbox(self):
        auth = self.http.post(self.base + '/api/auth/login', timeout=20,
                              json={'email': 'batch@example.invalid', 'password': 'Fixture-927'})
        headers = {'Authorization': 'Bearer ' + auth.json()['token']}
        keys = self.base + '/api/keys'
        key = self.http.post(keys, headers=headers, json={'environment': 'sandbox'}, timeout=10).json()['key']

        def usage():
            return self.http.get(keys + '/analytics', headers=headers, timeout=10).json()['usage']['used']

        def run(op, name, expected=200, **options):
            with (self.d / name).open('rb') as source:
                response = self.http.post(self.base + '/api/v1/' + op, files={'file': source}, data=options,
                                          headers={'X-API-Key': key}, timeout=120)
            self.assertEqual(response.status_code, expected, (op, response.content[:180], self.tail()))
            self.assertEqual(response.headers['X-API-Billing'], 'sandbox')
            self.assertEqual(response.headers['X-Credit-Cost'], '0')
            return response.content

        before = usage()
        (self.d / 'api.html').write_text('<h1>REPORT</h1><table><tr><td>Books</td></tr></table>')
        with fitz.open(stream=run('html-to-pdf', 'api.html'), filetype='pdf') as doc:
            self.assertIn('Books', doc[0].get_text())
        with fitz.open(stream=run('watermark-pdf', 'pages.pdf', text='DRAFT'), filetype='pdf') as doc:
            self.assertTrue(all('DRAFT' in page.get_text() for page in doc))
        with fitz.open(stream=run('ocr-pdf', 'scan.pdf', language='eng+hin'), filetype='pdf') as doc:
            self.assertIn('ALPHA', doc[0].get_text().upper())
        self.assertIn(b'ALPHA', run('pdf-to-text', 'one.pdf'))
        with ZipFile(io.BytesIO(run('pdf-to-excel', 'table.pdf'))) as book:
            self.assertIn('xl/workbook.xml', book.namelist())
        with Image.open(io.BytesIO(run('resize-image', 'photo.jpg', width=200, height=100))) as image:
            self.assertLessEqual(image.width, 200)
            self.assertLessEqual(image.height, 100)
        run('resize-image', 'photo.jpg', expected=400, width=0)
        run('pdf-to-text', 'scan.pdf', expected=400)
        run('ocr-pdf', 'scan.pdf', expected=400, language='unsupported')
        run('watermark-pdf', 'one.pdf', expected=400, opacity=150)
        self.assertEqual(usage(), before)

    def test_ocr(self):
        self.pdf(self.convert('ocr-pdf', 'scan.pdf', language='eng'), text='ALPHA')

    def test_image_presets(self):
        for kb in (20, 50, 100):
            with self.subTest(kb=kb):
                data = self.convert('compress-image', 'photo.jpg', targetSizeKB=str(kb))
                self.assertLessEqual(len(data), kb * 1024)
                with Image.open(io.BytesIO(data)) as image:
                    image.load()
                    self.assertEqual(image.format, 'JPEG')
                    self.assertAlmostEqual(image.width / image.height, 1.5, delta=.02)

    def test_pdf_target(self):
        data = self.convert('compress-pdf-batch', 'large.pdf', targetSizeKB='200')
        self.assertLessEqual(len(data), 200 * 1024)
        self.pdf(data, text='ALPHA')

    def test_images(self):
        for tool, source, fmt in [('png-to-webp', 'png', 'WEBP'), ('webp-to-png', 'webp', 'PNG'),
                                  ('heic-to-jpg', 'heic', 'JPEG'), ('heic-to-png', 'heic', 'PNG'),
                                  ('compress-image', 'jpg', 'JPEG')]:
            with self.subTest(tool=tool):
                data = self.convert(tool, 'photo.' + source, quality='70')
                with Image.open(io.BytesIO(data)) as image:
                    image.load()
                    self.assertEqual(image.format, fmt)
                    self.assertEqual(image.size, (960, 640))
                    self.assertGreater(image.convert('RGB').getpixel((150, 150))[0], 200)
                if tool == 'compress-image':
                    self.assertLess(len(data), (self.d / 'photo.jpg').stat().st_size)

    def test_image_to_pdf(self):
        for ext in ['jpg', 'png']:
            with self.subTest(ext=ext):
                pdf = self.pdf(self.convert(ext + '-to-pdf', 'photo.' + ext))
                self.assertTrue(pdf[0].get_images())

    def test_pdf_to_image(self):
        for ext, fmt in [('jpg', 'JPEG'), ('png', 'PNG')]:
            with self.subTest(ext=ext):
                with Image.open(io.BytesIO(self.convert('pdf-to-' + ext, 'one.pdf'))) as image:
                    image.load()
                    self.assertEqual(image.format, fmt)
                    self.assertAlmostEqual(image.width / image.height, .75, places=2)
                    self.assertLess(image.convert('L').getextrema()[0], 100)

    def test_word_to_pdf(self):
        self.pdf(self.convert('word-to-pdf', 'input.docx'), text='ALPHA')

    def test_excel_to_pdf(self):
        self.pdf(self.convert('excel-to-pdf', 'input.xlsx'), text='ALPHA')

    def test_ppt_to_pdf(self):
        slides(self.d)
        self.pdf(self.convert('ppt-to-pdf', 'slides.pptx'), text='ALPHA')

    def test_pdf_to_word(self):
        document = docx.Document(io.BytesIO(self.convert('pdf-to-word', 'one.pdf')))
        self.assertIn('ALPHA', ' '.join(p.text for p in document.paragraphs))

    def test_pdf_to_excel(self):
        book = openpyxl.load_workbook(io.BytesIO(self.convert('pdf-to-excel', 'table.pdf')))
        self.addCleanup(book.close)
        self.assertEqual(list(book.active.values), [('Item', 'Qty'), ('Books', 7), ('Pens', 3)])

    def test_pdf_to_ppt(self):
        with ZipFile(io.BytesIO(self.convert('pdf-to-ppt', 'pages.pdf'))) as z:
            self.assertIsNone(z.testzip())
            files = sorted(n for n in z.namelist() if re.fullmatch(r'ppt/slides/slide\d+\.xml', n))
            self.assertEqual(len(files), 2)
            for name, label in zip(files, ('ALPHA', 'BETA')):
                self.assertIn(label, ''.join(ElementTree.fromstring(z.read(name)).itertext()))


if __name__ == '__main__':
    unittest.main(verbosity=2)
