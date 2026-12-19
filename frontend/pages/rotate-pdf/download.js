import PdfUtilityDownload from '../../components/PdfUtilityDownload'
import { getPageMessages } from '../../lib/i18nLoader'

export default function Page() {
  return <PdfUtilityDownload tool="rotate-pdf" />
}

export async function getStaticProps({ locale }) {
  return { props: { messages: getPageMessages(locale, ['rotatePdf']) }, revalidate: 86400 }
}
