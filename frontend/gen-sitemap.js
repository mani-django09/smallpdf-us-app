const fs = require('fs')
const path = require('path')

const SITE_URL = 'https://smallpdf.us'
const today = new Date().toISOString().split('T')[0]

const TOOLS = [
  { en: 'sign-pdf', hi: 'sign-pdf', de: 'sign-pdf', es: 'sign-pdf', fr: 'sign-pdf', it: 'sign-pdf', pt: 'sign-pdf', id: 'sign-pdf', ja: 'sign-pdf', vi: 'sign-pdf', ar: 'sign-pdf', tr: 'sign-pdf', ru: 'sign-pdf', pl: 'sign-pdf' },
  { en: 'compress-pdf',   de: 'pdf-komprimieren',    fr: 'compresser-pdf',    es: 'comprimir-pdf',     it: 'comprimi-pdf',       id: 'kompres-pdf',     pt: 'comprimir-pdf', vi: 'nen-pdf', hi: 'compress-pdf', ar: 'compress-pdf', tr: 'compress-pdf', ru: 'compress-pdf', pl: 'kompresuj-pdf'    },
  { en: 'merge-pdf',      de: 'pdf-zusammenfuegen',  fr: 'fusionner-pdf',     es: 'combinar-pdf',      it: 'unisci-pdf',         id: 'gabung-pdf',      pt: 'unir-pdf', vi: 'gop-pdf', hi: 'merge-pdf', ar: 'merge-pdf', tr: 'merge-pdf', ru: 'merge-pdf', pl: 'polacz-pdf'         },
  { en: 'split-pdf',      de: 'pdf-teilen',          fr: 'diviser-pdf',       es: 'dividir-pdf',       it: 'dividi-pdf',         id: 'pisah-pdf',       pt: 'dividir-pdf', vi: 'tach-pdf', hi: 'split-pdf', ar: 'split-pdf', tr: 'split-pdf', ru: 'split-pdf', pl: 'podziel-pdf'      },
  { en: 'unlock-pdf',     de: 'pdf-entsperren',      fr: 'deverrouiller-pdf', es: 'desbloquear-pdf',   it: 'sblocca-pdf',        id: 'buka-kunci-pdf',  pt: 'desbloquear-pdf', vi: 'mo-khoa-pdf', hi: 'unlock-pdf', ar: 'unlock-pdf', tr: 'unlock-pdf', ru: 'unlock-pdf', pl: 'odblokuj-pdf'  },
  { en: 'rotate-pdf',     de: 'pdf-drehen',          fr: 'pivoter-pdf',       es: 'rotar-pdf',         it: 'ruota-pdf',          id: 'putar-pdf',       pt: 'girar-pdf', vi: 'xoay-pdf', hi: 'rotate-pdf', ar: 'rotate-pdf', tr: 'rotate-pdf', ru: 'rotate-pdf', pl: 'obroc-pdf'        },
  { en: 'organize-pdf',     de: 'pdf-organisieren',          fr: 'organiser-pdf',       es: 'organizar-pdf',         it: 'organizza-pdf',          id: 'atur-pdf',       pt: 'organizar-pdf', vi: 'sap-xep-pdf', hi: 'organize-pdf', ar: 'organize-pdf', tr: 'organize-pdf', ru: 'organize-pdf', pl: 'uporzadkuj-pdf'        },
  { en: 'add-page-numbers',     de: 'add-page-numbers',          fr: 'add-page-numbers',       es: 'add-page-numbers',         it: 'add-page-numbers',          id: 'add-page-numbers',       pt: 'add-page-numbers', vi: 'add-page-numbers', hi: 'add-page-numbers', ar: 'add-page-numbers', tr: 'add-page-numbers', ru: 'add-page-numbers', pl: 'add-page-numbers'        },
  { en: 'add-watermark-pdf',     de: 'add-watermark-pdf',          fr: 'add-watermark-pdf',       es: 'add-watermark-pdf',         it: 'add-watermark-pdf',          id: 'add-watermark-pdf',       pt: 'add-watermark-pdf', vi: 'add-watermark-pdf', hi: 'add-watermark-pdf', ar: 'add-watermark-pdf', tr: 'add-watermark-pdf', ru: 'add-watermark-pdf', pl: 'add-watermark-pdf'        },
  { en: 'pdf-to-text',     de: 'pdf-to-text',          fr: 'pdf-to-text',       es: 'pdf-to-text',         it: 'pdf-to-text',          id: 'pdf-to-text',       pt: 'pdf-to-text', vi: 'pdf-to-text', hi: 'pdf-to-text', ar: 'pdf-to-text', tr: 'pdf-to-text', ru: 'pdf-to-text', pl: 'pdf-to-text'        },
  { en: 'protect-pdf',    de: 'pdf-schuetzen',       fr: 'proteger-pdf',      es: 'proteger-pdf',      it: 'proteggi-pdf',       id: 'lindungi-pdf',    pt: 'proteger-pdf', vi: 'bao-ve-pdf', hi: 'protect-pdf', ar: 'protect-pdf', tr: 'protect-pdf', ru: 'protect-pdf', pl: 'zabezpiecz-pdf'     },
  { en: 'redact-pdf',     de: 'pdf-schwaerzen',      fr: 'caviarder-pdf',    es: 'censurar-pdf',      it: 'oscura-pdf',         id: 'sensor-pdf',      pt: 'tarjar-pdf', vi: 'che-noi-dung-pdf', hi: 'redact-pdf', ar: 'redact-pdf', tr: 'redact-pdf', ru: 'redact-pdf', pl: 'zaczernij-pdf'       },
  { en: 'pdf-to-word',    de: 'pdf-in-word',         fr: 'pdf-en-word',       es: 'pdf-a-word',        it: 'pdf-in-word',        id: 'pdf-ke-word',     pt: 'pdf-para-word', vi: 'pdf-sang-word', hi: 'pdf-to-word', ar: 'pdf-to-word', tr: 'pdf-to-word', ru: 'pdf-to-word', pl: 'pdf-na-word'    },
  { en: 'word-to-pdf',    de: 'word-in-pdf',         fr: 'word-en-pdf',       es: 'word-a-pdf',        it: 'word-in-pdf',        id: 'word-ke-pdf',     pt: 'word-para-pdf', vi: 'word-sang-pdf', hi: 'word-to-pdf', ar: 'word-to-pdf', tr: 'word-to-pdf', ru: 'word-to-pdf', pl: 'word-na-pdf'    },
  { en: 'pdf-to-jpg',     de: 'pdf-in-jpg',          fr: 'pdf-en-jpg',        es: 'pdf-a-jpg',         it: 'pdf-in-jpg',         id: 'pdf-ke-jpg',      pt: 'pdf-para-jpg', vi: 'pdf-sang-jpg', hi: 'pdf-to-jpg', ar: 'pdf-to-jpg', tr: 'pdf-to-jpg', ru: 'pdf-to-jpg', pl: 'pdf-na-jpg'     },
  { en: 'jpg-to-pdf',     de: 'jpg-in-pdf',          fr: 'jpg-en-pdf',        es: 'jpg-a-pdf',         it: 'jpg-in-pdf',         id: 'jpg-ke-pdf',      pt: 'jpg-para-pdf', vi: 'jpg-sang-pdf', hi: 'jpg-to-pdf', ar: 'jpg-to-pdf', tr: 'jpg-to-pdf', ru: 'jpg-to-pdf', pl: 'jpg-na-pdf'     },
  { en: 'pdf-to-png',     de: 'pdf-in-png',          fr: 'pdf-en-png',        es: 'pdf-a-png',         it: 'pdf-in-png',         id: 'pdf-ke-png',      pt: 'pdf-para-png', vi: 'pdf-sang-png', hi: 'pdf-to-png', ar: 'pdf-to-png', tr: 'pdf-to-png', ru: 'pdf-to-png', pl: 'pdf-na-png'     },
  { en: 'png-to-pdf',     de: 'png-in-pdf',          fr: 'png-en-pdf',        es: 'png-a-pdf',         it: 'png-in-pdf',         id: 'png-ke-pdf',      pt: 'png-para-pdf', vi: 'png-sang-pdf', hi: 'png-to-pdf', ar: 'png-to-pdf', tr: 'png-to-pdf', ru: 'png-to-pdf', pl: 'png-na-pdf'     },
  { en: 'pdf-to-ppt',     de: 'pdf-in-ppt',          fr: 'pdf-en-ppt',        es: 'pdf-a-ppt',         it: 'pdf-in-ppt',         id: 'pdf-ke-ppt',      pt: 'pdf-para-ppt', vi: 'pdf-sang-ppt', hi: 'pdf-to-ppt', ar: 'pdf-to-ppt', tr: 'pdf-to-ppt', ru: 'pdf-to-ppt', pl: 'pdf-na-ppt'     },
  { en: 'ppt-to-pdf',     de: 'ppt-in-pdf',          fr: 'ppt-en-pdf',        es: 'ppt-a-pdf',         it: 'ppt-in-pdf',         id: 'ppt-ke-pdf',      pt: 'ppt-para-pdf', vi: 'ppt-sang-pdf', hi: 'ppt-to-pdf', ar: 'ppt-to-pdf', tr: 'ppt-to-pdf', ru: 'ppt-to-pdf', pl: 'ppt-na-pdf'     },
  { en: 'pdf-to-excel',   de: 'pdf-in-excel',        fr: 'pdf-en-excel',      es: 'pdf-a-excel',       it: 'pdf-in-excel',       id: 'pdf-ke-excel',    pt: 'pdf-para-excel', vi: 'pdf-sang-excel', hi: 'pdf-to-excel', ar: 'pdf-to-excel', tr: 'pdf-to-excel', ru: 'pdf-to-excel', pl: 'pdf-na-excel'   },
  { en: 'excel-to-pdf',   de: 'excel-in-pdf',        fr: 'excel-en-pdf',      es: 'excel-a-pdf',       it: 'excel-in-pdf',       id: 'excel-ke-pdf',    pt: 'excel-para-pdf', vi: 'excel-sang-pdf', hi: 'excel-to-pdf', ar: 'excel-to-pdf', tr: 'excel-to-pdf', ru: 'excel-to-pdf', pl: 'excel-na-pdf'   },
  { en: 'webp-to-png',    de: 'webp-in-png',         fr: 'webp-en-png',       es: 'webp-a-png',        it: 'webp-in-png',        id: 'webp-ke-png',     pt: 'webp-para-png', vi: 'webp-sang-png', hi: 'webp-to-png', ar: 'webp-to-png', tr: 'webp-to-png', ru: 'webp-to-png', pl: 'webp-na-png'    },
  { en: 'png-to-webp',    de: 'png-in-webp',         fr: 'png-en-webp',       es: 'png-a-webp',        it: 'png-in-webp',        id: 'png-ke-webp',     pt: 'png-para-webp', vi: 'png-sang-webp', hi: 'png-to-webp', ar: 'png-to-webp', tr: 'png-to-webp', ru: 'png-to-webp', pl: 'png-na-webp'    },
  { en: 'heic-to-jpg',    de: 'heic-zu-jpg',         fr: 'heic-en-jpg',       es: 'heic-a-jpg',        it: 'heic-in-jpg',        id: 'heic-ke-jpg',     pt: 'heic-para-jpg', vi: 'heic-sang-jpg', hi: 'heic-to-jpg', ar: 'heic-to-jpg', tr: 'heic-to-jpg', ru: 'heic-to-jpg', pl: 'heic-na-jpg'    },
  { en: 'heic-to-png',    de: 'heic-zu-png',         fr: 'heic-en-png',       es: 'heic-a-png',        it: 'heic-in-png',        id: 'heic-ke-png',     pt: 'heic-para-png', vi: 'heic-sang-png', hi: 'heic-to-png', ar: 'heic-to-png', tr: 'heic-to-png', ru: 'heic-to-png', pl: 'heic-na-png'    },
  { en: 'compress-image', de: 'bild-komprimieren',   fr: 'compresser-image',  es: 'comprimir-imagen',  it: 'comprimi-immagine',  id: 'kompres-gambar',  pt: 'comprimir-imagem', vi: 'nen-anh', hi: 'compress-image', ar: 'compress-image', tr: 'compress-image', ru: 'compress-image', pl: 'kompresuj-obraz' },
  { en: 'ocr-pdf',        de: 'ocr-pdf',             fr: 'ocr-pdf',           es: 'ocr-pdf',           it: 'ocr-pdf',            id: 'ocr-pdf',         pt: 'ocr-pdf', vi: 'ocr-pdf', hi: 'ocr-pdf', ar: 'ocr-pdf', tr: 'ocr-pdf', ru: 'ocr-pdf', pl: 'ocr-pdf'          },
  { en: 'edit-pdf',       de: 'pdf-bearbeiten',      fr: 'modifier-pdf',     es: 'editar-pdf',        it: 'modifica-pdf',       id: 'edit-pdf',        pt: 'editar-pdf', vi: 'chinh-sua-pdf', hi: 'edit-pdf', ar: 'edit-pdf', tr: 'edit-pdf', ru: 'edit-pdf', pl: 'edytuj-pdf'       },
]

