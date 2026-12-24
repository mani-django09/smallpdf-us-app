// lib/i18nLoader.js
// Build-time (server-only) translation loader — used from getStaticProps.
// Loads ONLY the current page's own namespace(s) for ONLY the current locale,
// instead of lib/i18n.js's old approach of bundling every tool's translations
// for all 8 locales into every page's client JS.
//
// common.json's top-level keys (nav, footer, layout, account, seo, download,
// common) are spread into every page's messages automatically, since Layout.js
// (rendered on every page) depends on them.

const fs = require('fs')
const { pageLabels } = require('./pageLabels.cjs')
const path = require('path')

const MESSAGES_DIR = path.join(process.cwd(), 'messages')

function readJSON(locale, file) {
  const p = path.join(MESSAGES_DIR, locale, file)
  if (!fs.existsSync(p)) return {}
  try {
    return JSON.parse(fs.readFileSync(p, 'utf8'))
  } catch {
    return {}
  }
}

// Fill any key a locale does not have yet with the English text, so a missing
// or half-finished translation shows English instead of a raw "ns.key" string
// (t() has no fallback of its own). Arrays are taken whole from the locale
// when it has them, otherwise from English.
function withEnglishFallback(base, own) {
  if (own === undefined || own === null) return base
  if (Array.isArray(base) || Array.isArray(own)) return Array.isArray(own) ? own : base
  if (base && typeof base === 'object' && own && typeof own === 'object') {
    const out = { ...base }
    for (const k of Object.keys(own)) out[k] = withEnglishFallback(base[k], own[k])
    return out
  }
  return own
}

function loadJSON(locale, file) {
  const own = readJSON(locale, file)
  if (locale === 'en') return own
  return withEnglishFallback(readJSON('en', file), own)
}

// Maps a namespace key (as referenced in t("xxx.yyy")) to the JSON file that
// contains it, and — for the handful of namespaces that are really a
// sub-object of a bigger file — which sub-key to pull out.
const NAMESPACE_SOURCES = {
  homepage: 'homepage.json',
  pdfToJpg: 'pdf-to-jpg.json',
  jpgToPdf: 'jpg-to-pdf.json',
  pdfToWord: 'pdf-to-word.json',
  pdfToWordPreview: { file: 'pdf-to-word.json', sub: 'preview' },
  pdfToWordDownload: { file: 'pdf-to-word.json', sub: 'download' },
  wordToPdf: 'word-to-pdf.json',
  compressPdf: 'compress-pdf.json',
  mergePdf: 'merge-pdf.json',
  splitPdf: 'split-pdf.json',
  pdfToExcel: 'pdf-to-excel.json',
  excelToPdf: 'excel-to-pdf.json',
  pngToPdf: 'png-to-pdf.json',
  pdfToPng: 'pdf-to-png.json',
  pdfToPpt: 'pdf-to-ppt.json',
  pptToPdf: 'ppt-to-pdf.json',
  pptToPdfPreview: { file: 'ppt-to-pdf.json', sub: 'preview' },
  pptToPdfDownload: { file: 'ppt-to-pdf.json', sub: 'download' },
  pngToWebp: 'png-to-webp.json',
  pngToWebpPreview: { file: 'png-to-webp.json', sub: 'preview' },
  pngToWebpDownload: { file: 'png-to-webp.json', sub: 'download' },
  heicToJpg: 'heic-to-jpg.json',
  heicToPng: 'heic-to-png.json',
  compressImage: 'compress-image.json',
  compressImage50kb: 'compress-image-to-50kb.json',
  compressImage100kb: 'compress-image-to-100kb.json',
  compressImage20kb: 'compress-image-to-20kb.json',
  webpToPng: 'webp-to-png.json',
  unlockPdf: 'unlock-pdf.json',
  pdfToText: 'pdf-to-text.json',
  organizePdf: 'organize-pdf.json',
  addPageNumbers: 'add-page-numbers.json',
  rotatePdf: 'rotate-pdf.json',
  redactPdf: 'redact-pdf.json',
  watermark: 'add-watermark-pdf.json',
  signPdf: 'sign-pdf.json',
  editPdf: 'edit-pdf.json',
  protectPdf: 'protect-pdf.json',
  ocrPdf: 'ocr-pdf.json',
  about: { file: 'static-pages.json', sub: 'about' },
  contact: { file: 'static-pages.json', sub: 'contact' },
  privacy: { file: 'static-pages.json', sub: 'privacy' },
  terms: { file: 'static-pages.json', sub: 'terms' },
  refund: { file: 'static-pages.json', sub: 'refund' },
  pricing: 'pricing.json',
  auth: 'auth.json',
  developers: 'developers.json',
  // NOTE: account, nav, seo, footer, layout, download, common, navDesc are
  // NOT listed here on purpose — they're common.json's own top-level keys,
  // already spread into every page's messages below. Listing them here would
  // incorrectly overwrite that spread key with the wrong shape.
}

