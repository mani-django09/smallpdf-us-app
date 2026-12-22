import { normalizeDigits } from '../lib/numbers.mjs'
import { useId } from 'react'
import { useTranslations } from '../lib/i18n'

export const PDF_TARGETS = [20, 50, 100, 200, 500]

// A number represents a preset. An edited field (even when empty) is
// always authoritative, so it can never fall back to the previous preset.
export function targetKB(choice) {
  if (typeof choice === 'number') return choice
  const { unit } = choice
  const value = normalizeDigits(choice.value)
  const pattern = unit === 'MB' ? /^(?:\d+|\d*[.,]\d+)$/ : /^\d+$/
  if (!pattern.test(value)) return null
  const kb = Number(value.replace(',', '.')) * (unit === 'MB' ? 1024 : 1)
  // Never round up past the user's upload limit.
  return kb >= 5 && kb <= 500000 ? Math.floor(kb) : null
}

export default function PdfTargetPicker({ choice, onChange, largestBytes }) {
  const { t } = useTranslations()
  const id = useId()
  const custom = typeof choice !== 'number'
  const { value, unit } = custom ? choice : { value: '', unit: 'KB' }
  const kb = targetKB(choice)
  const invalid = kb === null
  const qualityRisk = !invalid && kb * 1024 < largestBytes * 0.1
  return (
    <>
      <div className="flex flex-wrap gap-2 mb-3">
        {PDF_TARGETS.map(n => (
          <button key={n} type="button" onClick={() => onChange(n)} aria-pressed={choice === n}
            className={`px-4 py-2 rounded-full border-2 text-sm font-bold transition-all ${choice === n
              ? 'border-[#14130F] bg-[#14130F] text-white'
              : 'border-[#14130F]/15 hover:border-[#14130F] bg-white text-[#14130F]'}`}>
            {n} KB
          </button>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <label htmlFor={id} className="text-xs font-semibold text-[#14130F]/75">{t('compressPdf.preview.custom')}</label>
        <input id={id} type="text" dir="ltr" inputMode={unit === 'MB' ? 'decimal' : 'numeric'}
          placeholder={unit === 'MB' ? '1.5' : t('compressPdf.preview.customPlaceholder')}
          value={value} onChange={e => onChange({ value: e.target.value.trim(), unit })}
          aria-invalid={invalid} aria-describedby={id + '-hint'}
          className={`w-28 px-3 py-2 rounded-full border-2 text-sm font-semibold focus:outline-blue-600 ${invalid
            ? 'border-red-600' : custom ? 'border-[#14130F] bg-[#F7F5F0]' : 'border-[#14130F]/20'}`} />
        <select value={unit} aria-label={t('compressPdf.preview.targetUnit')}
          onChange={e => onChange({ value, unit: e.target.value })}
          className="rounded-full border border-[#14130F]/25 bg-white px-2 py-2 text-sm font-semibold">
          <option>KB</option>
          <option>MB</option>
        </select>
      </div>
      <div id={id + '-hint'} aria-live="polite" className="mt-2 text-xs leading-5">
        <p className={invalid ? 'text-red-700 font-semibold' : 'text-slate-600'}>
          {t('compressPdf.preview.targetRange')}
        </p>
        {!invalid && <p className="font-semibold">{t('compressPdf.preview.modeTarget')} <bdi dir="ltr">≤ {kb} KB</bdi></p>}
        {qualityRisk && <p className="text-amber-800">{t('compressPdf.preview.qualityRisk')}</p>}
      </div>
    </>
  )
}
