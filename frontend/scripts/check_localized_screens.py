"""Check the localized public screens in an isolated production build."""
import asyncio
import subprocess
import json
import os
from pathlib import Path
from playwright.async_api import async_playwright

ROOT = Path(__file__).resolve().parents[1]
BASE = 'http://127.0.0.1:3298'
LOCAL = BASE.replace('127.0.0.1', 'localhost')
REDIRECTS = json.loads(subprocess.check_output(
    ['node', '-e', "console.log(JSON.stringify(Object.fromEntries(require('./lib/localizedRoutes.cjs').redirects)))"],
    cwd=ROOT, encoding='utf8'))
ROUTES = ['developers', 'developers/home', 'developers/templates', 'api-pricing',
          'admin', 'admin/blog', 'auth/login', 'auth/signup', 'pricing', 'status',
          'extension-privacy', 'about', 'terms']
CHECK = """async () => {
    await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))
    const el = document.documentElement
    return { overflow: el.scrollWidth - innerWidth, lang: el.lang, dir: el.dir,
        length: document.body.innerText.trim().length,
        heading: document.querySelector('h1')?.innerText?.slice(0,90) }
}"""


async def check(browser, queue, out):
    context = await browser.new_context(viewport={'width': 390, 'height': 844},
                                        service_workers='block')
    await context.route('**/*', lambda route: route.continue_()
                        if route.request.url.startswith((BASE+'/', LOCAL+'/')) else route.abort())
    page = await context.new_page()
    errors = []
    page.on('pageerror', lambda err: errors.append(str(err)[:160]))
    page.on('response', lambda r: errors.append(str(r.status)+' '+r.url)
            if r.status >= 400 and r.url.startswith((BASE+'/_next/', LOCAL+'/_next/')) else None)
    while queue:
        lang, route = queue.pop()
        path = ('/' if lang == 'en' else '/'+lang+'/') + route + '/'
        errors.clear()
        result = dict(path=path, errors=errors)
        try:
            response = await page.goto(BASE+path, wait_until='domcontentloaded', timeout=60000)
            await page.wait_for_function('window.next?.router?.isReady', timeout=60000)
            expected = REDIRECTS.get(path.rstrip('/'),path.rstrip('/'))
            result['final'] = page.url
            if response.status != 200 or page.url.rstrip('/') not in {BASE+expected, LOCAL+expected}:
                errors.append(str(response.status)+' '+page.url)
            for width, height in [(390,844), (1440,900)]:
                await page.set_viewport_size(dict(width=width,height=height))
                state = await page.evaluate(CHECK)
                result[width] = state
                if state['lang'] != lang or state['dir'] != ('rtl' if lang=='ar' else 'ltr'):
                    errors.append('locale')
                if state['overflow'] > 1 or state['length'] < 10:
                    errors.append('layout '+str(width))
            await page.set_viewport_size(dict(width=390,height=844))
        except Exception as error:
            errors.append(str(error)[:180])
        out.write(json.dumps(result, ensure_ascii=False)+'\n')
        out.flush()
        if errors:
            print(path, errors[:2], flush=True)
    await context.close()


async def main():
    ROUTES.extend('developers/docs/'+key for key in
                      ['start','reference','automation','libraries','usage','changelog'])
    queue = [(d.name, route) for d in sorted((ROOT/'messages').iterdir())
             if d.is_dir() for route in ROUTES]
    output = ROOT/'.next-browser'/(os.environ['DASHBOARD_TEST_DIR']+'-screens.jsonl')
    retry = os.environ.get('RETRY_LOCALIZED') == '1'
    if retry:
        failed = {row['path'] for row in map(json.loads, output.read_text(encoding='utf8').splitlines())
                  if row['errors']}
        queue = [(lang, route) for lang, route in queue
                 if ('/' if lang == 'en' else '/'+lang+'/') + route + '/' in failed]
        output = output.with_suffix('.retry.jsonl')
    server = await asyncio.create_subprocess_exec(
        'node', 'node_modules/next/dist/bin/next', 'start', '-H', '127.0.0.1', '-p', '3298', cwd=ROOT)
    try:
        async with async_playwright() as pw:
            browser = await pw.chromium.launch(channel='msedge')
            for _ in range(120):
                if server.returncode is not None:
                    raise RuntimeError('Next exited')
                try:
                    _, writer = await asyncio.open_connection('127.0.0.1',3298)
                    writer.close()
                    await writer.wait_closed()
                    break
                except OSError:
                    await asyncio.sleep(.25)
            with output.open('w',encoding='utf8') as out:
                await asyncio.gather(*(check(browser, queue, out) for _ in range(1 if retry else 4)))
            await browser.close()
    finally:
        if server.returncode is None:
            server.terminate()
        await server.wait()
    rows = [json.loads(line) for line in output.read_text(encoding='utf8').splitlines()]
    print('Routes', len(rows), 'errors', sum(bool(r['errors']) for r in rows))
    if any(r['errors'] for r in rows):
        raise SystemExit(1)


if __name__ == '__main__':
    asyncio.run(main())
