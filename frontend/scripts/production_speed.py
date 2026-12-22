"""Measure a local Next production build with cold Chromium contexts."""
import json, os, sys, time, socket, subprocess, re
from pathlib import Path
from playwright.sync_api import sync_playwright
here=Path(__file__).resolve().parents[1]
base='http://127.0.0.1:3297'
bootstrap="""() => {
 window.__perf={cls:0,lcp:0,long:0};
 for(const type of ['largest-contentful-paint','layout-shift','longtask']){
  new PerformanceObserver(list=>{for(const e of list.getEntries()){
   if(type==='layout-shift'&&!e.hadRecentInput)window.__perf.cls+=e.value;
   if(type==='largest-contentful-paint')window.__perf.lcp=e.startTime;
   if(type==='longtask')window.__perf.long+=Math.max(0,e.duration-50);
  }}).observe({type,buffered:true})
 }
}"""
def visit(browser,path,mobile,slow=False):
    width,height=(390,844) if mobile else (1440,900)
    with browser.new_context(viewport=dict(width=width,height=height),is_mobile=mobile,has_touch=mobile,device_scale_factor=2 if mobile else 1,service_workers='block') as context:
        page=context.new_page()
        cdp=context.new_cdp_session(page)
        cdp.send('Network.enable')
        cdp.send('Network.setCacheDisabled',dict(cacheDisabled=True))
        if slow:
            cdp.send('Emulation.setCPUThrottlingRate',dict(rate=4 if mobile else 1))
            cdp.send('Network.emulateNetworkConditions',dict(offline=False,latency=100 if mobile else 25,downloadThroughput=(2 if mobile else 10)*125000,uploadThroughput=125000))
        errors=[]
        page.on('pageerror',lambda e:errors.append(str(e)[:140]))
        page.on('response',lambda r:errors.append(str(r.status)+' '+r.url) if r.status>=400 and r.url.startswith(base+'/_next/') else None)
        page.route('**/*',lambda r:r.continue_() if r.request.url.startswith(base+'/') else r.abort())
        page.add_init_script('('+bootstrap+')()')
        response=page.goto(base+path,wait_until='load',timeout=90000)
        page.wait_for_function('() => window.next?.router?.isReady',timeout=25000)
        page.wait_for_timeout(1600 if slow else 550)
        data=page.evaluate("""()=>{let n=performance.getEntriesByType('navigation')[0],rs=performance.getEntriesByType('resource');return {...window.__perf,ttfb:n.responseStart,load:n.loadEventEnd,fcp:performance.getEntriesByName('first-contentful-paint')[0]?.startTime,overflow:document.documentElement.scrollWidth-innerWidth,bytes:n.transferSize+rs.reduce((a,e)=>a+e.transferSize,0),resources:rs.filter(e=>e.transferSize).length,h1:document.querySelector('h1')?.innerText,lang:document.documentElement.lang}}""")
        data.update(path=path,mobile=mobile,slow=slow,status=response.status,errors=errors)
        return data
def main():
    out=here/'.next-browser'/(os.environ['DASHBOARD_TEST_DIR']+'-'+sys.argv[1]+'.jsonl')
    port=3297
    with socket.socket() as s:s.bind(('127.0.0.1',port))
    proc=subprocess.Popen(['node','node_modules/next/dist/bin/next','start','-H','127.0.0.1','-p',str(port)],cwd=here)
    try:
        with sync_playwright() as pw, pw.chromium.launch(channel='msedge') as browser, out.open('w',encoding='utf8') as f:
            for _ in range(150):
                if proc.poll() is not None: raise RuntimeError('Next server exited')
                try:
                    with socket.create_connection(('127.0.0.1',port),timeout=1):break
                except OSError:time.sleep(.2)
            tools=sorted({p.parent.name for p in (here/'pages').glob('*/download.js')} | {p.stem for p in (here/'pages').glob('compress-image-to-*kb.js')})
            for slow in [True,False]:
                if not slow and sys.argv[1] in ('before', 'repeat'):continue
                paths=['/','/nl/merge-pdf/','/hi/ocr-pdf/','/compress-pdf/'] if slow else ['/']+['/'+t+'/' for t in tools]
                for run in range(3 if slow else 1):
                    for path in paths:
                        for mobile in [True,False]:
                            d=visit(browser,path,mobile,slow)
                            print(json.dumps(d,ensure_ascii=False),file=f,flush=True)
                            print(path,mobile,d['status'],round(d['lcp']),round(d['cls'],3),d['overflow'],d['errors'][:1],flush=True)
    finally:
        proc.terminate()
        proc.wait(timeout=20)
if __name__=='__main__':main()
