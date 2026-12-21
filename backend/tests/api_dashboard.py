"""Exercise the dashboard with a local Next server and deterministic API responses."""
from datetime import date, timedelta
from tempfile import TemporaryDirectory
from pathlib import Path
import os
from browser import FRONT, Conversions, frontend, sync_playwright, expect


def check(page, url):
    def preview(name):
        if os.environ.get('DEVELOPER_PREVIEW') == '1':
            page.screenshot(path=FRONT / '.next-browser' / (name + '.png'))

    usage = dict(plan='free', used=1, quota=50, period='2026-01')
    request_id = "49a9d016-97a0-4c46-adaf-72ff4c4c1406"
    calls = []
    jobs = []
    workflows, receivers = [], []
    designs = [dict(id='invoice',title='Invoice',body='For {{customer}}',fields=['customer'])]
    batches = []
    hook = {}
    offers = [dict(id=1, tier='starter', period='monthly', credits=2000, amount=29900, available=True),
              dict(id=2, tier='starter', period='yearly', credits=24000, amount=299000, available=True)]
    recurring = dict(checkout='test', plans=offers, preferences=dict(threshold=10, notify=0, reserve=0, step=0))
    billing = dict(prepaid=[], available=50, held=0, balance=50, spent=0, ledger=[], orders=[],
                   recurring=recurring, rates={'/compress': 1}, packs=[dict(id='small', amount=9900, credits=500)], checkout='off')

    def respond(route):
        path = route.request.url
        if path.endswith('/api/keys/templates'):
            if route.request.method == 'POST':
                designs.append(dict(route.request.post_data_json, id='custom', fields=['customer']))
                return route.fulfill(json=designs[-1])
            return route.fulfill(json=dict(templates=designs))
        if path.endswith('/api/keys/playground/2/templates/render?expected_cost=0'):
            assert route.request.post_data_json == dict(template_id='custom', data=dict(customer='Demo Co'))
            return route.fulfill(body=b'%PDF-template', content_type='application/pdf')
        if path.endswith('/api/developer-plans'):
            return route.fulfill(json=dict(checkout='test', plans=offers, monthlyCalls={'free': 50}, rates={'/compress': 1}))
        if path.endswith('/api/keys/billing/subscription'):
            assert route.request.post_data_json['id'] == 2
            return route.fulfill(json=dict(key='rzp_test_fake', subscription_id='sub_demo'))
        if path.endswith('/api/keys/billing/subscription/verify'):
            assert route.request.post_data_json['razorpay_subscription_id'] == 'sub_demo'
            recurring['subscription'] = dict(id='sub_demo', status='active', plan=offers[1])
            return route.fulfill(json=dict(success=True))
        if path.endswith('/api/keys/billing'):
            return route.fulfill(json=billing)
        if path.endswith('/api/keys/billing/orders'):
            assert route.request.post_data_json == {'pack': 'small', 'expectedAmount': 9900}
            return route.fulfill(json=dict(key='rzp_test_fake', order_id='order_mock', amount=9900, currency='INR'))
        if path.endswith('/api/keys/billing/verify'):
            assert route.request.post_data_json['razorpay_order_id'] == 'order_mock'
            billing.update(available=550, balance=550)
            return route.fulfill(json=dict(success=True))
        if path.endswith('/api/keys/billing/keys/1'):
            billing['prepaid'] = [1] if route.request.post_data_json['prepaid'] else []
            return route.fulfill(json=dict(success=True))
        if path.endswith('/api/keys/jobs'):
            return route.fulfill(json=dict(jobs=jobs, batches=batches, webhook=hook.get('url'), receivers=receivers))
        if path.endswith('/api/keys/workflows'):
            if route.request.method == 'POST':
                workflows.append(dict(route.request.post_data_json, id='demo', revision=1))
                return route.fulfill(json=workflows[-1])
            return route.fulfill(json=dict(workflows=workflows))
        if path.endswith('/api/keys/webhooks'):
            receivers.append(dict(route.request.post_data_json, id='wh_demo'))
            return route.fulfill(json=dict(secret='extra-signing-secret'))
        if '/playground/1/batches/compress?' in path:
            assert route.request.post_data_buffer.count(b'name="files"') == 2
            batches.append(dict(batch_id='batch-example', endpoint='/compress', status='partial',
                                progress=100, total=2, completed=1, failed=1, finished_at=1, expires_at=1000,
                                zip_url='/result', key_id=1, items=[
                                    dict(job_id='success', index=1, inputs=1, status='completed', download_url='/result'),
                                    dict(job_id='failure', index=2, inputs=1, status='failed', code='BAD_INPUT')]))
            return route.fulfill(status=202, json=batches[0])
        if path.endswith('/batches/batch-example'):
            return route.fulfill(json=batches[0])
        if path.endswith('/batches/batch-example/report.csv'):
            return route.fulfill(body=b'index,status', content_type='text/csv')
        if path.endswith('/batches/batch-example/result'):
            return route.fulfill(body=b'PK-test', content_type='application/zip')
        if path.endswith('/api/keys/webhook/test'):
            assert route.request.post_data_json == {'url': hook['url']}
            return route.fulfill(json=dict(delivered=True, status=204, duration_ms=42, event=dict(event='webhook.test', test=True)))
        if path.split('?')[0].endswith('/api/keys/requests'):
            rows = [dict(id=2, environment='sandbox', key_id=2, endpoint='/merge', duration_ms=10, status=200,
                         finished_at=1, request_id=request_id)] if 'environment=sandbox' in path else []
            return route.fulfill(json=dict(rows=rows, sandbox=dict(limit=10, remaining=9)))
        if path.endswith('/api/keys/webhook'):
            hook.update(route.request.post_data_json)
            return route.fulfill(json=dict(url=hook['url'], secret='test-only-signing-secret'))
        if path.endswith('/compress?async=true&webhook=true&expected_cost=0'):
            jobs.append(dict(job_id='job-example', endpoint='/compress', status='completed',
                             finished_at=1, webhook='delivered', attempts=1))
            return route.fulfill(status=202, json=jobs[0])
        if '/api/keys/playground/1/' in path:
            assert route.request.headers.get('authorization', '').startswith('Bearer ')
            assert 'x-api-key' not in route.request.headers
            if path.endswith('/compress?expected_cost=0'):
                assert any(n in route.request.post_data_buffer for n in [b'200', b'100'])
                return route.fulfill(body=b'%PDF-result', content_type='application/pdf')
            return route.fulfill(status=429, json=dict(error='Monthly quota reached', code='QUOTA_EXCEEDED'))
        if '/api/auth/me' in path:
            return route.fulfill(json=dict(user=dict(id=1, name='Test', plan='free')))
        if path.endswith('/api/keys/requests/' + request_id):
            return route.fulfill(json=dict(rows=[dict(endpoint='/compress', status=429, error_code='QUOTA_EXCEEDED', duration_ms=4, finished_at=1)]))
        if '/api/keys/analytics/advanced?' in path:
            return route.fulfill(json=dict(latency=[dict(endpoint='/merge', total=10, p50=123, p95=234, p99=345)],
                hours=[dict(hour=11,total=10)], errors=[dict(status=400,error_code='BAD_INPUT',total=1)]))
        if '/api/keys/playground/2/workflows?steps=watermark-pdf,compress&expected_cost=0' in path:
            return route.fulfill(body=b'%PDF-workflow', content_type='application/pdf', headers={'Content-Disposition':'attachment; filename="flow.pdf"'})
        if '/api/keys/analytics?' in path:
            days = int(path.split('days=')[1])
            calls.append(days)
            daily = [dict(date=str(date(2026, 1, 1) - timedelta(days=i)), total=0, ok=0)
                     for i in reversed(range(days))]
            daily[-1].update(total=2, ok=1)
            return route.fulfill(json=dict(usage=usage, now=1, daily=daily, total=2, ok=1,
                averageMs=123, endpoints=[dict(name='/merge', total=2, ok=1)],
                keys=[dict(name=1, total=2, ok=1)],
                recent=[dict(id=1, finished_at=1, endpoint='/merge', key_id=1, status=400, duration_ms=5)]))
        if path.endswith('/api/keys/1/permissions'):
            assert route.request.post_data_json == {'allowedOperations': ['merge']}
            return route.fulfill(json=dict(success=True, allowedOperations=['merge']))
        if path.endswith('/api/keys') and route.request.method == 'POST':
            if route.request.post_data_json == {'name': 'Sandbox demo', 'environment': 'sandbox'}:
                return route.fulfill(json=dict(success=True, key='test-only-sandbox-value', id=2))
            assert route.request.post_data_json == {'name': 'Conversion demo'}
            return route.fulfill(json=dict(success=True, key='test-only-demo-value', id=1))
        if path.endswith('/api/keys'):
            return route.fulfill(json=dict(success=True, usage=usage, keys=[dict(id=1, name='Demo'), dict(id=2, name='Sandbox demo', environment='sandbox')]))
        if path.startswith(url + '/'):
            return route.continue_()
        return route.abort()

    page.route('**/*', respond)
    page.add_init_script("localStorage.setItem('auth_token','test.eyJwbGFuIjoiZnJlZSJ9.test')")
    page.goto(url + '/account/api/', wait_until='domcontentloaded', timeout=300000)
    expect(page.get_by_text('50.0%', exact=True)).to_be_visible(timeout=30000)
    expect(page.get_by_text('400', exact=True)).to_be_visible()
    preview('console')
    expect(page.get_by_role('button', name='Load sample PDF')).to_be_visible()
    page.get_by_text('Load advanced analytics').click()
    expect(page.locator('#analytics')).to_contain_text('Peak completion hour')
    page.get_by_label('Workflow key').select_option('2')
    panel = page.locator('#templates')
    panel.get_by_text('Create a custom template').click()
    panel.get_by_label('Template title').fill('Test receipt')
    panel.get_by_label('Template body').fill('Received from {{customer}}')
    panel.get_by_text('Save template').click()
    expect(panel).to_contain_text('Template created.')
    panel.get_by_label('customer', exact=True).fill('Demo Co')
    expect(panel).to_contain_text('Received from Demo Co')
    panel.get_by_label('Template API key').select_option('2')
    with page.expect_download() as document:
        panel.get_by_text('Generate PDF', exact=True).click()
    assert document.value.path().read_bytes() == b'%PDF-template'
    page.get_by_label('Workflow input').set_input_files(dict(name='test.pdf', mimeType='application/pdf', buffer=b'%PDF-test'))
    with page.expect_download() as flow:
        page.get_by_text('Run workflow', exact=True).click()
    assert flow.value.path().read_bytes() == b'%PDF-workflow'
    page.get_by_label('Move step 1 down').click()
    expect(page.get_by_label('Workflow step 1')).to_have_value('compress')
    page.get_by_label('Move step 1 down').click()
    page.get_by_label('Workflow name').fill('Publish')
    page.get_by_text('Save workflow', exact=True).click()
    expect(page.locator('#workflows code')).to_contain_text('/demo/run?revision=1')
    page.get_by_role('navigation', name='Console').get_by_text('API keys').click()
    page.get_by_text('Create new key', exact=True).click()
    page.get_by_label('Key name').fill('Conversion demo')
    page.get_by_role('button', name='Create key', exact=True).click()
    expect(page.get_by_text('test-only-demo-value')).to_be_visible()
    page.get_by_text('Done', exact=True).click()
    expect(page.get_by_text('test-only-demo-value')).to_have_count(0)
    page.set_viewport_size({'width': 375, 'height': 800})
    page.get_by_text('90d', exact=True).click()
    expect(page.locator('button[aria-label*="successful"]')).to_have_count(90)
    assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')
    with page.expect_download() as result:
        page.get_by_text('Export daily CSV').click()
    assert result.value.path().read_text().splitlines()[-1] == '2026-01-01,2,1,1'
    with page.expect_response('**/api/keys/analytics?days=90', timeout=22000):
        pass
    assert calls.count(90) >= 2
    expect(page.locator('#billing').get_by_text('Preview · ₹99')).to_be_disabled()
    billing['checkout'] = 'test'
    page.evaluate("""() => { window.Razorpay = class {
      constructor(options) { this.options = options }
      open() { this.options.handler({razorpay_order_id: this.options.order_id, razorpay_subscription_id: this.options.subscription_id}) }
    } }""")
    page.get_by_text('Refresh balance').click()
    page.get_by_text('Test · ₹99').click()
    expect(page.locator('#billing')).to_contain_text('Payment verified')
    expect(page.locator('#billing')).to_contain_text('550')
    page.get_by_text('yearly', exact=True).click()
    page.once('dialog', lambda dialog: dialog.accept())
    page.get_by_role('button', name='Subscribe', exact=True).click()
    expect(page.locator('#subscriptions')).to_contain_text('Checkout verified')
    expect(page.get_by_text('Cancel renewal', exact=True)).to_be_visible()
    for button, label in [('Use credits', '1 credit per successful output'), ('Use monthly plan', '1 monthly call')]:
        page.once('dialog', lambda dialog: dialog.accept())
        page.get_by_text(button, exact=True).click()
        expect(page.locator('#playground')).to_contain_text(label)
    assert page.locator('#playground select').first.locator('option').count() == 27
    endpoint = page.locator('#playground select').first
    for name, expected in [('pdf-info', 'info.json'), ('thumbnail', 'size=320'), ('convert-image', 'output_format=webp'),
                           ('page-numbers', 'position=bottom-center'), ('excel-to-pdf', 'input.xlsx'), ('ppt-to-pdf', 'input.pptx')]:
        endpoint.select_option(name)
        expect(page.locator('#playground pre').first).to_contain_text(expected)
    for name in ['extract-pages', 'delete-pages', 'reorder-pages']:
        endpoint.select_option(name)
        page.locator('#playground input[placeholder="3,1-2"]').fill('2,1')
        expect(page.locator('#playground pre').first).to_contain_text('pages=2,1')
    for name, expected in [('html-to-pdf', 'page_size=a4'), ('pdf-to-excel', 'result.xlsx'),
                           ('ocr-pdf', 'language=eng'), ('pdf-to-text', 'result.txt'),
                           ('resize-image', 'width=800'), ('watermark-pdf', 'text=CONFIDENTIAL')]:
        endpoint.select_option(name)
        expect(page.locator('#playground pre').first).to_contain_text(expected)
    page.locator('#playground').get_by_label('Watermark text').fill('Private draft')
    expect(page.locator('#playground pre').first).not_to_contain_text('Private draft')
    endpoint.select_option('compress')
    pdf = dict(name='private.pdf', mimeType='application/pdf', buffer=b'%PDF-test')
    page.get_by_label('Find a request by ID').fill(request_id)
    page.get_by_role('button', name='Search', exact=True).click()
    expect(page.get_by_text('HTTP 429 QUOTA_EXCEEDED', exact=False)).to_be_visible()
    page.get_by_label('Find a request by ID').fill('')
    page.get_by_text('Use the 100 KB PDF demo').click()
    expect(page.locator('#playground').get_by_label('Target KB')).to_have_value('100')
    page.get_by_text('Run request', exact=True).click()
    expect(page.get_by_text('Download result.pdf')).to_be_visible()
    expect(page.locator('#playground')).to_contain_text('Request history & headers')
    page.locator('#playground input[type=file]').set_input_files(pdf)
    page.locator('#playground').get_by_label('Target KB').fill('200')
    page.get_by_text('Run request', exact=True).click()
    with page.expect_download() as download:
        page.get_by_text('Download result.pdf').click()
    assert download.value.path().read_bytes() == b'%PDF-result'
    page.locator('#jobs summary').click()
    page.get_by_label('Webhook URL').fill('https://example.com/events')
    page.get_by_text('Save webhook', exact=True).click()
    expect(page.get_by_text('test-only-signing-secret')).to_be_visible()
    page.get_by_text('Hide secret').click()
    page.get_by_text('Send test event').click()
    expect(page.locator('#jobs')).to_contain_text('Delivered · HTTP 204')
    expect(page.locator('#jobs')).to_contain_text('webhook.test')
    page.get_by_label('Receiver name').fill('Archive')
    page.get_by_label('Receiver address').fill('https://example.com/extra')
    page.get_by_text('Add receiver', exact=True).click()
    expect(page.get_by_text('extra-signing-secret')).to_be_visible()
    page.get_by_text('Hide secret').click()
    page.get_by_label('Queue workflow').check()
    page.get_by_label('Workflow webhook').select_option('wh_demo')
    expect(page.locator('#workflows code')).to_contain_text('webhook_id=wh_demo')
    page.get_by_label('Queue workflow').uncheck()
    page.get_by_label('Run in background').check()
    page.get_by_label('Notify my configured webhook').check()
    page.get_by_text('Run request', exact=True).click()
    expect(page.locator('#jobs')).to_contain_text('job-example')
    expect(page.locator('#jobs')).to_contain_text('delivered')
    page.get_by_label('Run in background').uncheck()
    page.get_by_label('Batch conversion').check()
    page.locator('#playground input[type=file]').set_input_files([pdf, dict(pdf, name='other.pdf')])
    expect(page.locator('#playground pre').first).to_contain_text('/batches/compress')
    page.get_by_text('Run request', exact=True).click()
    page.get_by_text('View items', exact=True).click()
    expect(page.locator('#jobs')).to_contain_text('BAD_INPUT')
    for label, suffix in [('Download ZIP', '.zip'), ('CSV report', '.csv')]:
        with page.expect_download() as artifact:
            page.get_by_text(label, exact=True).click()
        assert artifact.value.suggested_filename.endswith(suffix)
    page.get_by_text('Retry failed items').click()
    expect(page.locator('#playground')).to_contain_text('retry_of=batch-example')
    assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')
    page.get_by_text('Exit retry').click()
    page.locator('#playground select').first.select_option('protect')
    page.get_by_label('PDF password').fill('test-private-value')
    for lang in ['Python', 'Node.js', 'cURL', 'PHP', 'Laravel', 'Python SDK', 'Node SDK']:
        page.locator('#playground').get_by_text(lang, exact=True).click()
        code = page.locator('#playground').inner_text()
        assert 'PDF_PASSWORD' in code and 'test-private-value' not in code
    page.locator('#playground input[type=file]').set_input_files(pdf)
    page.get_by_text('Run request', exact=True).click()
    expect(page.get_by_text('QUOTA_EXCEEDED', exact=False)).to_be_visible()
    assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')
    page.get_by_text('Create new key', exact=True).click()
    page.locator('#keys').get_by_label('Environment').select_option('sandbox')
    page.get_by_label('Key name').fill('Sandbox demo')
    page.get_by_role('button', name='Create key', exact=True).click()
    expect(page.get_by_text('test-only-sandbox-value')).to_be_visible()
    expect(page.locator('#playground')).to_contain_text('No monthly calls or credits used')
    expect(page.locator('#playground').get_by_text('Run in background')).to_have_count(0)
    page.get_by_label('Enable sandbox jobs').check()
    page.get_by_label('Run in background').check()
    expect(page.locator('#playground pre').first).to_contain_text('sandbox_jobs=true')
    page.get_by_label('Enable sandbox jobs').uncheck()
    page.get_by_text('Permissions · All operations').first.click()
    page.get_by_label('Limit this key to selected operations').check()
    page.locator('#keys').get_by_label('Merge PDFs').check()
    page.get_by_role('button', name='Save permissions').click()
    expect(page.locator('#keys')).to_contain_text('Permissions · 1 operation')
    expect(page.locator('#billing')).not_to_contain_text('Sandbox demo')
    logs = page.locator('#logs')
    logs.get_by_label('Log environment').select_option('sandbox')
    logs.get_by_text('Apply filters').click()
    expect(logs).to_contain_text('9 of 10 attempts remaining')
    logs.locator('summary').click()
    expect(logs).to_contain_text(request_id)
    with page.expect_download() as artifact:
        logs.get_by_text('Export page CSV').click()
    assert request_id in artifact.value.path().read_text()
    assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')
    def empty_keys(route):
        return route.fulfill(json=dict(success=True, usage=usage, keys=[]))

    page.route('**/api/keys', empty_keys)
    page.reload()
    page.get_by_role('button', name='Create sandbox key').click()
    expect(page.locator('#keys').get_by_label('Environment')).to_have_value('sandbox')
    page.unroute('**/api/keys', empty_keys)
    page.reload()
    page.get_by_role('button', name='Load sample PDF').click()
    expect(page.locator('#playground').get_by_label('Target KB')).to_have_value('100')
    expect(page.locator('#playground')).to_contain_text('No monthly calls or credits used')
    page.route('**/api/keys/requests?status=200', lambda route: route.fulfill(json=dict(rows=[dict(status=200)])))
    page.reload()
    expect(page.get_by_text('Ready for production', exact=True)).to_be_visible()
    page.goto(url + '/developers/', wait_until='domcontentloaded', timeout=300000)
    hero = page.locator('main > section').first
    expect(hero).to_contain_text('50 free calls', timeout=30000)
    preview('landing-mobile')
    page.locator('html').evaluate("el => el.classList.add('dark')")
    expect(page.locator('header').first).to_have_css('background-color', 'rgb(255, 255, 255)')
    page.locator('html').evaluate("el => el.classList.remove('dark')")
    page.set_viewport_size({'width': 1366, 'height': 860})
    preview('landing')
    hero.get_by_role('button', name='Python SDK', exact=True).click()
    expect(hero.locator('pre')).to_contain_text('client.compress(')
    hero.get_by_role('button', name='Node SDK', exact=True).click()
    expect(hero.locator('pre')).to_contain_text('client.compress(')
    page.set_viewport_size({'width': 375, 'height': 800})
    for title in ['Download WordPress ZIP','Download n8n JSON']:
        with page.expect_download() as artifact:
            page.get_by_text(title, exact=True).click()
        assert artifact.value.path().read_bytes() == (FRONT / 'public/integrations' / artifact.value.suggested_filename).read_bytes()
    for name, suffix in [('Python SDK', '.whl'), ('Node SDK', '.tgz')]:
        with page.expect_download() as artifact:
            page.get_by_role('link', name='Download ' + name, exact=True).click()
        path = artifact.value.suggested_filename
        assert path.endswith(suffix)
        assert artifact.value.path().read_bytes() == (FRONT / 'public/sdks' / path).read_bytes()
        page.get_by_text('See all ' + name + ' examples', exact=False).click()
        expect(page.locator('#merge pre')).to_contain_text('client.merge(')
    page.locator('#quickstart').get_by_role('button', name='PHP', exact=True).click()
    expect(page.locator('#merge pre')).to_contain_text('GuzzleHttp')
    page.locator('#endpoints').get_by_role('button', name='Laravel', exact=True).click()
    expect(page.locator('#protect pre')).to_contain_text('services.smallpdf.password')
    expect(page.locator('#quickstart pre').first).to_contain_text('SMALLPDF_API_KEY')
    page.get_by_label('Search endpoints').fill('target_kb')
    expect(page.locator('#endpoints pre')).to_have_count(2)
    assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')

    for guide, anchor in [('start', 'quickstart'), ('automation', 'workflows'), ('changelog', 'changelog'),
                          ('usage', 'quota'), ('libraries', 'sdks')]:
        page.goto(url + '/developers/docs/' + guide + '/#' + anchor, timeout=300000)
        expect(page.locator('#' + anchor)).to_be_visible()
        expect(page.locator('#endpoints')).to_have_count(0)
        assert page.evaluate('document.documentElement.scrollWidth <= innerWidth'), guide
    with page.expect_download() as php:
        page.get_by_role('link', name='Download PHP SDK', exact=True).click()
    assert php.value.path().read_bytes() == (FRONT / 'public/sdks/smallpdf-us-php-0.1.0.zip').read_bytes()
    page.get_by_text('See all Python SDK examples', exact=False).click()
    expect(page.locator('#merge pre')).to_contain_text('client.merge(', timeout=60000)
    expect(page.locator('#compress')).to_contain_text('1 prepaid credit')
    assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')

    page.goto(url + '/developers/templates/', wait_until='domcontentloaded', timeout=300000)
    page.get_by_role('button', name='certificate', exact=True).click()
    expect(page.locator('#guide pre')).to_contain_text('Alex Chen')
    assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')
    page.goto(url + '/api-pricing/', wait_until='domcontentloaded', timeout=300000)
    expect(page.get_by_label('API billing modes')).to_contain_text('Opt in per live key')
    expect(page.get_by_text('₹299', exact=True)).to_be_visible(timeout=30000)
    calculator = page.locator('#calculator')
    volume = calculator.get_by_label('Compress PDF monthly outputs')
    volume.fill('2000')
    expect(calculator).to_contain_text('₹299 / month')
    volume.fill('2001')
    expect(calculator).to_contain_text('No available monthly subscription')
    calculator.get_by_text('Reset').click()
    expect(volume).to_have_value('')
    page.get_by_text('yearly', exact=True).click()
    expect(page.get_by_text('₹2,990', exact=True)).to_be_visible()
    assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')
    page.get_by_role('link', name='Choose plan').first.click()
    page.wait_for_url('**/developers/console/?offer=2#subscriptions', timeout=90000)
    expect(page.get_by_text('Selected on pricing page')).to_be_visible(timeout=30000)
    expect(page.locator('#subscriptions')).to_contain_text('₹2,990')
    assert not page.locator('#gpt-js').count()
    page.goto(url + '/api-pricing/', wait_until='domcontentloaded')
    usd = [dict(p, currency='USD', amount=400 if p['period'] == 'monthly' else 4000) for p in offers]
    page.route('**/api/developer-plans', lambda route: route.fulfill(json=dict(
        checkout='test', currency='USD', plans=usd, monthlyCalls={'free': 50}, rates={'/compress': 1})))
    page.reload(wait_until='domcontentloaded')
    expect(page.get_by_text('International · USD · Dodo Payments')).to_be_visible()
    expect(page.get_by_text('$4', exact=True)).to_be_visible()
    page.get_by_text('yearly', exact=True).click()
    expect(page.get_by_text('$40', exact=True)).to_be_visible()
    feed = dict(status='degraded', checkedAt=1700000000000, latencyMs=23, uptime=99.95, checks=2000,
                services=dict(api='operational', database='operational', conversions='idle',
                              queue='degraded', jobs='operational', webhooks='operational'),
                hourly=[dict(at=1700000000000, latency=23)],
                daily=[dict(date=str(date(2026, 1, 1) + timedelta(days=i)), checks=0 if i == 0 else 60,
                            degraded=int(i == 29), outages=0) for i in range(30)],
                incidents=[dict(started=1699999900000, last=1700000000000, status='degraded', affected=['queue'])])
    page.route('**/api/status', lambda route: route.fulfill(json=feed) if feed else route.abort())
    page.goto(url + '/status/', wait_until='domcontentloaded', timeout=300000)
    expect(page.get_by_text('Some services are degraded')).to_be_visible(timeout=30000)
    expect(page.get_by_text('23 ms', exact=True)).to_be_visible()
    expect(page.get_by_text('Ongoing', exact=True)).to_be_visible()
    expect(page.locator('button[aria-pressed]')).to_have_count(30)
    page.get_by_role('button', name='2026-01-01 · No checks').click()
    expect(page.get_by_text('2026-01-01 · No checks', exact=True)).to_be_visible()
    assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')
    feed.clear()
    page.get_by_role('button', name='Refresh', exact=True).click()
    expect(page.get_by_text('Current status unavailable')).to_be_visible()
    expect(page.get_by_text('Ongoing', exact=True)).to_have_count(0)

    projects = []
    def team_api(route):
        if route.request.method == 'POST':
            body = route.request.post_data_json
            if body['action'] == 'projectBudget':
                assert body['target'] == 1 and body['cap'] == 123
                projects[0]['cap'] = body['cap']
                return route.fulfill(json=dict(org=1))
            assert body['action'] == 'project' and body['org'] == 1
            projects.append(dict(id=1, name=body['name'], spent=0))
            return route.fulfill(json=dict(org=1))
        team = dict(id=1, name='Studio', role='owner')
        if route.request.url.endswith('/1'):
            return route.fulfill(json=dict(team=team, period='2026-01', available=300, projects=projects,
                                          keys=[], members=[], invitations=[], events=[]))
        return route.fulfill(json=dict(teams=[team], invitations=[]))
    page.route('**/api/teams**', team_api)
    page.goto(url + '/account/teams/', wait_until='domcontentloaded', timeout=300000)
    page.get_by_label('Project name', exact=True).fill('HR portal')
    page.get_by_role('button', name='Create project', exact=True).click()
    expect(page.get_by_text('HR portal', exact=True)).to_be_visible()
    expect(page.get_by_role('button', name='Issue project key')).to_be_visible()
    page.get_by_label('Monthly project credits for HR portal').fill('123')
    page.get_by_text('Save project budget').click()
    expect(page.get_by_text('123 remaining', exact=False)).to_be_visible()
    assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')

    account = dict(id=1, name='Developer', email='dev@example.invalid', plan='free', balance=10, active=1, blocked=0, used=2)
    events = []
    def admin(route):
        path = route.request.url.split('/api/admin/')[-1].split('?')[0]
        if path == 'login':
            return route.fulfill(json=dict(token='test-admin-session'))
        if path.startswith('dash/developer'):
            assert route.request.headers.get('authorization') == 'Bearer test-admin-session'
        if path == 'dash/developer/changes':
            body = route.request.post_data_json
            assert body['expected'] == 10 and body['value'] == -2 and body['target'] == 1
            account['balance'] += body['value']
            events.append(dict(id=1, actor='operator', action='credits', user_id=1, previous=10, updated=8,
                               created_at=1700000000000, reason=body['reason']))
            return route.fulfill(json=dict(success=True))
        data = {
            'stats': dict(total={}),
            'users': dict(users=[], pagination=dict(page=1, totalPages=1, total=0)),
            'activity': dict(logs=[], pagination=dict(page=1, totalPages=1, total=0)),
            'dash/overview': dict(alerts=dict(critical=0, warning=0)),
            'dash/developer/customers': dict(rows=[account]),
            'dash/developer/customers/1': dict(user=account, period='2026-01', used=2, quota=50, ledger=[],
                wallet=dict(balance=account['balance'], available=account['balance'], held=0),
                keys=[dict(id=1, name='Demo', key_prefix='sk_live_demo', blocked=0, revoked=0)]),
            'dash/developer/audit': dict(rows=events),
            'dash/developer/plans': dict(rows=offers, history=[], mode='test'),
            'dash/developer/packs': dict(rows=[dict(id='small', amount=9900, credits=500)]),
            'dash/developer/performance': dict(rows=[dict(endpoint='/merge', ms=3600000, peak=100, bytes=300, failures=1, runs=90000)], days=7, rss=5000000, queue={}),
            'dash/developer/payments': dict(rows=[], environment='test',
                products=[dict(currency='INR',pack='starter',orders=2,buyers=1,gross=2000,refunds=100,net=1900)],
                subscriptions=[dict(currency='INR',active=2,ending=0,mrr=59800)],
                trend=[dict(currency='INR',month='2026-01',orders=1,buyers=1,net=9000,recurring=0)], totals=dict(gross=9900, refunds=900, net=9000, paid=1)),
            'dash/developer/review': dict(rows=[]),
        }
        return route.fulfill(json=data.get(path, {}))

    page.route('**/api/admin/**', admin)
    page.add_init_script("localStorage.setItem('adminTab','developer')")
    page.goto(url + '/admin/', wait_until='domcontentloaded', timeout=300000)
    page.get_by_placeholder('Enter username').fill('operator')
    page.get_by_placeholder('Enter password').fill('test-only')
    page.get_by_role('button', name='Login', exact=True).click()
    page.get_by_role('button', name='Manage', exact=True).click()
    page.get_by_text('Adjust credits', exact=True).click()
    page.get_by_role('spinbutton').fill('-2')
    expect(page.get_by_text('Confirm change')).to_be_disabled()
    page.get_by_label('Reason for audit log').fill('Correction for ticket 42')
    page.get_by_text('Confirm change').click()
    expect(page.get_by_text('Saved · Adjust credits', exact=False)).to_be_visible()
    assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')
    for tab, expected in [('Audit log', 'Correction for ticket 42'), ('Revenue & payments', 'Monthly revenue · UTC'),
                          ('Pack prices', '₹99'), ('Usage review', 'No matching records.'),
                          ('Subscription plans', 'No plan revisions yet.')]:
        page.get_by_role('button', name=tab, exact=True).click()
        expect(page.get_by_text(expected, exact=True)).to_be_visible()
        if tab == 'Revenue & payments':
            expect(page.get_by_text('INR · starter')).to_be_visible()

    page.get_by_role('button', name='Performance & costs', exact=True).click()
    page.get_by_label('USD per occupied worker hour').fill('0.25')
    expect(page.get_by_text('Estimate $0.25000')).to_be_visible()


if __name__ == '__main__':
    (FRONT / '.next-browser').mkdir(exist_ok=True)
    with TemporaryDirectory() as tmp, TemporaryDirectory(dir=FRONT / '.next-browser', prefix='dashboard-') as build:
        os.environ['DASHBOARD_TEST_DIR'] = Path(build).name
        Conversions.d = Path(tmp)
        Conversions.base = 'http://localhost:5011'
        try:
            site = frontend()
            with sync_playwright() as pw:
                channel = None if Path(pw.chromium.executable_path).exists() else 'chrome'
                with pw.chromium.launch(channel=channel) as browser:
                    check(browser.new_page(), site)
            print('Dashboard browser checks passed')
        except Exception:
            print((Path(tmp) / 'next.log').read_text(errors='replace')[-1200:])
            raise
        finally:
            Conversions.doClassCleanups()
