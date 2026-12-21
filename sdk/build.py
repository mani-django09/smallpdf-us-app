"""Build both local downloads without publishing or modifying the source trees."""
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile

root = Path(__file__).resolve().parent
subprocess.run([sys.executable, str(root / 'build_php.py')], check=True)
dest = root.parent / 'frontend' / 'public' / 'sdks'
dest.mkdir(parents=True, exist_ok=True)
with tempfile.TemporaryDirectory() as tmp:
    source = Path(tmp) / 'python'
    source.mkdir()
    for filename in ('pyproject.toml', 'smallpdf_us.py', 'README.md'):
        shutil.copyfile(root / 'python' / filename, source / filename)
    subprocess.run([sys.executable, '-m', 'pip', 'wheel', '--disable-pip-version-check',
                    '--no-build-isolation', '--no-deps', '--no-index', '--wheel-dir', str(dest), str(source)], check=True)
    subprocess.run([shutil.which('npm.cmd' if sys.platform == 'win32' else 'npm'), 'pack',
                    '--ignore-scripts', '--offline', '--pack-destination', str(dest)], cwd=root / 'node', check=True)
