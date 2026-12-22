// components/PlanLimitsNote.js
// One line shown INSIDE every upload box, before a file is chosen:
// size limit, file count, page limit (OCR) and how long files are kept, for the
// visitor's current plan. Numbers come from lib/planLimits.js, the same table the
// size/batch guards and the pricing page use, so they cannot drift apart.
import { RetentionDetails } from './PrivacyNotice'
import Link from 'next/link'
import { useAuth } from '../context/AuthContext'
import { useTranslations } from '../lib/i18n'
import { describeLimits, planKey } from '../lib/planLimits'

export default function PlanLimitsNote({ tool, className = '' }) {
  const { user } = useAuth()
  const { t, locale } = useTranslations()

  const plan = planKey(user)
  const d = describeLimits(tool, plan)

  const parts = []
  if (d.totalMb == null || d.totalMb > d.perFileMb || d.maxFiles === 1) {
    parts.push(t('planNote.perFile', { n: d.perFileMb }))
  }
  if (d.totalMb != null && d.maxFiles !== 1) parts.push(t('planNote.total', { n: d.totalMb }))
  if (d.maxFiles != null) parts.push(d.unlimitedFiles ? t('planNote.any') : d.maxFiles === 1 ? t('planNote.one') : t('planNote.files', { n: d.maxFiles }))
  if (d.ocrMaxPages) parts.push(t('planNote.pages', { n: d.ocrMaxPages }))
  if (d.dailyConversions) parts.push(t('planNote.daily', { n: d.dailyConversions }))

  return (
    <p
      className={`mb-3 text-center text-[13px] leading-relaxed text-slate-600 ${className}`}
      data-testid="plan-limits-note"
      onClick={(e) => e.stopPropagation()}
    >
      {parts.join(' · ')}{' · '}
      <Link href={locale && locale !== 'en' ? `/${locale}/pricing` : '/pricing'} className="underline hover:text-slate-700">
        {t('planNote.more')}
      </Link>
      {d.retentionHours != null && <span className="block mt-1 text-xs leading-relaxed"><RetentionDetails /></span>}
    </p>
  )
}
