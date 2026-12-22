import { useKoreanCopy } from '../lib/i18n'
import Link from 'next/link'
import { useState } from 'react'
import { useRouter } from 'next/router'
import { getApiUrl } from '../lib/getApiUrl'
import { ShieldCheck, Trash2, Loader2 } from 'lucide-react'
import { useAuth } from '../context/AuthContext'
import { useTranslations } from '../lib/i18n'
import { retentionHoursFor } from '../lib/planLimits'
import { localePath } from '../lib/route-translations'

export function RetentionDetails() {
  const { t, locale } = useTranslations()
  const { user } = useAuth()
  const hours = retentionHoursFor(user?.plan)

  return (
    <>
      {hours > 1
        ? t('limits.privacy.banner') + ' ' + t('limits.privacy.saved', { duration: t('account.files.hours' + hours) })
        : t('limits.privacy.details')}{' '}
      <Link href={localePath('/privacy', locale) + '#retention'} locale={false} className="underline">
        {t('footer.privacy')}
      </Link>
      {user && (
        <> · <Link href="/account/files" className="underline">{t('account.files.pageTitle')}</Link></>
      )}
    </>
  )
}

export function GuestDelete({ result, onDeleted }) {
  const ui = useKoreanCopy()
  const { t } = useTranslations()
  const { isReady, query } = useRouter()
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  // A tab may contain the previous conversion when a shared link is opened.
  if (!isReady || !result?.guestDeleteToken || !onDeleted) return null
  if (query.jobId && query.jobId !== result.jobId) return null
  if (query.file && query.file !== result.downloadUrl) return null

  async function deleteNow() {
    if (busy || !window.confirm(t('fileActions.deleteServerConfirm'))) return
    setBusy(true)
    setFailed(false)
    try {
      const response = await fetch(getApiUrl() + '/api/guest-file', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token: result.guestDeleteToken }),
      })
      if (!response.ok || !(await response.json()).success) throw new Error(ui('Delete failed'))
    } catch {
      setBusy(false)
      setFailed(true)
      return
    }
    window.alert(t('fileActions.deletedServer'))
    onDeleted()
  }

  return (
    <div className="mt-3">
      <button type="button" onClick={deleteNow} disabled={busy} aria-busy={busy}
        className="inline-flex items-center gap-2 rounded-lg border border-red-200 bg-white px-4 py-2.5 text-sm font-semibold text-red-700 hover:bg-red-50 disabled:opacity-60">
        {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />}
        {t('fileActions.deleteNow')}
      </button>
      {failed && <p role="alert" className="mt-2 text-sm text-red-700">{t('fileActions.deleteServerError')}</p>}
    </div>
  )
}

export default function PrivacyNotice({ variant = 'banner', className = '', result, onDeleted }) {
  const { t, locale } = useTranslations()
  if (variant === 'inline') {
    return (
      <Link href={localePath('/privacy', locale) + '#retention'} locale={false}
        className={`inline-flex items-center gap-1.5 text-xs text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-full px-3 py-1.5 hover:underline ${className}`}>
        <ShieldCheck className="w-3.5 h-3.5 flex-shrink-0" />
        {t('limits.privacy.inline')}
      </Link>
    )
  }
  return (
    <div className={`flex items-start gap-2.5 bg-emerald-50 border border-emerald-200 rounded-xl p-3 text-start ${className}`}>
      <ShieldCheck className="w-5 h-5 text-emerald-600 flex-shrink-0 mt-0.5" />
      <div>
        <p className="text-sm text-emerald-800"><RetentionDetails /></p>
        <GuestDelete result={result} onDeleted={onDeleted} />
      </div>
    </div>
  )
}