// ── Static (non-tool) pages ─────────────────────────────────────────────────
const STATIC_PAGES = [
  { en: 'pricing',    priority: '0.8', changefreq: 'weekly',  de: 'pricing',            fr: 'pricing',        es: 'pricing',          it: 'pricing',         id: 'pricing',        pt: 'pricing', vi: 'pricing', hi: 'pricing', ar: 'pricing', tr: 'pricing', ru: 'pricing', pl: 'pricing'        },
  { en: 'about',       priority: '0.5', changefreq: 'monthly', de: 'ueber-uns',          fr: 'a-propos',       es: 'sobre-nosotros',   it: 'chi-siamo',       id: 'tentang-kami',   pt: 'sobre-nos', vi: 'gioi-thieu', hi: 'about', ar: 'about', tr: 'about', ru: 'about', pl: 'o-nas'      },
  { en: 'contact',     priority: '0.5', changefreq: 'monthly', de: 'kontakt',            fr: 'contact',        es: 'contacto',         it: 'contatti',        id: 'kontak',         pt: 'contato', vi: 'lien-he', hi: 'contact', ar: 'contact', tr: 'contact', ru: 'contact', pl: 'kontakt'        },
  { en: 'privacy',     priority: '0.3', changefreq: 'yearly',  de: 'datenschutz',        fr: 'confidentialite',es: 'privacidad',       it: 'privacy',         id: 'privasi',        pt: 'privacidade', vi: 'quyen-rieng-tu', hi: 'privacy', ar: 'privacy', tr: 'privacy', ru: 'privacy', pl: 'polityka-prywatnosci'    },
  { en: 'terms',       priority: '0.3', changefreq: 'yearly',  de: 'nutzungsbedingungen',fr: 'conditions',     es: 'terminos',         it: 'termini',         id: 'syarat',         pt: 'termos', vi: 'dieu-khoan', hi: 'terms', ar: 'terms', tr: 'terms', ru: 'terms', pl: 'regulamin'         },
  { en: 'refund',      priority: '0.3', changefreq: 'yearly',  de: 'refund',             fr: 'refund',         es: 'refund',           it: 'refund',          id: 'refund',         pt: 'refund', vi: 'refund', hi: 'refund', ar: 'refund', tr: 'refund', ru: 'refund', pl: 'refund'         },
  { en: 'compress-image-to-50kb', priority: '0.6', changefreq: 'monthly', de: 'bild-auf-50kb-komprimieren', fr: 'compresser-image-a-50ko', es: 'comprimir-imagen-a-50kb', it: 'comprimi-immagine-a-50kb', id: 'kompres-gambar-ke-50kb', pt: 'comprimir-imagem-para-50kb', vi: 'nen-anh-xuong-50kb', hi: 'compress-image-to-50kb', ar: 'compress-image-to-50kb', tr: 'compress-image-to-50kb', ru: 'compress-image-to-50kb', pl: 'kompresuj-obraz-do-50kb' },
  { en: 'compress-image-to-100kb', priority: '0.6', changefreq: 'monthly', de: 'bild-auf-100kb-komprimieren', fr: 'compresser-image-a-100ko', es: 'comprimir-imagen-a-100kb', it: 'comprimi-immagine-a-100kb', id: 'kompres-gambar-ke-100kb', pt: 'comprimir-imagem-para-100kb', vi: 'nen-anh-xuong-100kb', hi: 'compress-image-to-100kb', ar: 'compress-image-to-100kb', tr: 'compress-image-to-100kb', ru: 'compress-image-to-100kb', pl: 'kompresuj-obraz-do-100kb' },
  { en: 'compress-image-to-20kb', priority: '0.6', changefreq: 'monthly', de: 'bild-auf-20kb-komprimieren', fr: 'compresser-image-a-20ko', es: 'comprimir-imagen-a-20kb', it: 'comprimi-immagine-a-20kb', id: 'kompres-gambar-ke-20kb', pt: 'comprimir-imagem-para-20kb', vi: 'nen-anh-xuong-20kb', hi: 'compress-image-to-20kb', ar: 'compress-image-to-20kb', tr: 'compress-image-to-20kb', ru: 'compress-image-to-20kb', pl: 'kompresuj-obraz-do-20kb' },
]

