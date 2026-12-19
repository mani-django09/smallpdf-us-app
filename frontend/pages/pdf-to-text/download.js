import PdfUtilityDownload from '../../components/PdfUtilityDownload'
import { getPageMessages } from '../../lib/i18nLoader'

export default function Page() {
  return <PdfUtilityDownload tool="pdf-to-text" />
}

export async function getStaticProps({ locale }) {
  return { props: { messages: getPageMessages(locale, ['pdfToText']) }, revalidate: 86400 }
}
