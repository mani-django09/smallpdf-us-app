import PendingUploadNotice from '../components/PendingUploadNotice'
import DownloadGuard from '../components/DownloadGuard'
import { useEffect } from 'react'
import Head from 'next/head'
import { useRouter } from 'next/router'
import { sweepStash } from '../lib/fileStash'
import { pageview } from '../lib/analytics'
import { afterInteraction } from '../lib/afterInteraction'
import { isApiPage } from '../lib/apiProduct.mjs'
import { getApiUrl } from '../lib/getApiUrl'
import ThemeProvider from '../components/ThemeProvider'
import ClarityLoader from '../components/ClarityLoader'
import OutOfPageAds from '../components/OutOfPageAds'
import { AuthProvider } from '../context/AuthContext'
import { TranslationsProvider } from '../lib/i18n'
import '../styles/globals.css'
import '../styles/rtl.css'

const GPT_SRC = 'https://securepubads.g.doubleclick.net/tag/js/gpt.js'

// Download pages open with a full page load (lib/fullPageNav.js), so the "wait for the first
// interaction" delay below would start again there and leave the ad boxes empty for up to 10 s.
// They are noindex result pages, so ads load right away instead.
const isDownloadPage = (pathname) => pathname.endsWith('/download')

function MyApp({ Component, pageProps }) {
  const router = useRouter()
  const adFree = isApiPage(router.pathname) || router.pathname.startsWith('/admin')

  // IndexedDB survives tab closure. Clean old originals on return, even if
  // the visitor never starts another compression.
  useEffect(() => {
    const clean = () => { if (!document.hidden) sweepStash() }
    clean()
    const timer = setInterval(clean, 60_000)
    document.addEventListener('visibilitychange', clean)
    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', clean)
    }
  }, [])

  // ── Google Ad Manager (AdX): load GPT once. The header banner (components/HeaderAd.js) defines
  // its own slot through the googletag.cmd queue; the out-of-page Interstitial + sticky bottom
  // Anchor come from components/OutOfPageAds.js. gpt.js is ~1 s of main-thread work, so it is fetched after the page
  // has loaded and the browser is idle (max ~2.5 s) instead of right after hydration.
  useEffect(() => {
    if (adFree) return
    if (typeof window === 'undefined' || window.__gptInit) return
    let cancelled = false
    let started = false

    window.googletag = window.googletag || { cmd: [] }
    const loadGpt = () => {
      if (cancelled) return
      started = true
      window.__gptInit = true
      if (document.getElementById('gpt-js')) return
      const s = document.createElement('script')
      s.id = 'gpt-js'
      s.async = true
      s.src = GPT_SRC
      document.head.appendChild(s)
    }
    // 2026-12-09: gpt.js + its impl were ~1.4 s of main-thread work on mobile (Total Blocking Time
    // 830 ms, red in PageSpeed). Load on the first scroll/tap/key, or after 10 s for visitors who never interact.
    // Download pages don't wait (see isDownloadPage).
    const cancel = isDownloadPage(router.pathname) ? loadGpt() : afterInteraction(loadGpt)

    window.googletag.cmd.push(function () {
      if (cancelled && !started) return
      const pubads = window.googletag.pubads()
      pubads.collapseEmptyDivs()
      pubads.setTargeting('site', 'smallpdfus')
      pubads.setTargeting('lang', document.documentElement.lang || 'en')
      window.googletag.enableServices()
    })
    return () => { cancelled = true; cancel?.() }
  }, [adFree, router.pathname])

  // ── Google Analytics (gtag). The queue (dataLayer + gtag stub + config) is set up immediately so no
  // event or pageview is lost; only the ~0.9 s gtag.js download/execute waits for the first interaction
  // (or 10 s). It used to be a next/script lazyOnload tag, which still ran inside the measured load window.
  useEffect(() => {
    if (typeof window === 'undefined') return
    if (!window.__gaInit) {
      window.__gaInit = true
      window.dataLayer = window.dataLayer || []
      window.gtag = function () { window.dataLayer.push(arguments) }
      window.gtag('js', new Date())
      window.gtag('config', 'G-603K8BH9MK', {
        page_path: window.location.pathname,
        anonymize_ip: true,
        cookie_flags: 'SameSite=None;Secure',
      })
    }
    return afterInteraction(() => {
      if (document.getElementById('ga-js')) return
      const s = document.createElement('script')
      s.id = 'ga-js'
      s.async = true
      s.src = 'https://www.googletagmanager.com/gtag/js?id=G-603K8BH9MK'
      document.head.appendChild(s)
    })
  }, [])

  // ── Traffic source beacon: once per browser tab session, tell the server where this visit came
  // from (document.referrer + utm_* in the landing URL). Powers the admin 'Traffic sources' tab.
  useEffect(() => {
    try {
      if (router.pathname.startsWith('/admin') || sessionStorage.getItem('sp_visit')) return
      const sid = Math.random().toString(36).slice(2) + Date.now().toString(36)
      sessionStorage.setItem('sp_visit', sid)
      fetch(`${getApiUrl()}/api/track/visit`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, keepalive: true,
        body: JSON.stringify({ s: sid, u: window.location.href, r: document.referrer || '' }),
      }).catch(() => {})
    } catch { /* never break the page for analytics */ }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    // Track initial page load
    pageview(router.pathname)

    const handleRouteChangeStart = () => {
      // Show loading indicator if needed
    }

    // Combined handler: scroll to top + track pageview
    const handleRouteChangeComplete = (url) => {
      // Scroll to top smoothly
      window.scrollTo({ top: 0, behavior: 'smooth' })

      // Track pageview
      pageview(url)
    }

    router.events.on('routeChangeStart', handleRouteChangeStart)
    router.events.on('routeChangeComplete', handleRouteChangeComplete)

    return () => {
      router.events.off('routeChangeStart', handleRouteChangeStart)
      router.events.off('routeChangeComplete', handleRouteChangeComplete)
    }
  }, [router.events, router.pathname])

  // Web Vitals are reported via the exported reportWebVitals() below — no duplicate observers needed

  // Prefetch common pages — only on fast connections to avoid burning mobile data
  useEffect(() => {
    const prefetchPages = [
      '/merge-pdf', '/split-pdf', '/compress-pdf',
      '/pdf-to-word', '/word-to-pdf', '/jpg-to-pdf', '/pdf-to-jpg',
    ]
    // Skip prefetch on slow connections (2G/3G/save-data)
    const conn = navigator?.connection || navigator?.mozConnection || navigator?.webkitConnection
    if (conn?.saveData || (conn?.effectiveType && ['slow-2g', '2g', '3g'].includes(conn.effectiveType))) return
    const timeout = setTimeout(() => {
      prefetchPages.forEach((page) => router.prefetch(page))
    }, 5000) // after 5s - well after page is interactive
    return () => clearTimeout(timeout)
  }, [router])

  return (
    <>
      {isDownloadPage(router.pathname) && (
        <Head>
          <link key="gpt-preload" rel="preload" as="script" href={GPT_SRC} />
        </Head>
      )}

      {/* Google Analytics is set up in the useEffect above (queued now, gtag.js loaded on first interaction). */}

      {/* Theme Provider - Prevents hydration errors */}
      <TranslationsProvider messages={pageProps.messages}>
        <AuthProvider>
          <ThemeProvider>
            {isDownloadPage(router.pathname) ? (
              <DownloadGuard key={router.asPath}><Component {...pageProps} /></DownloadGuard>
            ) : <Component {...pageProps} />}
            {!adFree && <OutOfPageAds />}
            <PendingUploadNotice />
            <ClarityLoader />
          </ThemeProvider>
        </AuthProvider>
      </TranslationsProvider>
    </>
  )
}

export function reportWebVitals(metric) {
  if (process.env.NODE_ENV === 'development') {
    console.log(metric)
  }
  if (typeof window !== 'undefined' && window.gtag) {
    window.gtag('event', metric.name, {
      value: Math.round(metric.name === 'CLS' ? metric.value * 1000 : metric.value),
      event_label: metric.id,
      non_interaction: true,
    })
  }
}

export default MyApp