// ── Drift guard ─────────────────────────────────────────────────────────────
// The slug tables above duplicate lib/route-translations.js, which is what the
// app actually routes on. When the two drift apart the sitemap advertises URLs
// that 308-redirect — Google reports them as "Page with redirect" and wastes
// crawl budget. (That happened: rotate-pdf/protect-pdf shipped 12 stale URLs.)
// Rather than silently emitting bad URLs, fail the build loudly.
function assertSlugsMatchRouteTranslations() {
  const src = fs.readFileSync(__dirname + '/lib/route-translations.js', 'utf8')
  const table = /export const routeTranslations = \{([\s\S]*?)\n\}/.exec(src)
  if (!table) {
    throw new Error('gen-sitemap: could not parse routeTranslations — refusing to emit a possibly-wrong sitemap')
  }
  const routes = {}
  for (const row of table[1].split('\n')) {
    const m = /'([^']+)':\s*\{([^}]*)\}/.exec(row)
    if (!m) continue
    const entry = {}
    for (const p of m[2].matchAll(/(\w+):\s*'([^']+)'/g)) entry[p[1]] = p[2]
    routes[m[1]] = entry
  }
  const locales = ['de', 'fr', 'es', 'it', 'id', 'pt', 'vi', 'hi', 'ar', 'tr', 'ru', 'pl', 'ko', 'nl', 'zh-tw', 'zh-cn']
  const problems = []
  for (const row of [...TOOLS, ...STATIC_PAGES]) {
    const actual = routes[row.en]
    if (!actual) continue // not every static page is in the routing table
    for (const loc of locales) {
      if (row[loc] && actual[loc] && row[loc] !== actual[loc]) {
        problems.push(`  ${row.en} [${loc}]: sitemap='${row[loc]}' but app routes to '${actual[loc]}'`)
      }
    }
  }
  if (problems.length) {
    throw new Error(
      `gen-sitemap: ${problems.length} slug(s) disagree with lib/route-translations.js.\n` +
      problems.join('\n') +
      `\nFix the table in gen-sitemap.js so the sitemap only lists canonical, non-redirecting URLs.`
    )
  }
}

