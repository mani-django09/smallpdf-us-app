"""Run with python backend/tests/browser_recovery.py against disposable fixtures."""
import re
import os
from uuid import uuid4
from browser import Conversions, frontend, sync_playwright, expect


def check(page, url):
    page.set_default_timeout(45000)
    expect.set_options(timeout=15000)
    page.set_default_navigation_timeout(180000)
    # Compile dev routes before timing the interactive handoff.
    for path in ['/', '/compress-pdf/', '/compress-pdf/preview/', '/compress-pdf/download/']:
        print('Preparing', path, flush=True)
        warm = page.request.get(url + path, timeout=240000)
        assert warm.ok, (path, warm.status)
        warm.dispose()
    response = page.goto(url + '/', wait_until='domcontentloaded')
    if not response.ok:
        response = page.reload(wait_until='domcontentloaded')
    assert response.ok, response.status
    page.wait_for_function('() => !!window.next?.router?.isReady')
    search = page.get_by_role('combobox').first
    page.evaluate('() => document.fonts.ready.then(() => true)')
    search.click()
    search.fill('५० केबी')
    expect(page.get_by_role('option').filter(has_text='50').first).to_be_visible()
    search.press('Escape')
    page.locator('input[type=file]').first.set_input_files(Conversions.d / 'pages.pdf')
    page.get_by_role('button', name='Compress PDF', exact=True).first.click()
    page.wait_for_url('**/compress-pdf/preview/**', wait_until='domcontentloaded')
    field = page.get_by_placeholder('e.g. 150').first
    field.fill('५०')
    expect(field).to_have_attribute('aria-invalid', 'false')
    page.get_by_role('button', name=re.compile('^Compress 1')).first.click()
    page.wait_for_url('**/download/**', wait_until='domcontentloaded')
    panel = page.get_by_test_id('compress-verify')
    panel.get_by_role('button', name=re.compile('Change target size|Fix it here')).click()
    for n in ['1', '2']:
        panel.get_by_role('button', name=n, exact=True).click()
    expect(panel.get_by_role('button', name='Remove 2 and compress again')).to_be_disabled()
    expect(panel.get_by_role('alert')).to_contain_text('Keep at least one page')
    panel.get_by_role('button', name='1', exact=True).click()
    expect(panel.get_by_role('button', name='Remove 1 and compress again')).to_be_enabled()
    print('PASS search, handoff, digits and page selection', flush=True)

    page.evaluate("""() => Object.defineProperty(navigator, 'clipboard', {configurable:true,
        value:{writeText:async()=>{throw new Error('denied')}}})""")
    prompts = []

    def dismiss(dialog):
        prompts.append(dialog.default_value)
        dialog.dismiss()

    page.on('dialog', dismiss)
    copy = page.get_by_role('button', name='Copy link', exact=True).first
    copy.click()
    expect(copy).to_be_visible()
    assert prompts == [page.url], prompts
    page.evaluate("() => {navigator.clipboard.writeText = async () => {}}")
    copy.click()
    expect(page.get_by_role('button', name='Link copied')).to_be_visible()
    print('PASS copy denied and allowed', flush=True)

    meta = '**/api/compress-meta/*'
    # Strict Mode can cancel the first fetch and immediately issue another.
    # Keep the outage active until the user actually sees the retry control.
    page.route(meta, lambda r: r.fulfill(status=503))
    page.reload(wait_until='domcontentloaded')
    retry = page.get_by_role('button', name='Try again', exact=True)
    expect(retry).to_be_visible()
    page.unroute(meta)
    retry.click()
    expect(panel).to_be_visible()
    # The file can expire after the metadata request has succeeded.
    page.route('**/api/download-compressed/*', lambda r: r.fulfill(status=410))
    page.locator('#main-content').get_by_role('button', name=re.compile('^Download')).first.click()
    expect(page.locator('h1[role=alert]')).to_contain_text('could not be found or has expired')
    print('PASS expiry between preview and download', flush=True)
    page.route(meta, lambda r: r.fulfill(status=404))
    page.reload(wait_until='domcontentloaded')
    expect(page.locator('h1[role=alert]')).to_contain_text('could not be found or has expired')
    assert '/download/' in page.url
    print('PASS temporary failure, retry and expiry with stale session', flush=True)


if __name__ == '__main__':
    try:
        os.environ.setdefault('DASHBOARD_TEST_DIR', 'dashboard-r' + uuid4().hex[:7])
        Conversions.setUpClass()
        url = frontend()
        with sync_playwright() as pw:
            from pathlib import Path
            channel = 'chrome' if Path('C:/Program Files/Google/Chrome/Application/chrome.exe').exists() else None
            with pw.chromium.launch(channel=channel, args=['--host-resolver-rules=MAP localhost 127.0.0.1, MAP * ~NOTFOUND, EXCLUDE 127.0.0.1, EXCLUDE cdnjs.cloudflare.com']) as browser:
                page = browser.new_page()
                try:
                    check(page, url)
                except Exception:
                    print(page.url, page.locator('body').inner_text()[:700], flush=True)
                    raise
    finally:
        Conversions.doClassCleanups()
