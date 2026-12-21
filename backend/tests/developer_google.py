"""Regression check for slow Google script loading. Uses no real credentials."""
import os, time
from pathlib import Path
from urllib.parse import urlsplit
from playwright.sync_api import sync_playwright, expect

origin = 'https://developers.smallpdf.us'
root = Path(os.environ['PORTAL_EXPORT']).resolve()
with sync_playwright() as pw:
    with pw.chromium.launch(channel='chrome') as browser:
        page = browser.new_page()
        def local(route):
            path = urlsplit(route.request.url).path
            if path == '/api/auth/google':
                assert route.request.post_data_json == {'credential':'fixture'}
                return route.fulfill(json={'token':'fixture','user':{'id':1,'plan':'free'}})
            if path.startswith('/api/'):
                return route.fulfill(status=503,json={'error':'fixture'})
            file = (root/path.lstrip('/')).resolve()
            if file.is_dir():
                file = file/'index.html'
            if file.is_relative_to(root) and file.is_file():
                return route.fulfill(path=file)
            return route.fulfill(status=404)
        page.route(origin+'/**',local)
        page.route('https://accounts.google.com/gsi/client',lambda route:(time.sleep(6),route.fulfill(
            content_type='application/javascript',body="""
            window.google={accounts:{id:{
              initialize(opts){this.done=opts.callback},
              renderButton(target) {
                const frame = document.createElement('iframe')
                frame.srcdoc='<button>Sign in</button>'
                frame.onload=()=>frame.contentDocument.querySelector('button').onclick=()=>this.done({credential:'fixture'})
                target.appendChild(frame)
              }
            }}}
            """)))
        page.goto(origin+'/auth/login/?redirect=%2Fconsole%2F%23keys')
        page.frame_locator('#google-login-btn iframe').get_by_role('button').click()
        expect(page.locator('#overview')).to_be_visible(timeout=20000)
        assert page.url == origin+'/console/#keys',page.url
        print('Google callback fixture preserved console section')
        page.route('https://accounts.google.com/gsi/client',lambda route:route.abort())
        page.goto(origin+'/auth/signup/')
        expect(page.get_by_role('button',name='Try again')).to_be_visible()
        print('Retry control visible when script unavailable')
