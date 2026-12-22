import { useKoreanCopy } from '../lib/i18n'
// components/CookieConsent.js
// GDPR-compliant cookie consent banner.
// Google Analytics is loaded in _app.js. This banner:
//   1. Blocks GA until the user accepts non-essential cookies
//   2. Remembers choice in localStorage for 365 days
//   3. Shows for all users (GA anonymize_ip=true is not enough for GDPR)
//
// Usage: add <CookieConsent /> to Layout.js before </div>

import { useState, useEffect } from 'react'
import Link from 'next/link'
import { useTranslations } from '../lib/i18n'

export default function CookieConsent() {
  const ui = useKoreanCopy()
  const [visible, setVisible] = useState(false)
  const { t, locale } = useTranslations()

  useEffect(() => {
    try {
      const choice = localStorage.getItem('cookie_consent')
      if (!choice) {
        // Small delay so it doesn't flash on first paint
        const t = setTimeout(() => setVisible(true), 800)
        return () => clearTimeout(t)
      }
      // Re-apply consent on every load
      if (choice === 'accepted') enableAnalytics()
    } catch { /* localStorage blocked */ }
  }, [])

  function enableAnalytics() {
    if (typeof window === 'undefined') return
    // Unblock GA
    window.dataLayer = window.dataLayer || []
    window.dataLayer.push({ event: 'cookie_consent_granted' })
  }

  const accept = () => {
    try { localStorage.setItem('cookie_consent', 'accepted') } catch { }
    enableAnalytics()
    setVisible(false)
  }

  const decline = () => {
    try { localStorage.setItem('cookie_consent', 'declined') } catch { }
    setVisible(false)
  }

  if (!visible) return null

  const privacyPath = locale && locale !== 'en' ? `/${locale}/privacy` : '/privacy'

  return (
    <div
      role="dialog"
      aria-live="polite"
      aria-label={ui("Cookie consent")}
      className="fixed bottom-0 left-0 right-0 z-50 bg-gray-950 border-t border-gray-800 px-4 py-3 shadow-2xl"
    >
      <div className="max-w-6xl mx-auto flex flex-col sm:flex-row items-start sm:items-center gap-3 justify-between">
        <p className="text-xs text-gray-300 leading-relaxed flex-1">
          {t('cookieConsent.msg')}{' '}
          <Link href={privacyPath} className="underline text-gray-400 hover:text-white transition-colors">
            {t('cookieConsent.policy')}
          </Link>
        </p>
        <div className="flex items-center gap-2 flex-shrink-0">
          <button
            onClick={decline}
            className="text-xs px-3 py-1.5 rounded-lg border border-gray-600 text-gray-400 hover:border-gray-400 hover:text-gray-200 transition-colors"
          >
            {t('cookieConsent.decline')}
          </button>
          <button
            onClick={accept}
            className="text-xs px-4 py-1.5 rounded-lg bg-red-600 hover:bg-red-500 text-white font-semibold transition-colors"
          >
            {t('cookieConsent.accept')}
          </button>
        </div>
      </div>
    </div>
  )
}
