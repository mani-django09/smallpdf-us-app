import PdfUtilityPreview from '../../components/PdfUtilityPreview'
import { getPageMessages } from '../../lib/i18nLoader'

export default function Page() {
  return <PdfUtilityPreview tool="rotate-pdf" />
}

export async function getStaticProps({ locale }) {
  return { props: { messages: getPageMessages(locale, ['rotatePdf']) }, revalidate: 86400 }
}
