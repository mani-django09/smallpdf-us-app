"""Local-only rewarded flow for browser.py. Simulate GPT, keep real quota and grant checks."""
import re
import sqlite3
import time
import uuid
from contextlib import closing
from urllib.parse import urlsplit

from playwright.sync_api import expect, Error


def prepare(page, url, api, db_file):
    assert url.startswith('http://localhost:') and api.startswith('http://127.0.0.1:')
    if not db_file.resolve().match('temp/smallpdf-tools-*/database.sqlite'):
        raise ValueError('Expected a disposable browser test database')
    device = uuid.uuid4().hex
    with closing(sqlite3.connect(db_file)) as db:
        # Every test guest shares the same loopback IP. Isolate its API
        # budget too, so a full suite cannot exhaust it for later tools.
        db.execute("DELETE FROM rate_limits WHERE bucket='api'")
        db.execute("INSERT INTO rate_limits(bucket,ident,count,expires_at) VALUES ('conv-daily',?,5,?)",
                   ('d:' + device, int(time.time() * 1000) + 3600000))
        db.commit()
    page.add_init_script(f"localStorage.setItem('sp_client_id','{device}')")
    page.route('**/*', lambda route: route.continue_() if route.request.url.startswith(
        (url + '/', api + '/', 'blob:', 'data:')) else route.abort())
    events = []

    def observe(response):
        if response.request.method == 'POST' and response.url.startswith(api + '/api/'):
            events.append((urlsplit(response.url).path, response.status))

    page.on('response', observe)
    return events


def resume_conversion(page, pending):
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
    page.route(re.compile(r'/_next/data/.*/download\.json'), lambda route: pending.append(route))
    resume.click()


def finish(events, pending):
    for route in pending:
        try:
            route.continue_()
        except Error:
            # A document navigation can already have cancelled the stalled request.
            if not route.request.failure:
                raise
    limited, = [path for path, status in events if status == 429]
    assert [code for path, code in events if path == limited] in ([429, 200], [429, 204]), events
    assert events.count(('/api/rewarded/grant', 200)) == 1, events
    print('  reward + one retry', limited, 'delayed requests', len(pending), flush=True)
