import PdfUtilityLanding from '../../components/PdfUtilityLanding'
import { getPageMessages } from '../../lib/i18nLoader'

export default function Page() {
  return <PdfUtilityLanding tool="rotate-pdf" />
}

export async function getStaticProps({ locale }) {
  return { props: { messages: getPageMessages(locale, ['rotatePdf']) }, revalidate: 86400 }
}
