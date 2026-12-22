import { useTranslations } from '../lib/i18n'
import Link from "next/link"
export default function Custom500() {
  const { t } = useTranslations()
  return (
    <div style={{ textAlign: 'center', padding: '50px' }}>
      <h1>500 - {t("errorPage.server")}</h1>
      <p>{t("errorPage.retry")}</p>
      <Link href="/">{t("errorPage.home")}</Link>
    </div>
  )
}

export function getStaticProps({ locale }) {
  const { getPageMessages } = require('../lib/i18nLoader')
  return { props: { messages: getPageMessages(locale, []) } }
}
