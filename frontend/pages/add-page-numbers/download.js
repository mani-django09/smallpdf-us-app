import PdfUtilityDownload from '../../components/PdfUtilityDownload'
import { getPageMessages } from '../../lib/i18nLoader'

export default function Page() {
  return <PdfUtilityDownload tool="add-page-numbers" />
}

export async function getStaticProps({ locale }) {
  return { props: { messages: getPageMessages(locale, ['addPageNumbers']) }, revalidate: 86400 }
}