assertSlugsMatchRouteTranslations()

function hreflangBlock(tool) {
  const en = `${SITE_URL}/${tool.en}/`
  const ja = `${SITE_URL}/ja/${tool.en}/`
  return [
    `<xhtml:link rel="alternate" hreflang="x-default" href="${en}"/>`,
    `<xhtml:link rel="alternate" hreflang="en" href="${en}"/>`,
    `<xhtml:link rel="alternate" hreflang="ja" href="${ja}"/>`,
    `<xhtml:link rel="alternate" hreflang="de" href="${SITE_URL}/de/${tool.de}/"/>`,
    `<xhtml:link rel="alternate" hreflang="fr" href="${SITE_URL}/fr/${tool.fr}/"/>`,
    `<xhtml:link rel="alternate" hreflang="es" href="${SITE_URL}/es/${tool.es}/"/>`,
    `<xhtml:link rel="alternate" hreflang="it" href="${SITE_URL}/it/${tool.it}/"/>`,
    `<xhtml:link rel="alternate" hreflang="id" href="${SITE_URL}/id/${tool.id}/"/>`,
    `<xhtml:link rel="alternate" hreflang="pt" href="${SITE_URL}/pt/${tool.pt}/"/>`,
    `<xhtml:link rel="alternate" hreflang="vi" href="${SITE_URL}/vi/${tool.vi}/"/>`,
    `<xhtml:link rel="alternate" hreflang="hi" href="${SITE_URL}/hi/${tool.hi}/"/>`,
    `<xhtml:link rel="alternate" hreflang="ar" href="${SITE_URL}/ar/${tool.ar}/"/>`,
    `<xhtml:link rel="alternate" hreflang="tr" href="${SITE_URL}/tr/${tool.tr}/"/>`,
    `<xhtml:link rel="alternate" hreflang="ru" href="${SITE_URL}/ru/${tool.ru}/"/>`,
    `<xhtml:link rel="alternate" hreflang="pl" href="${SITE_URL}/pl/${tool.pl}/"/>`,
    `<xhtml:link rel="alternate" hreflang="ko" href="${SITE_URL}/ko/${tool.en}/"/>`,
    `<xhtml:link rel="alternate" hreflang="nl" href="${SITE_URL}/nl/${tool.en}/"/>`,
    `<xhtml:link rel="alternate" hreflang="zh-TW" href="${SITE_URL}/zh-tw/${tool.en}/"/>`,
    `<xhtml:link rel="alternate" hreflang="zh-CN" href="${SITE_URL}/zh-cn/${tool.en}/"/>`,
  ].join('')
}

