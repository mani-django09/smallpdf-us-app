"""Exercise Continue on an isolated server. No real ad requests or production rewards."""
import os
import re
import sqlite3
import time
from contextlib import closing

from playwright.sync_api import expect, sync_playwright

from browser import Conversions, frontend, check_download


def journey(page, url):
    # Seed the browser counter only in Conversions' temporary SQLite database.
    with closing(sqlite3.connect(Conversions.d / 'database.sqlite')) as db:
        db.execute("INSERT OR REPLACE INTO rate_limits(bucket, ident, count, expires_at) "
                   "VALUES ('conv-daily', 'd:reward-test', 5, ?)", (int(time.time()*1000)+3600000,))
        db.commit()

    page.add_init_script("localStorage.setItem('sp_client_id','reward-test')")
    page.on('pageerror',lambda e: print('Page error',str(e)[:250],flush=True))
    page.route('**/*', lambda route: route.continue_() if route.request.url.startswith(
        (url+'/', Conversions.base+'/', 'blob:', 'data:')) else route.abort())
    responses = []
    def observe(response):
        if response.request.method == 'POST' and '/api/organize-pdf' in response.url:
            responses.append(response)
            print('Organize', response.status, flush=True)
    page.on('response', observe)
    page.goto(url+'/organize-pdf/', wait_until='domcontentloaded', timeout=240000)
    page.wait_for_function("window.next?.router?.isReady")
    page.locator('input[type=file]').first.set_input_files(Conversions.d/'pages.pdf')
    page.wait_for_url('**/preview/**', timeout=180000)
    for key, index in [('earlier', 1), ('duplicate', 0), ('rotate', 0)]:
        page.locator(f'main button[data-operation="{key}"]').nth(index).click(timeout=60000)
    page.get_by_role('button', name='Save PDF', exact=True).click()
    dialog = page.get_by_role('dialog').filter(has_text='Watch a short ad')
    expect(dialog).to_be_visible(timeout=45000)
    page.evaluate("""() => {
        const events = new EventTarget()
        window.googletag = {
          cmd: { push: f => f() },
          enums: { OutOfPageFormat: { REWARDED: 'reward' } },
          pubads: () => events,
          defineOutOfPageSlot: (_, kind) => kind === 'reward' ? {addService(){}} : null,
          destroySlots(){},
          display(slot) {
            const emit = type => events.dispatchEvent(Object.assign(new Event(type), {
              slot, makeRewardedVisible() {
                emit('rewardedSlotGranted')
                emit('rewardedSlotClosed')
              }
            }))
            emit('rewardedSlotReady')
          }
        }
    }""")
    dialog.get_by_role('button', name=re.compile('Watch a short ad')).click()
    resume = page.get_by_role('dialog').get_by_role('button', name='Continue', exact=True)
    expect(resume).to_be_visible(timeout=30000)
    # Model a stalled Next.js client transition after a successful conversion.
    # A normal document navigation must still reach the bound download.
    pending = []
    page.route('**/_next/data/**/organize-pdf/download.json*', lambda route: pending.append(route))
    resume.click()
    page.wait_for_url('**/organize-pdf/download/**', timeout=90000)
    download = page.get_by_role('button', name='Download PDF', exact=True).first
    expect(download).to_be_visible(timeout=30000)
    assert [r.status for r in responses] == [429, 200]
    with page.expect_download() as event:
        download.click()
    for route in pending:
        route.continue_()
    check_download(event.value.path(), 'organize-pdf')
    print('PASS: reward retry, order, rotation, duplicate and download', flush=True)


if __name__ == '__main__':
    try:
        Conversions.setUpClass()
        host = frontend()
        with sync_playwright() as pw:
            with pw.chromium.launch(channel=os.getenv('PW_CHANNEL') or None,
                                    args=['--host-resolver-rules=MAP localhost 127.0.0.1, MAP * ~NOTFOUND, EXCLUDE 127.0.0.1']) as browser:
                for width in (360, 1440):
                    with browser.new_context(viewport={'width': width, 'height': 820},
                                             is_mobile=width == 360, has_touch=width == 360) as ctx:
                        print('Testing', width, flush=True)
                        journey(ctx.new_page(), host)
    finally:
        Conversions.doClassCleanups()
