import PdfUtilityLanding from '../../components/PdfUtilityLanding'
import { getPageMessages } from '../../lib/i18nLoader'

export default function Page() {
  return <PdfUtilityLanding tool="organize-pdf" />
}

export async function getStaticProps({ locale }) {
  return { props: { messages: getPageMessages(locale, ['organizePdf']) }, revalidate: 86400 }
}