// ── Honest <lastmod> ────────────────────────────────────────────────────────
// This used to stamp every URL with the build date, so all ~480 URLs "changed"
// on every deploy. Google notices lastmod never matches real changes and stops
// using it to schedule crawls. Now each URL's lastmod moves only when the files
// that make up that page (its page source + its locale's message JSON) change.
// The hash -> date memory lives outside the release dirs so it survives
// blue/green deploys.
const crypto = require('crypto')
const STATE_FILE = process.env.SITEMAP_LASTMOD_FILE ||
  (fs.existsSync('/var/www/smallpdf.us') ? '/var/www/smallpdf.us/sitemap-lastmod.json'
                                         : path.join(__dirname, '.sitemap-lastmod.json'))
let lastmodState = {}
try { lastmodState = JSON.parse(fs.readFileSync(STATE_FILE, 'utf8')) } catch {}
const firstRun = Object.keys(lastmodState).length === 0

function pageInputs(enSlug, locale) {
  const msgLoc = locale === 'en' ? 'en' : locale
  const candidates = [
    `pages/${enSlug}/index.js`, `pages/${enSlug}.js`,
    `messages/${msgLoc}/${enSlug}.json`,
  ]
  if (!fs.existsSync(path.join(__dirname, `messages/${msgLoc}/${enSlug}.json`))) {
    candidates.push(`messages/${msgLoc}/static-pages.json`)
  }
  return candidates.map((f) => path.join(__dirname, f)).filter((f) => fs.existsSync(f))
}

