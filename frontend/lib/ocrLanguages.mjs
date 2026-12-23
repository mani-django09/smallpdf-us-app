export const ocrLanguages = {
  en: ['eng', 'English'], nl: ['nld', 'Nederlands'], hi: ['hin', 'हिंदी'], ja: ['jpn', '日本語'], ko: ['kor', '한국어'],
  es: ['spa', 'Español'], fr: ['fra', 'Français'], de: ['deu', 'Deutsch'], it: ['ita', 'Italiano'],
  pt: ['por', 'Português'], id: ['ind', 'Bahasa Indonesia'], vi: ['vie', 'Tiếng Việt'],
  ar: ['ara', 'العربية'], tr: ['tur', 'Türkçe'], ru: ['rus', 'Русский'], pl: ['pol', 'Polski'],
  'zh-cn': ['chi_sim', '简体中文'],
  'zh-tw': ['chi_tra', '繁體中文'],
}
export const languageOptions = Object.values(ocrLanguages).map(([code, name]) =>
  [code, code === 'eng' ? name : name + ' + English'])
export const defaultOcrLanguage = locale => ocrLanguages[locale]?.[0] || 'eng'

export function ocrError(t, code) {
  switch (code) {
    case 'DAILY_LIMIT_REACHED': return t('limits.daily.title') + ' · ' + t('ocrDaily', { n: 1 })
    case 'FILE_TOO_LARGE':
    case 'PAGE_LIMIT_EXCEEDED': return t('ocrPdf.preview.freePlanDesc')
    case 'PASSWORD_PROTECTED': return t('ocrLocked')
    case 'INVALID_PDF': return t('ocrInvalid')
    case 'UNSUPPORTED_LANGUAGE':
    case 'OCR_MODEL_UNAVAILABLE': return t('ocrUnavailable')
    default: return t('batchRun.invalid')
  }
}
