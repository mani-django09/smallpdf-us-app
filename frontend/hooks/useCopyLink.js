import { useEffect, useRef, useState } from 'react'
import { useTranslations } from '../lib/i18n'

export default function useCopyLink() {
  const { t } = useTranslations()
  const [copied, setCopied] = useState(false)
  const attempt = useRef(0)
  const timer = useRef()
  useEffect(() => () => {
    attempt.current++
    clearTimeout(timer.current)
  }, [])

  async function handleCopyLink() {
    const id = ++attempt.current
    clearTimeout(timer.current)
    setCopied(false)
    const url = window.location.href
    try {
      await navigator.clipboard.writeText(url)
      if (id !== attempt.current) return
      setCopied(true)
      timer.current = setTimeout(() => setCopied(false), 2000)
    } catch {
      if (id === attempt.current) window.prompt(t('recovery.manual'), url)
    }
  }

  return { copied, handleCopyLink, copyLabel: t(copied ? 'recovery.copied' : 'recovery.copy') }
}