/**
 * Build the exact `messages[locale]` shape lib/i18n.js used to build
 * statically, but scoped to only the namespaces this page actually needs.
 *
 * @param {string} locale
 * @param {string[]} namespaces - extra namespace keys beyond common.json's own
 */
function getPageMessages(locale, namespaces = [], developer = false, section = namespaces[0]) {
  const loc = locale || 'en'
  const common = loadJSON(loc, 'common.json')
  const result = { ...common }

  for (const ns of namespaces) {
    const src = NAMESPACE_SOURCES[ns]
    if (!src) continue
    if (typeof src === 'string') {
      result[ns] = loadJSON(loc, src)
    } else {
      const data = loadJSON(loc, src.file)
      result[ns] = data[src.sub] || {}
    }
  }

  if (loc === 'ko') {
    result.koLabels = { ...require('./koLabels.json') }
    if (developer) Object.assign(result.koLabels, require('./koDeveloper.json'))
  }
  if (loc === 'nl') {
    result.nlLabels = { ...require('./nlLabels.json') }
    if (developer) Object.assign(result.nlLabels, require('./nlDeveloper.json'))
  }
  if (loc === 'zh-cn') {
    result['zh-cnLabels'] = { ...require('./zh-cnLabels.json') }
    if (developer) Object.assign(result['zh-cnLabels'], require('./zh-cnDeveloper.json'))
  }
  if (loc === 'zh-tw') {
    result['zh-twLabels'] = { ...require('./zh-twLabels.json') }
    if (developer) Object.assign(result['zh-twLabels'], require('./zh-twDeveloper.json'))
  }
  if (loc === 'ko' || loc === 'nl' || loc === 'zh-tw' || loc === 'zh-cn') {
    const labelKey = loc + 'Labels'
    const source = NAMESPACE_SOURCES[namespaces[0]]
    const entry = typeof developer === 'string' ? developer
      : namespaces[0] === 'homepage' ? 'index'
      : typeof source === 'string' ? source.replace(/\.json$/, '') : null
    result[labelKey] = pageLabels(loc, result[labelKey], entry)
  }
  // Load only the current route's UI text. Keep existing localized labels
  // when present, including Korean error messages and Dutch form feedback.
  const group = ['developers/home', 'developers/templates'].includes(developer)
    ? developer : developer === 'api-pricing' ? developer : section
  if (loc !== 'en' && ['admin', 'auth', 'pricing', 'status', 'extension-privacy', 'developers',
    'developers/home', 'developers/templates', 'api-pricing'].includes(group)) {
    const entries = require('./pageCopy/' + loc + '.json')[group]
    const labelKey = loc + 'Labels'
    if (!result[labelKey]) result.pageCopy = entries
    else {
      const labels = { ...result[labelKey] }
      for (const [key, text] of Object.entries(entries)) {
        if (!labels[key] || labels[key] === key) labels[key] = text
      }
      result[labelKey] = labels
    }
  }
  applyRetentionCopy(result)
  return result
}

