import PdfUtilityLanding from '../../components/PdfUtilityLanding'
import { getPageMessages } from '../../lib/i18nLoader'

export default function Page() {
  return <PdfUtilityLanding tool="pdf-to-text" />
}

export async function getStaticProps({ locale }) {
  return { props: { messages: getPageMessages(locale, ['pdfToText']) }, revalidate: 86400 }
}
