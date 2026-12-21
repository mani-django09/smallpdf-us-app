"""Install both published-format archives offline, then exercise a disposable API."""
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import time
from zipfile import ZipFile

import fitz
from PIL import Image
from real_files import Conversions, ROOT, slides

archives = ROOT.parent / 'frontend/public/sdks'
cases = [
    ('pdf_info', 'pages.pdf', {}, 'json'),
    ('thumbnail', 'pages.pdf', {'page': 2, 'size': 160}, 'png'),
    ('extract_pages', 'pages.pdf', {'pages': '2'}, 'pdf'),
    ('delete_pages', 'pages.pdf', {'pages': '1'}, 'pdf'),
    ('reorder_pages', 'pages.pdf', {'pages': '2,1'}, 'pdf'),
    ('page_numbers', 'one.pdf', {'start': 23, 'position': 'top-right'}, 'pdf'),
    ('excel_to_pdf', 'input.xlsx', {}, 'pdf'),
    ('ppt_to_pdf', 'slides.pptx', {}, 'pdf'),
    ('convert_image', 'photo.jpg', {'output_format': 'png'}, 'png'),
    ('html_to_pdf', 'invoice.html', {'page_size': 'letter'}, 'pdf'),
    ('pdf_to_excel', 'table.pdf', {}, 'xlsx'),
    ('ocr_pdf', 'scan.pdf', {'language': 'eng'}, 'pdf'),
    ('pdf_to_text', 'one.pdf', {}, 'txt'),
    ('resize_image', 'photo.png', {'width': 120}, 'png'),
    ('watermark_pdf', 'one.pdf', {'text': 'DRAFT', 'opacity': 30}, 'pdf'),
    ('merge', ['one.pdf', 'two.pdf'], {}, 'pdf'),
    ('rotate', 'one.pdf', {'angle': 180}, 'pdf'),
    ('compress', 'one.pdf', {}, 'pdf'),
    ('protect', 'one.pdf', {'password': 'sample-test'}, 'pdf'),
    ('compress_image', 'photo.jpg', {'target_kb': 100}, 'jpg'),
    ('jpg_to_pdf', ['photo.jpg'], {}, 'pdf'),
    ('png_to_pdf', ['photo.png'], {}, 'pdf'),
    ('split', 'pages.pdf', {}, 'zip'),
    ('split', 'pages.pdf', {'pages': '1'}, 'pdf'),
    ('pdf_to_jpg', 'one.pdf', {'quality': 'standard'}, 'zip'),
    ('pdf_to_png', 'one.pdf', {}, 'zip'),
    ('word_to_pdf', 'input.docx', {}, 'pdf'),
    ('pdf_to_word', 'one.pdf', {}, 'docx'),
]


