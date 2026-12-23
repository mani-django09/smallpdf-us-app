import Link from 'next/link'
import { ShieldCheck } from 'lucide-react'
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

export default function PrivacyNotice({ className = '' }) {
  const { t, locale } = useTranslations()
  return (
    <Link href={localePath('/privacy', locale) + '#retention'} locale={false}
      className={`inline-flex items-center gap-1.5 text-xs text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-full px-3 py-1.5 hover:underline ${className}`}>
      <ShieldCheck className="w-3.5 h-3.5 flex-shrink-0" />
      {t('limits.privacy.inline')}
    </Link>
  )
}
