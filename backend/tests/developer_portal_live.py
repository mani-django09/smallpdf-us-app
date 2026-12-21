"""Public portal checks. All login submissions are intercepted in a fresh browser."""
from playwright.sync_api import sync_playwright, expect
from urllib.parse import urlsplit, parse_qs, unquote
from pathlib import Path
import os

origin = 'https://developers.smallpdf.us'
with sync_playwright() as pw:
    with pw.chromium.launch(channel='chrome', args=['--disable-quic']) as browser:
        page = browser.new_page(viewport=dict(width=1366,height=850))
        errors = []
        page.on('pageerror', lambda e: errors.append(str(e)[:140]))
        page.on('framenavigated', lambda f: errors.append('external navigation') if f == page.main_frame and not f.url.startswith(origin+'/') else None)
        page.route('https://accounts.google.com/**', lambda r: r.abort())
        if os.environ.get('PORTAL_EXPORT'):
            root = Path(os.environ['PORTAL_EXPORT']).resolve()
            def exported(route):
                path = unquote(urlsplit(route.request.url).path)
                if path == '/api/developer-plans':
                    return route.fulfill(json=dict(currency='USD',checkout='off',monthlyCalls=dict(free=50),
                        rates={'/compress':1},plans=[dict(id=1,period='monthly',tier='starter',amount=400,credits=2000,available=False)]))
                file = (root / path.lstrip('/')).resolve()
                if file.is_dir():
                    file = file / 'index.html'
                if file.is_relative_to(root) and file.is_file():
                    return route.fulfill(path=file)
                route.fulfill(status=404)
            page.route(origin+'/**',exported)
            print('Testing exported files with a fixture catalog', flush=True)
        def visit(path, selector):
            for attempt in range(3):
                try:
                    res = page.goto(origin+path, wait_until='domcontentloaded', timeout=60000)
                    break
                except Exception as exc:
                    if attempt == 2 or not any(msg in str(exc) for msg in ['ERR_CONNECTION_RESET','ERR_NETWORK_CHANGED']):
                        raise
            assert res.status == 200 and res.url == origin+path, (path,res.status,res.url)
            expect(page.locator(selector).first).to_be_visible(timeout=30000)
            print('OK',path,flush=True)
        visit('/', 'h1')
        for path in ['/docs/','/pricing/','/console/']:
            assert page.locator('a[href="'+path+'"]').count(),path
        visit('/docs/', '#quickstart')
        page.locator('header a[href^="/docs/reference"]').first.click()
        expect(page.locator('#endpoints')).to_be_visible(timeout=25000)
        assert urlsplit(page.url).path == '/docs/reference/'
        visit('/pricing/','#calculator')
        page.set_viewport_size(dict(width=375,height=812))
        assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')
        plan = page.locator('a[href*="/console/?offer="]').first
        offer = parse_qs(urlsplit(plan.get_attribute('href')).query)['offer'][0]
        plan.click()
        expect(page.locator('input[name=email]')).to_be_visible(timeout=30000)
        redirect = parse_qs(urlsplit(page.url).query)['redirect'][0]
        assert redirect == '/console/?offer='+offer+'#subscriptions', redirect
        print('OK pricing to sign-in',flush=True)
        visit('/console/', 'input[name=email]')
        assert urlsplit(page.url).path == '/auth/login/'
        assert parse_qs(urlsplit(page.url).query)['redirect'][0] == '/console/'
        def fixture(route):
            path = urlsplit(route.request.url).path
            if path == '/api/auth/login':
                assert route.request.url == origin+path
                return route.fulfill(json=dict(token='mock',user=dict(id=1,name='Demo',plan='free')))
            if path == '/api/keys':
                return route.fulfill(json=dict(success=True,keys=[],usage=dict(used=0,quota=50,plan='free',period='test')))
            return route.fulfill(status=503,json=dict(error='mock unavailable'))
        page.route('**/api/**',fixture)
        page.locator('input[name=email]').fill('portal@example.invalid')
        page.locator('input[name=password]').fill('mock-only-example')
        page.locator('button[type=submit]').click()
        expect(page.locator('#overview')).to_be_visible(timeout=25000)
        assert urlsplit(page.url).path == '/console/'
        print('OK simulated login to console',flush=True)
        assert not errors,errors
