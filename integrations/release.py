"""Check the public integration downloads, or rebuild the WordPress ZIP with --build."""
import argparse
import json
from pathlib import Path
from zipfile import ZipFile, ZipInfo, ZIP_DEFLATED

ROOT = Path(__file__).resolve().parent
PUBLIC = ROOT.parent / 'frontend/public/integrations'
ARCHIVE = PUBLIC / 'smallpdf-us.zip'
FILES = ('smallpdf-us/smallpdf-us.php', 'smallpdf-us/readme.txt')


def require(condition, message):
    if not condition:
        raise ValueError(message)


def check_template():
    template = json.loads((PUBLIC / 'smallpdf-n8n.json').read_text(encoding='utf8'))
    require(template['active'] is False and not template.get('pinData'), 'Remove active state or pinned data')
    nodes = template['nodes']
    require(all(not n.get('credentials') for n in nodes), 'Remove saved credentials before export')
    webhook, request = [n for n in nodes if n['type'] != 'n8n-nodes-base.stickyNote']
    start, end = webhook['parameters'], request['parameters']
    require(webhook['type'] == 'n8n-nodes-base.webhook' and start['httpMethod'] == 'POST'
            and start['authentication'] == 'headerAuth', 'Expected authenticated POST webhook')
    require(template['connections'][webhook['name']]['main'] ==
            [[{'node': request['name'], 'type': 'main', 'index': 0}]], 'Broken webhook connection')
    require(request['type'] == 'n8n-nodes-base.httpRequest' and end['method'] == 'POST'
            and end['url'] == 'https://smallpdf.us/api/v1/workflows?steps=watermark-pdf,compress'
            and end['authentication'] == 'genericCredentialType'
            and end['genericAuthType'] == 'httpHeaderAuth' and not end.get('sendHeaders')
            and end['options']['redirect']['redirect']['followRedirects'] is False,
            'Check API endpoint, credentials and redirects')
    require(end['sendBody'] and end['contentType'] == 'multipart-form-data'
            and end['bodyParameters']['parameters'][0] ==
            {'parameterType': 'formBinaryData', 'name': 'file', 'inputDataFieldName': 'file'},
            'Expected a multipart PDF in file')
    output = end['options']['response']['response']
    require(start['responseMode'] == 'lastNode' and start['responseData'] == 'firstEntryBinary'
            and output['responseFormat'] == 'file'
            and output['outputPropertyName'] == start.get('responseBinaryPropertyName', 'data'),
            'Webhook must return the converted binary')


def check_archive(path):
    with ZipFile(path) as archive:
        require(sorted(archive.namelist()) == sorted(FILES), 'Unexpected plugin files')
        for name in FILES:
            require(archive.read(name) == (ROOT / name).read_bytes(), f'Stale {name}, run with --build')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--build', action='store_true')
    check_template()
    if parser.parse_args().build:
        from tempfile import NamedTemporaryFile

        with NamedTemporaryFile(dir=PUBLIC, delete=False) as temp:
            path = Path(temp.name)
        try:
            with ZipFile(path, 'w') as archive:
                for name in FILES:
                    entry = ZipInfo(name)
                    entry.create_system = 3
                    entry.external_attr = 0o100644 << 16
                    archive.writestr(entry, (ROOT / name).read_bytes(), compress_type=ZIP_DEFLATED)
            check_archive(path)
            path.replace(ARCHIVE)
        finally:
            path.unlink(missing_ok=True)
    check_archive(ARCHIVE)
    print('WordPress ZIP and n8n template checks passed.')
