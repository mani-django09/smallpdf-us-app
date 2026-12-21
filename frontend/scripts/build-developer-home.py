"""Export the standalone developer portal using the shared React pages."""
import os
import re
from pathlib import Path
import subprocess
from tempfile import mkdtemp
from shutil import copyfile

front = Path(__file__).resolve().parents[1]
parent = front / '.next-browser'
parent.mkdir(exist_ok=True)
stage = Path(mkdtemp(dir=parent, prefix='portal-'))
print(stage, flush=True)

def write(name, text):
    path = stage / name
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(text, encoding='utf-8')

def read(name):
    return (front/name).read_text(encoding='utf-8-sig')

def portal(text):
    for old,new in [('/developers/docs/', '/docs/'), ('/developers/console/', '/console/'),
                    ('/developers/templates','/templates'),('/account/api','/console'),('/api-pricing','/pricing')]:
        text = text.replace(old,new)
    text = text.replace('href="/developers"', 'href="/docs/"')
    return re.sub(r',?\s*revalidate:\s*86400,?', '', text)

for pattern in ('public/demos/*.pdf','public/sdks/*','public/integrations/*','public/logo.png',
                'messages/en/common.json','messages/en/auth.json','messages/en/developers.json',
                'styles/globals.css','postcss.config.js','tailwind.config.js'):
    for path in front.glob(pattern):
        target = stage/path.relative_to(front)
        target.parent.mkdir(parents=True,exist_ok=True)
        copyfile(path,target)
for pattern in ('components/Api*.js*','components/GoogleSignIn.js','components/DeveloperSetup.js','context/AuthContext.js',
                'lib/playground.js','lib/getApiUrl.js','lib/developerGuides.js','lib/apiProduct.mjs',
                'lib/i18n.js','lib/i18nLoader.js','lib/funnel.js','lib/safeRedirect.js','hooks/useDeveloperPlans.js'):
    for path in front.glob(pattern):
        write(path.relative_to(front),portal(read(path)))
write('package.json','{"private":true}')
write('next.config.js',"module.exports={output:'export',trailingSlash:true,experimental:{cpus:2}}")
write('pages/_app.js', """
import '../styles/globals.css'
import Head from 'next/head'
import {useRouter} from 'next/router'
import {AuthProvider} from '../context/AuthContext'
import {TranslationsProvider} from '../lib/i18n'
export default function App({Component,pageProps}) {
  const {asPath} = useRouter()
  const path = asPath.split(/[?#]/)[0].replace(/\\/$/,'') + '/'
  return <TranslationsProvider messages={pageProps.messages}><AuthProvider>
    <Head><link rel="canonical" href={'https://developers.smallpdf.us'+path}/></Head>
    <Component {...pageProps}/>
  </AuthProvider></TranslationsProvider>
}
""")
write('components/SEOHead.js',"""
import Head from 'next/head'
export default function SEOHead({title,description}) {
  return <Head><title>{title}</title><meta name="description" content={description}/></Head>
}
""")
write('components/Layout.js',"""
import Head from 'next/head'
import DeveloperShell from './DeveloperShell'
export default function Layout({title,children}) {
  return <DeveloperShell><Head><title>{title}</title></Head>{children}</DeveloperShell>
}
""")
shell = portal(read('components/DeveloperShell.js'))
shell = shell.replace("['/developers', 'Overview']", "['/', 'Overview']").replace('href="/docs/" className="flex items-center','href="/" className="flex items-center')
shell = shell.replace("'/docs/start', 'Docs'", "'/docs/', 'Docs'").replace('PDF tools ↗','API home').replace('SmallPDF.us tools','Developer home')
shell = shell.replace("dashboard ? '/account' : '/console/'","dashboard ? '/account/teams' : '/console/'").replace("dashboard ? 'Account'", "dashboard ? 'Teams'")
shell = shell.replace('const { user }','const { user, logout }').replace('<button aria-label="Navigation"', '''{user && <button className="text-xs font-semibold" onClick={logout}>Sign out</button>}
          <button aria-label="Navigation"''')
write('components/DeveloperShell.js',shell)
home = portal(read('pages/developers/home.js')).replace("from '../../","from '../")
home = home.replace("const site = 'https://smallpdf.us'","const site = ''").replace("docs + 'start/'","docs")
home = home.replace("site + '/developers/'","docs").replace('<a href={site}>PDF tools ↗</a>','<a href={consoleUrl}>Console →</a>')
home = home.replace('      <link rel="canonical" href="https://developers.smallpdf.us/"/>','')
write('pages/index.js',home)
write('pages/pricing.js',portal(read('pages/api-pricing.js')))
write('pages/status.js',portal(read('pages/status.js')))
write('pages/templates.js',portal(read('pages/developers/templates.js')).replace("from '../../","from '../"))
write('pages/console.js',portal(read('pages/account/api.js')).replace('from "../../','from "../').replace("from '../../","from '../"))
write('pages/account/teams.js',portal(read('pages/account/teams.js')))
for path in (front/'pages/auth').glob('*.js'):
    auth = portal(read(path)).replace('href="/terms"', 'href="https://smallpdf.us/terms/" target="_blank" rel="noopener"').replace('href="/privacy"', 'href="https://smallpdf.us/privacy/" target="_blank" rel="noopener"')
    auth = auth.replace('safeRedirect(router.query.redirect)', "safeRedirect(router.query.redirect, '/console/')")
    write('pages/auth/'+path.name,auth)
docs = portal(read('pages/developers.js')).replace("BASE + '/openapi.json'", "'/api/v1/openapi.json'")
write('components/Documentation.js',re.sub(r'^import .*i18nLoader.*$', '', docs.split('export async function getStaticProps')[0], flags=re.M))
guide = portal(read('pages/developers/docs/[guide].js')).replace("from '../../developers'","from '../../components/Documentation'").replace("from '../../../lib/","from '../../lib/").replace("fallback: 'blocking'","fallback: false")
write('pages/docs/[guide].js',guide)
write('pages/docs/index.js',"""
import Developers from '../../components/Documentation'
import {getPageMessages} from '../../lib/i18nLoader'
export default function Docs(){return <Developers guide="start"/>}
export function getStaticProps(){return {props:{messages:getPageMessages('en',['developers'])}}}
""")
origin = 'https://developers.smallpdf.us'
env = dict(os.environ, NEXT_TELEMETRY_DISABLED='1', NEXT_PUBLIC_API_URL=origin, NEXT_PUBLIC_SITE_URL=origin)
for line in (front/'.env.production').read_text().splitlines():
    if line.startswith('NEXT_PUBLIC_GOOGLE_CLIENT_ID='):
        env['NEXT_PUBLIC_GOOGLE_CLIENT_ID'] = line.split('=',1)[1].strip().strip('"')
subprocess.run(['node',str(front/'node_modules/next/dist/bin/next'),'build'],cwd=stage,env=env,check=True)
out = stage/'out'
for page in ('','docs','docs/reference','pricing','console','auth/login','account/teams','templates','status'):
    assert (out/page/'index.html').is_file(),page
subprocess.run(['tar','-czf',str(stage/'portal.tgz'),'-C',str(out),'.'],check=True)
