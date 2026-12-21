"""Build or check only the two private template integration downloads."""
from gzip import GzipFile
from io import BytesIO
from pathlib import Path
from tarfile import TarInfo, open as tar_open
from zipfile import ZipFile, ZipInfo, ZIP_DEFLATED
import argparse
import json

ROOT = Path(__file__).resolve().parent
PUBLIC = ROOT.parent / 'frontend/public/integrations'


def package(folder, files, build):
    src = ROOT / folder
    version = json.loads((src / 'package.json').read_text())['version']
    node = folder == 'n8n'
    dest = PUBLIC / (f'n8n-nodes-smallpdf-us-{version}.tgz' if node else f'smallpdf-zapier-{version}.zip')
    entries = {('package/' if node else '') + name: (src / name).read_bytes() for name in files}
    if build and node:
        with GzipFile(filename=str(dest), mode='wb', mtime=0) as gz, tar_open(fileobj=gz, mode='w') as archive:
            for name, data in entries.items():
                info = TarInfo(name)
                info.size = len(data)
                archive.addfile(info, BytesIO(data))
    elif build:
        with ZipFile(dest, 'w') as archive:
            for name, data in entries.items():
                archive.writestr(ZipInfo(name), data, compress_type=ZIP_DEFLATED)
    if node:
        with tar_open(dest) as archive:
            actual = {name: archive.extractfile(name).read() for name in archive.getnames()}
    else:
        with ZipFile(dest) as archive:
            actual = {name: archive.read(name) for name in archive.namelist()}
    if actual != entries:
        raise ValueError(f'Stale or unexpected contents in {dest.name}')
    print('Verified', dest.name)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--build', action='store_true')
    build = parser.parse_args().build
    common = ['package.json', 'README.md']
    package('n8n', common + ['credentials/SmallPdfUsApi.credentials.js', 'nodes/SmallPdfUs.node.js'], build)
    package('zapier', common + ['index.js', 'package-lock.json'], build)