function lastmodFor(url, files) {
  const h = crypto.createHash('sha1')
  let newest = 0
  for (const f of files) {
    h.update(fs.readFileSync(f))
    newest = Math.max(newest, fs.statSync(f).mtimeMs)
  }
  const hash = h.digest('hex')
  const prev = lastmodState[url]
  if (prev && prev.hash === hash) return prev.lastmod
  // First run: seed from file mtimes instead of marking everything "today".
  const date = (firstRun && newest) ? new Date(newest).toISOString().slice(0, 10) : today
  lastmodState[url] = { hash, lastmod: date }
  return date
}

// One sitemap file per language, so Search Console shows indexing per locale.
const buckets = {}
function urlEntry(loc, priority, changefreq, hreflang, files, bucket) {
  const mod = files ? lastmodFor(loc, files) : today
  const entry = `<url><loc>${loc}</loc><lastmod>${mod}</lastmod><changefreq>${changefreq}</changefreq><priority>${priority}</priority>${hreflang}</url>\n`
  if (bucket) (buckets[bucket] = buckets[bucket] || []).push(entry)
  return entry
}

let xml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">
`

for (const row of [...TOOLS, ...STATIC_PAGES]) {
  const hreflang = hreflangBlock(row)
  const pr = row.priority || '0.9'
  const cf = row.changefreq || 'weekly'
  xml += urlEntry(`${SITE_URL}/${row.en}/`,    pr, cf, hreflang, pageInputs(row.en, 'en'), 'en')
  xml += urlEntry(`${SITE_URL}/ja/${row.en}/`, pr, cf, hreflang, pageInputs(row.en, 'ja'), 'ja')
  for (const loc of ['de','fr','es','it','id','pt','vi','hi','ar','tr', 'ru', 'pl', 'ko', 'nl', 'zh-tw', 'zh-cn']) {
    xml += urlEntry(`${SITE_URL}/${loc}/${(['ko', 'nl', 'zh-tw', 'zh-cn'].includes(loc) ? row.en : row[loc])}/`, pr, cf, hreflang, pageInputs(row.en, loc), loc)
  }
}

// Homepages — English + all locale homepages, as one hreflang cluster.
// (Previously only "/" was listed, with no alternates, although every page's
// hreflang points at /ja/, /de/, … — those roots were missing from the sitemap.)
const HOME_LOCALES = ['ja', 'de', 'fr', 'es', 'it', 'id', 'pt', 'vi', 'hi', 'ar', 'tr', 'ru', 'pl', 'ko', 'nl', 'zh-tw', 'zh-cn']
const homeHreflang = [
  `<xhtml:link rel="alternate" hreflang="x-default" href="${SITE_URL}/"/>`,
  `<xhtml:link rel="alternate" hreflang="en" href="${SITE_URL}/"/>`,
  ...HOME_LOCALES.map((l) => `<xhtml:link rel="alternate" hreflang="${l === 'zh-tw' ? 'zh-TW' : l === 'zh-cn' ? 'zh-CN' : l}" href="${SITE_URL}/${l}/"/>`),
].join('')
const homeInputs = (l) => ['pages/index.js', `messages/${l}/common.json`]
  .map((f) => path.join(__dirname, f)).filter((f) => fs.existsSync(f))
xml += urlEntry(`${SITE_URL}/`, '1.0', 'daily', homeHreflang, homeInputs('en'), 'en')
for (const l of HOME_LOCALES) xml += urlEntry(`${SITE_URL}/${l}/`, '1.0', 'daily', homeHreflang, homeInputs(l), l)

// Prefer the local service on the deployment host. Standalone builds can
// use the public API. Only replace the index after reading every page.
async function publishedPosts() {
  const origins = [...new Set([process.env.BLOG_API_URL, 'http://127.0.0.1:5011', process.env.NEXT_PUBLIC_API_URL, SITE_URL].filter(Boolean))]
  for (const origin of origins) {
    try {
      const posts = []
      for (let page = 1; ; page++) {
        const url = new URL('/api/blog/posts', origin)
        url.search = new URLSearchParams({ limit: 100, page })
        const res = await fetch(url, { signal: AbortSignal.timeout(10000) })
        if (!res.ok) throw Error('HTTP ' + res.status)
        const data = await res.json()
        if (!data.success || !Array.isArray(data.posts)) throw Error('Invalid posts')
        posts.push(...data.posts)
        if (!(page < data.pagination?.totalPages)) return posts
      }
    } catch { /* try the next configured service */ }
  }
  const prior = path.join(__dirname, 'public', 'sitemap-en.xml')
  if (fs.existsSync(prior)) {
    const entries = fs.readFileSync(prior, 'utf8').matchAll(/<loc>https:\/\/smallpdf\.us\/blog\/([^/<>]+)\/<\/loc>\s*<lastmod>([0-9-]+)<\/lastmod>/g)
    const cached = Array.from(entries, ([, slug, updatedAt]) => ({ slug: decodeURIComponent(slug), updatedAt }))
    if (cached.length) {
      console.warn('gen-sitemap: using previous published post URLs (API offline)')
      return cached
    }
  }
  throw Error('Blog API unavailable and no previous posts found')
}

async function blogEntries() {
  let out = ''
  let newestPost = null
  try {
    const posts = await publishedPosts()
    for (const p of posts) {
      if (!p.slug) continue
      const mod = String(p.updatedAt || p.updated_at || p.createdAt || p.created_at || today).slice(0, 10)
      if (!newestPost || mod > newestPost) newestPost = mod
      const entry = `<url><loc>${SITE_URL}/blog/${encodeURIComponent(p.slug)}/</loc><lastmod>${mod}</lastmod><changefreq>monthly</changefreq><priority>0.6</priority></url>
