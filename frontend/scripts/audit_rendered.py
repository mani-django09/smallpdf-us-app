"""Inspect the production export for visible missing keys and repeated English copy."""
from pathlib import Path
from concurrent.futures import ThreadPoolExecutor
from collections import defaultdict, Counter
import re, html, json, os
root=Path(__file__).resolve().parents[1]
build=root/'.next-browser'/os.environ['DASHBOARD_TEST_DIR']
pages=build/'server/pages'
langs={p.name for p in (root/'messages').iterdir() if p.is_dir()}
blocks=re.compile(r'<(script|svg|style|noscript)\b[^>]*>[\s\S]*?</\1>')
tag=re.compile(r'<[^>]+>')
def read(f):
 s=f.read_text(encoding='utf8')
 h=s.partition('<body')[2]
 loc=f.relative_to(pages).with_suffix('').parts[0]
 if not re.search(r'<html[^>]* lang="'+loc+'"',s) or ('dir="rtl"' in s[:500]) != (loc=='ar'):
  raise ValueError('Wrong document locale: '+str(f))
 if not h or '__NEXT_DATA__' not in s or 'name="viewport"' not in s:
  raise ValueError('Incomplete HTML: '+str(f))
 return {' '.join(html.unescape(x).split()) for x in tag.split(blocks.sub('',h)) if x.strip()}
data={}
files=[f for f in pages.rglob('*.html') if f.relative_to(pages).with_suffix('').parts[0] in langs]
if not files:
 raise RuntimeError('No localized HTML in '+str(pages))
with ThreadPoolExecutor(max_workers=8) as pool:
 for f,texts in zip(files,pool.map(read,files)):
  path=f.relative_to(pages).with_suffix('').as_posix().split('/')
  data[path[0],'/'.join(path[1:])]=texts
print('Languages',Counter(lang for lang,path in data))
routes={path for lang,path in data if lang=='en'}
missing=[(lang,path) for lang in langs for path in routes if (lang,path) not in data]
print('Missing localized paths',len(missing),missing[:8])
if missing:
 raise ValueError('Localized HTML missing')
for (lang,path),texts in data.items():
 if path.startswith('developers/docs/') and lang!='en':
  expected=json.loads((root/'lib'/'pageCopy'/(lang+'.json')).read_text(encoding='utf8'))['developers']
  for title in ['Getting started','Automation','SDKs & integrations','Billing, limits & errors','API reference','Changelog']:
   if title in texts and expected[title] != title:
    print('Review guide heading',lang,path,title)
issues=defaultdict(list)
leaks=defaultdict(set)
for (loc,path),texts in data.items():
 for t in texts:
  if re.fullmatch(r'(?:common|nav|auth|footer|homepage|pricing|download|account|planNote|limits|[a-zA-Z]+(?:Pdf|Png|Jpg|Word|Ppt|Excel|Image|Preview|Download))\.[\w.]+',t) or '▁' in t or '�' in t or re.search(r'\{\{?\w+\}\}?',t):issues[path].append((loc,t[:100]))
  if loc!='en' and t in data.get(('en',path),set()) and len(re.findall('[a-zA-Z]{2,}',t))>=4 and not re.search('https?://|日本語|www[.]|[.]pdf|Google Docs|SmallPDF.us [|]',t): leaks[path,t].add(loc)
print('HTML',len(data),'issues',len(issues),'English',len(leaks))
print([(p,len(items),items[:2]) for p,items in issues.items()][:32])
print(Counter(k for k,t in leaks).most_common(28))
(build.parent/(build.name+'-translation-audit.json')).write_text(json.dumps(dict(issues=issues,shared=[(p,t,sorted(l)) for (p,t),l in sorted(leaks.items())]),ensure_ascii=False,indent=2),encoding='utf8')
