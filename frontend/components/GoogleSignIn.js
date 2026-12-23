import { useKoreanCopy } from '../lib/i18n'
import { useEffect, useRef, useState } from 'react'
import Script from 'next/script'
import { useRouter } from 'next/router'

export default function GoogleSignIn({ mode, onCredential, onUnavailable }) {
  const ui = useKoreanCopy()
  const { isReady, locale } = useRouter()
  const target = useRef(null)
  const callback = useRef(onCredential)
  const failure = useRef(onUnavailable)
  useEffect(() => { failure.current = onUnavailable }, [onUnavailable])
  const [loaded, setLoaded] = useState(false)
  const [status, setStatus] = useState('loading')
  useEffect(() => { callback.current = onCredential }, [onCredential])
  useEffect(() => {
    if (status === 'failed') failure.current?.()
  }, [status])
  useEffect(() => {
    const timer = setTimeout(() => setStatus(s => s === 'loading' ? 'failed' : s), 15000)
    return () => clearTimeout(timer)
  }, [])
  useEffect(() => {
    if (!isReady || !loaded) return
    const container = target.current
    const id = window.google?.accounts?.id
    const clientId = process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID
    if (!id || !clientId) { setStatus('failed'); return }
    const ready = () => {
      if (container.querySelector('iframe')) setStatus('ready')
    }
    const observer = new MutationObserver(ready)
    observer.observe(container, { childList: true, subtree: true })
    try {
      id.initialize({ client_id: clientId, callback: result => callback.current(result) })
      id.renderButton(container, {
        ...(['ko', 'nl', 'zh-cn', 'zh-tw'].includes(locale) ? { locale: locale === 'zh-cn' ? 'zh-CN' : locale === 'zh-tw' ? 'zh-TW' : locale } : {}),
        theme: 'outline', size: 'large', width: Math.min(360, container.clientWidth || 360),
        text: mode === 'signup' ? 'signup_with' : 'continue_with',
      })
      ready()
    } catch { setStatus('failed') }
    return () => { observer.disconnect(); container.replaceChildren() }
  }, [loaded, isReady, mode, locale])
  return <div style={{ marginBottom: 20, minHeight: 44, textAlign: 'center', color: '#475569', fontSize: 14 }}>
    <Script src="https://accounts.google.com/gsi/client" strategy="afterInteractive"
      onReady={() => setLoaded(true)} onError={() => setStatus('failed')} />
    <div id={'google-' + mode + '-btn'} ref={target} style={{ display: 'flex', justifyContent: 'center', width: '100%' }} />
    {status === 'loading' && <span role="status">{ui("Loading Google sign-in…")}</span>}
    {status === 'failed' && <p role="status">{ui("Google sign-in unavailable.")} <button type="button" style={{textDecoration:'underline'}} onClick={() => window.location.reload()}>{ui("Try again")}</button> {ui("or use email below.")}</p>}
  </div>
}
