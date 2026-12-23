// lib/i18n.js
// Client-side translation hook. Previously this file statically imported every
// tool's translations for all 8 locales (256 imports, ~3.5MB raw JSON) into
// every single page's JS bundle — regardless of which page or language was
// being viewed. That's now loaded per-page, per-locale at build time via
// getStaticProps + lib/i18nLoader.js, and handed to this hook through React
// context. The t("namespace.key") call signature is unchanged, so page code
// didn't need to change — only the data source did.

import { createContext, useContext, useCallback } from 'react'
import { useRouter } from 'next/router'

const TranslationsContext = createContext({})

export function TranslationsProvider({ messages, children }) {
  return (
    <TranslationsContext.Provider value={messages || {}}>
      {children}
    </TranslationsContext.Provider>
  )
}

/**
 * Translate a dot-separated key, with optional interpolation.
 *
 * Usage:
 *   t("unlockPdf.downloadCardTitle")
 *   t("unlockPdf.downloadCardSubtitle", { count: 3, plural: "s" })
 *
 * All {placeholder} tokens in the resolved string are replaced with the
 * matching value from `params`. Uses replaceAll so a key like
 * "PDF{plural} desbloqueado{plural}" works correctly.
 */
export function useTranslations() {
  const router = useRouter()
  const { locale = 'en' } = router
  const messages = useContext(TranslationsContext)

  const t = useCallback((key, params) => {
    const keys = key.split('.')
    let value = messages

    for (const k of keys) {
      value = value?.[k]
    }

    if (value === undefined || value === null) return key
    if (typeof value !== 'string') return key

    if (params) {
      return Object.entries(params).reduce(
        (str, [k, v]) => str.replaceAll(`{${k}}`, v ?? ''),
        value
      )
    }

    return value
  }, [messages])

  return { t, locale }
}

// Only translate known interface copy. Never transform API payloads or input values.
const errorPatterns = require('./koErrorPatterns.json').map(([parts, translation]) => {
  const escaped = parts.map(part => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
  return [new RegExp('^' + escaped.join('(.{1,255}?)') + '$'), translation]
})

export function useKoreanCopy() {
  const { koLabels, nlLabels, 'zh-twLabels': zhLabels, 'zh-cnLabels': cnLabels, pageCopy } = useContext(TranslationsContext)
  const labels = koLabels || nlLabels || zhLabels || cnLabels || pageCopy
  return useCallback((value, fallback) => {
    if (!labels || typeof value !== 'string') return value
    const key = value.trim().replace(/\s+/g, ' ')
    if (!Object.prototype.hasOwnProperty.call(labels, key)) {
      // Remote services can send arbitrary new error prose. Only use a generic
      // localized message at explicit error boundaries, never for user data.
      if (fallback && key && (zhLabels || cnLabels) && !/\p{Script=Han}/u.test(key)) {
        const limit = key.match(/^Free plan supports up to 2 pages\. Your PDF has (\d+) pages\./)
        if (cnLabels) {
          if (limit) return '免费套餐最多可处理 2 页。这份 PDF 有 ' + limit[1] + ' 页，请减少页数或升级套餐。'
          return labels[fallback] || '操作失败，请重试。'
        }
        if (limit) return '免費方案最多可處理 2 頁。這份 PDF 有 ' + limit[1] + ' 頁，請減少頁數或升級方案。'
        return labels[fallback] || '無法完成操作，請再試一次。'
      }
      if (fallback && key && koLabels) {
        for (const [pattern, translation] of errorPatterns) {
          const match = pattern.exec(value.trim())
          if (match) return translation.replace(/\{(\d+)\}/g, (_, i) => match[Number(i) + 1])
        }
        if (!/[가-힣]/.test(key)) return labels[fallback] || value
      }
      return value
    }
    return value.replace(value.trim(), () => labels[key])
  }, [labels, koLabels, zhLabels, cnLabels])
}

// Compatibility helper for the one page (developers.js) that previously read
// a whole namespace object directly instead of going through t("ns.key").
export function useNamespaceMessages(namespace) {
  const messages = useContext(TranslationsContext)
  return messages?.[namespace] ?? {}
}
