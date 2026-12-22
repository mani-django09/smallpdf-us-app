import { useSyncExternalStore } from 'react'
import { pendingNotice, subscribePending } from '../lib/pendingUpload.mjs'
import { useTranslations } from '../lib/i18n'

export default function PendingUploadNotice() {
  const { t } = useTranslations()
  const pending = useSyncExternalStore(subscribePending, pendingNotice, () => null)
  if (!pending) return null
  return (
    <aside role="alert" className="fixed inset-x-3 bottom-5 z-[100] mx-auto max-w-md rounded-xl border bg-white p-4 text-black shadow-xl">
      <p>{t('recovery.pending')}</p>
      <button className="mt-3 rounded-full bg-black px-4 py-2 text-white" onClick={pending.retry}>{t('recovery.retry')}</button>
      <button className="ms-3 underline" onClick={pending.cancel}>{t('recovery.cancel')}</button>
    </aside>
  )
}
