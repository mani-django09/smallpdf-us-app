import { useEffect, useState } from 'react'
import Head from 'next/head'
import { useLocalizedRouter } from '../lib/useLocalizedRouter'
import { useTranslations } from '../lib/i18n'
import { validResult } from '../lib/resultSession.mjs'

export default function DownloadGuard({ children }) {
  const router = useLocalizedRouter()
  const { t } = useTranslations()
  const tool = router.pathname.split('/')[1]
  const [valid, setValid] = useState(null)
  const { isReady, query } = router
  useEffect(() => {
    if (isReady) setValid(validResult(tool, query))
  }, [isReady, tool, query])
  if (valid) return children
  return (
    <main className="mx-auto max-w-lg p-8 text-center">
      <Head><meta name="robots" content="noindex" /></Head>
      {valid === null ? <p role="status">{t('download.preparingFile')}</p> : (
        <div role="alert">
          <h1 className="text-xl font-bold">{t('download.errorHeading')}</h1>
          <p className="my-4">{t('download.errorMessage')}</p>
          <button className="rounded-full bg-black px-5 py-3 text-white" onClick={() => router.replace('/' + tool)}>
            {t('download.anotherConversion')}
          </button>
        </div>
      )}
    </main>
  )
}
