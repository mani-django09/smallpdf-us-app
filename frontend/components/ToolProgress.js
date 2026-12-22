import { useKoreanCopy } from '../lib/i18n'
import { useTranslations } from '../lib/i18n'

// Percentages belong to the named phase, never to an estimated job duration.
// "File 2 / 3" means the second file is active, not that it has finished.
export default function ToolProgress({ progress, label: customLabel }) {
  const ui = useKoreanCopy()
  const { t } = useTranslations()
  const { phase = 'preparing', current, total, fraction, loaded } = progress || {}
  const done = progress === 100
  const label = customLabel || t('toolProgress.' + (done ? 'complete' : phase), { position: current })
  const bytes = phase === 'upload' || phase === 'receiving'
  const counted = current > 0 && total > 0
  // Server counters identify the active item, so only earlier items are complete.
  const units = counted && (total > 1 || Number.isFinite(fraction)) && ['file', 'page', 'scan', 'optimizing'].includes(phase)
  const unitRatio = units ? (current - 1 + (fraction ?? 0)) / total : fraction
  const ratio = done ? 1 : bytes && total ? loaded / total : unitRatio
  const measured = Number.isFinite(ratio)
  const percent = measured ? Math.floor(Math.min(1, Math.max(0, ratio)) * 100) : null
  const value = measured ? percent + '%' : bytes && loaded ? Math.ceil(loaded / 1024) + ' KB' : ''
  return (
    <div className="mx-auto my-3 w-full max-w-md text-sm text-[#14130F]" data-progress-phase={done ? 'complete' : phase}>
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2 font-semibold">
        <span role="status">{ui(label)}{counted && <bdi dir="ltr"> {current} / {total}</bdi>}</span>
        <bdi className="tabular-nums" dir="ltr">{value}</bdi>
      </div>
      <progress aria-label={ui(label)} max={100} value={percent ?? undefined}
        className="block h-2.5 w-full overflow-hidden rounded-full accent-[#14130F]" />
      {phase === 'queued' && progress.cancel && (
        <button type="button" className="mt-2 font-semibold underline"
          onClick={() => progress.cancel(t('toolProgress.cancelled'))}>
          {t('toolProgress.cancelQueue')}
        </button>
      )}
    </div>
  )
}
