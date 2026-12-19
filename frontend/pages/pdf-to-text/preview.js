import PdfUtilityPreview from '../../components/PdfUtilityPreview'
import { getPageMessages } from '../../lib/i18nLoader'

export default function Page() {
  return <PdfUtilityPreview tool="pdf-to-text" />
}

export async function getStaticProps({ locale }) {
  return { props: { messages: getPageMessages(locale, ['pdfToText']) }, revalidate: 86400 }
}
