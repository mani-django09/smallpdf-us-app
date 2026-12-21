from pathlib import Path
from zipfile import ZipFile, ZIP_DEFLATED, ZipInfo

root = Path(__file__).resolve().parent
archive = root.parent / 'frontend/public/sdks/smallpdf-us-php-0.1.0.zip'
archive.parent.mkdir(parents=True, exist_ok=True)
with ZipFile(archive, 'w') as package:
    for name in ['SmallPDF.php', 'composer.json', 'README.md']:
        package.writestr(ZipInfo(name), (root / 'php' / name).read_bytes(), compress_type=ZIP_DEFLATED)