`
      out += entry
      ;(buckets.en = buckets.en || []).push(entry)
    }
    console.log(`gen-sitemap: ${posts.length} blog post(s)`)
  } catch (e) {
    console.warn('gen-sitemap: blog posts skipped —', e.message)
  }
  // The blog index changes when a post is added, not on every deploy.
  const indexEntry = `<url><loc>${SITE_URL}/blog/</loc><lastmod>${newestPost || today}</lastmod><changefreq>weekly</changefreq><priority>0.6</priority></url>
`
  ;(buckets.en = buckets.en || []).push(indexEntry)
  return indexEntry + out
}

;(async () => {
  xml += await blogEntries()
  xml += `</urlset>`
  // Write next to this script: with the blue/green deploy the build runs in a
  // release directory, so a hard-coded path updated the wrong copy.
  const pub = path.join(__dirname, 'public')
  // sitemap-0.xml (everything) stays for anyone who submitted it directly.
  fs.writeFileSync(path.join(pub, 'sitemap-0.xml'), xml)

  const head = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">
`
  const index = []
  for (const [lang, entries] of Object.entries(buckets)) {
    fs.writeFileSync(path.join(pub, `sitemap-${lang}.xml`), head + entries.join('') + '</urlset>')
    const newest = entries.map((e) => /<lastmod>([^<]+)/.exec(e)[1]).sort().pop()
    index.push(`<sitemap><loc>${SITE_URL}/sitemap-${lang}.xml</loc><lastmod>${newest}</lastmod></sitemap>`)
  }
  fs.writeFileSync(path.join(pub, 'sitemap.xml'),
    `<?xml version="1.0" encoding="UTF-8"?>
<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${index.join('\n')}
</sitemapindex>
`)
  try { fs.writeFileSync(STATE_FILE, JSON.stringify(lastmodState, null, 1)) }
  catch (e) { console.warn('gen-sitemap: could not save lastmod state —', e.message) }
  console.log(`Sitemap written: ${(xml.match(/<loc>/g) || []).length} URLs in ${index.length} language files`)
})()