def check():
    Conversions.setUpClass()
    slides(Conversions.d)
    d, base, http = Conversions.d, Conversions.base, Conversions.http
    (d / 'invoice.html').write_text('<h1>Invoice 123</h1><p>Customer</p><script>ignored()</script>')
    auth = http.post(base + '/api/auth/login', json={'email': 'batch@example.invalid', 'password': 'Fixture-927'}, timeout=20)
    headers = {'Authorization': 'Bearer ' + auth.json()['token']}
    key = http.post(base + '/api/keys', headers=headers, json={'name': 'SDK tests'}, timeout=10).json()['key']
    url = base + '/api/v1'
    subprocess.run([sys.executable, '-m', 'pip', 'install', '--no-index', '--no-deps', '--target', str(d / 'lib'),
                    str(archives / 'smallpdf_us-0.6.0-py3-none-any.whl')], check=True, cwd=d)
    npm = shutil.which('npm.cmd' if sys.platform == 'win32' else 'npm')
    subprocess.run([npm, 'install', '--prefix', str(d), '--offline', '--ignore-scripts', '--no-fund', '--no-audit',
                    str(archives / 'smallpdf-us-sdk-0.6.0.tgz')], check=True, cwd=d)
    sys.path.insert(0, str(d / 'lib'))
    from smallpdf_us import SmallPDF, SmallPDFError
    client = SmallPDF(key, base_url=url)
    text = client.workflow(d / 'one.pdf', ['rotate', 'pdf-to-text'])
    assert b'ALPHA' in text.data
    assert client.rotate(d / 'one.pdf').data.startswith(b'%PDF')
    for i, (name, files, params, ext) in enumerate(cases):
        print('Python', name, flush=True)
        inputs = [d / f for f in files] if isinstance(files, list) else d / files
        path = d / f'python-{i}.{ext}'
        result = getattr(client, name)(inputs, output=path, **params)
        assert result.size == path.stat().st_size and result.data is None
        if name == 'compress_image':
            assert result.target_reached is not None
        job = client.submit(name.replace('_', '-'), inputs, **params)
        for _ in range(600):
            info = client.get_job(job['job_id'])
            if info['status'] in ('completed', 'failed'):
                break
            time.sleep(0.2)
        assert info['status'] == 'completed', info
        result = client.download(job['job_id'], output=d / f'async-python-{i}.{ext}')
        assert result.size == info['size']
        batch = client.batch(name.replace('_', '-'), inputs if isinstance(inputs, list) else [inputs],
                             groups=[2] if name == 'merge' else None, **params)
        for _ in range(600):
            info = client.get_batch(batch['batch_id'])
            if info['progress'] == 100:
                break
            time.sleep(0.2)
        assert info['status'] == 'completed', info
        archive = d / f'batch-python-{i}.zip'
        client.download_batch(batch['batch_id'], output=archive)
        assert b'completed' in client.download_batch(batch['batch_id'], report=True).data
    saved = d / 'untouched.pdf'
    saved.write_bytes(b'original')
    try:
        SmallPDF('invalid', base_url=url).rotate(d / 'one.pdf', output=saved)
        raise AssertionError('Expected authentication error')
    except SmallPDFError as error:
        assert error.status == 401 and error.code == 'BAD_API_KEY'
        assert saved.read_bytes() == b'original'

    (d / 'cases.json').write_text(json.dumps(cases))
    shutil.copyfile(Path(__file__).with_name('sdk_node.mjs'), d / 'check.mjs')
    subprocess.run(['node', 'check.mjs'], cwd=d, check=True, timeout=300,
                   env=dict(os.environ, SMALLPDF_API_KEY=key, TEST_API=url))
    for sdk in ('batch-python', 'batch-node'):
        for i, (_, _, _, ext) in enumerate(cases):
            with ZipFile(d / f'{sdk}-{i}.zip') as archive:
                assert len(archive.namelist()) == 1 and archive.testzip() is None
                (d / f'{sdk}-{i}.{ext}.extracted').write_bytes(archive.read(archive.namelist()[0]))
    for sdk in ('python', 'node', 'async-python', 'async-node', 'batch-python', 'batch-node'):
        for i, (name, _, _, ext) in enumerate(cases):
            path = d / (f'{sdk}-{i}.{ext}' + ('.extracted' if sdk.startswith('batch-') else ''))
            if ext == 'pdf':
                with fitz.open(path) as doc:
                    if name == 'protect':
                        assert doc.needs_pass and doc.authenticate('sample-test')
                    assert len(doc) == (2 if name in ('merge', 'reorder_pages') else 1)
                    if name == 'html_to_pdf':
                        assert doc[0].rect.width == 612 and 'Invoice 123' in doc[0].get_text()
                        assert 'ignored' not in doc[0].get_text()
                    if name == 'watermark_pdf':
                        assert 'DRAFT' in doc[0].get_text()
                    if name == 'ocr_pdf':
                        assert 'ALPHA' in doc[0].get_text().upper()
                    if name == 'rotate':
                        assert doc[0].rotation == 180
            elif ext == 'json':
                assert json.loads(path.read_bytes())['page_count'] == 2
            elif ext == 'txt':
                assert 'ALPHA' in path.read_text(encoding='utf8')
            elif ext == 'xlsx':
                import io
                import openpyxl
                book = openpyxl.load_workbook(io.BytesIO(path.read_bytes()))
                assert list(book.active.values) == [('Item', 'Qty'), ('Books', 7), ('Pens', 3)]
                book.close()
            elif ext in ('zip', 'docx'):
                with ZipFile(path) as archive:
                    assert archive.namelist() and archive.testzip() is None
                    if ext == 'docx':
                        assert 'word/document.xml' in archive.namelist()
            else:
                with Image.open(path) as image:
                    if name == 'resize_image':
                        assert image.width == 120
                    image.verify()
    usage = http.get(base + '/api/keys/analytics', headers=headers, timeout=10).json()
    assert usage['usage']['used'] == usage['ok'] == 2 * (3 * len(cases) + 2)
    assert len(usage['endpoints']) == 28
    print('Installed SDK checks passed for all 27 endpoints')


if __name__ == '__main__':
    try:
        check()
    except Exception:
        if hasattr(Conversions, 'log') and Conversions.log.exists():
            print(Conversions.tail())
        raise
    finally:
        Conversions.doClassCleanups()
