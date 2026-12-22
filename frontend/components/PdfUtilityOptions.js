import { useKoreanCopy } from '../lib/i18n'
import { useTranslations } from '../lib/i18n'

const field = 'mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-normal'
const positions = ['top-left', 'top-center', 'top-right', 'bottom-left', 'bottom-center', 'bottom-right']

export default function PdfUtilityOptions({ text, options, onChange, pages }) {
  const ui = useKoreanCopy()
  const { t } = useTranslations()
  const update = (key, value) => onChange({ ...options, [key]: value })
  if (text) return (
    <div className="space-y-4 mb-5 text-sm">
      <h2 className="font-bold">{t('pdfToText.output')}</h2>
      <label className="flex items-center gap-2">
        <input type="checkbox" checked={options.labels} onChange={e => update('labels', e.target.checked)} />
        {t('pdfToText.labels')}
      </label>
      <p className="text-slate-600">{t(options.labels ? 'pdfToText.withLabels' : 'pdfToText.plain')}</p>
    </div>
  )
  const { position, format, start, skip } = options
  const last = pages ? Number(start) + pages - (skip ? 2 : 1) : '…'
  return (
    <div className="space-y-3 mb-5 text-sm font-semibold">
      <label className="block">{t('addPageNumbers.position')}
        <select className={field} value={position} onChange={e => update('position', e.target.value)}>
          {positions.map(p => <option key={p} value={p}>{t('addPageNumbers.' + p)}</option>)}
        </select>
      </label>
      <label className="block">{t('addPageNumbers.format')}
        <select className={field} value={format} onChange={e => update('format', e.target.value)}>
          <option value="number">{t('addPageNumbers.digitsOnly')} (1)</option>
          <option value="page">{t('addPageNumbers.pagePrefix')} {ui("(Page 1)")}</option>
          <option value="total">{t('addPageNumbers.includeLast')} {ui("(Page 1 of 10)")}</option>
        </select>
      </label>
      <label className="block">{t('addPageNumbers.start')}
        <input className={field} type="number" min="1" max="999999" value={start} onChange={e => update('start', e.target.value)} />
      </label>
      <label className="flex items-center gap-2">
        <input type="checkbox" checked={skip} onChange={e => update('skip', e.target.checked)} />
        {t('addPageNumbers.skip')}
      </label>
      <p aria-live="polite" className="text-slate-600 font-normal">
        {skip && pages === 1 ? t('addPageNumbers.noPages') : <>
          {t('addPageNumbers.example')} <strong dir="ltr">{format !== 'number' && ui('Page ')}{start}{format === 'total' && ' of ' + last}</strong>
        </>}
      </p>
    </div>
  )
}
