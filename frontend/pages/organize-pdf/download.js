import PdfUtilityDownload from '../../components/PdfUtilityDownload'
import { getPageMessages } from '../../lib/i18nLoader'

export default function Page() {
  return <PdfUtilityDownload tool="organize-pdf" />
}

export async function getStaticProps({ locale }) {
  return { props: { messages: getPageMessages(locale, ['organizePdf']) }, revalidate: 86400 }
}