// Keep tool FAQs (including their structured data) and short badges aligned
// with the same translated retention policy used by the upload and result UI.
const retentionFields = {
  compressPdf: ['feature3Desc faq5Answer', 'feature3Title preview.autoDelete download.securePrivateDesc'],
  mergePdf: ['feature4Desc faq4Answer download.privacyDesc', 'preview.autoDelete download.secureDesc ctaSubtitle'],
  splitPdf: ['feature6Desc faq5Answer downloadPrivacyNote', 'previewBenefit4 ctaSubtitle'],
  pdfToWord: ['feature3Desc faq3Answer download.autoDeleteNotice', 'preview.feat2 download.security4'],
  pdfToWordPreview: ['', 'feat2'],
  pdfToWordDownload: ['autoDeleteNotice', 'security4'],
  jpgToPdf: ['index.feature3Desc index.faq6A index.aboutP4 download.feat3Desc', 'download.autoDelete download.security2'],
  pngToPdf: ['feature3Desc downloadSecureDesc', 'previewAutoDelete'],
  pdfToJpg: ['feature4Desc faq5Answer'],
  pdfToPng: ['feature3Desc faq4Answer downloadSecureDesc', 'previewAutoDelete downloadFilesExpire ctaSubtext'],
  compressImage20kb: ['feature4Desc', 'feature4Title'],
  compressImage50kb: ['feature4Desc', 'feature4Title'],
  compressImage100kb: ['feature4Desc', 'feature4Title'],
  compressImage: ['feature4Desc faq5A downloadFeature3Desc', 'previewBenefit4 ctaSubtitle'],
  excelToPdf: ['feature4Desc faq5Answer', 'feature4Title uploadSupport'],
  wordToPdf: ['feature3Desc faq3A download.feat3Desc', 'maxSizeNote ctaSubtitle download.trust1'],
  pdfToExcel: ['faq5Answer privacy3', 'ctaSubtitle previewSecurity2'],
  pdfToPpt: ['feature5Desc dlFeature3Desc', 'ctaNote security4'],
  pptToPdf: ['feature5Desc faq3Answer', 'ctaNote security2 fileExpiryTitle'],
  unlockPdf: ['feature6Desc faq2Answer previewInfoSecureDesc downloadFeature3Desc', 'previewAutoDeleteLabel downloadHintSingle'],
  ocrPdf: ['', 'upload.filesDeleted preview.autoDeleted download.autoDeleted'],
  editPdf: ['feature3Desc faq4A', 'preview.benefitAutoDelete'],
  redactPdf: ['feature2Desc faq4A', 'preview.benefitAutoDelete'],
  protectPdf: ['feature4Desc faq3A', 'preview.benefitAutoDelete'],
  rotatePdf: ['feature4Desc faq4A', 'preview.benefitAutoDelete'],
  pngToWebp: ['feature4Desc', 'autoDeleteInHour autoDeletedInHour'],
  webpToPng: ['feature3Desc faq4A', 'featuresSubtitle downloadExpiryTitle'],
  heicToJpg: ['feature3Desc faq4A', 'downloadExpiryTitle'],
  heicToPng: ['feature3Desc faq4A', 'downloadExpiryTitle'],
  homepage: ['', 'sections.pill3 sections.deleted sections.sec2t'],
  auth: ['', 'login.fact2 signup.fact2'],
  about: ['valuesPrivacyDesc trustCards.1.desc', 'trustCards.1.title archDeleteVal archPill missionChecks.1'],
  privacy: ['securityList.3'],
  terms: ['s3Storage', 'highlight2'],
}

function applyRetentionCopy(messages) {
  const policy = messages.limits.privacy
  const hours = messages.account.files
  const duration = 'Starter ' + hours.hours24 + ' · Pro / Agency / Enterprise ' + hours.hours48
  const full = policy.banner + ' ' + policy.saved.replace('{duration}', duration)
  policy.details = full
  for (const [name, [details, badges]] of Object.entries(retentionFields)) {
    if (!messages[name]) continue
    for (const [fields, text] of [[details, full], [badges, policy.inline]]) {
      if (!fields) continue
      for (const key of fields.split(' ')) {
        const path = key.split('.')
        const last = path.pop()
        const parent = path.reduce((obj, part) => obj?.[part], messages[name])
        if (typeof parent?.[last] === 'string') parent[last] = text
      }
    }
  }
}

module.exports = { getPageMessages }
