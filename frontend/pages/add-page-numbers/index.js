import PdfUtilityLanding from '../../components/PdfUtilityLanding'
import { getPageMessages } from '../../lib/i18nLoader'

export default function Page() {
  return <PdfUtilityLanding tool="add-page-numbers" />
}

export async function getStaticProps({ locale }) {
  return { props: { messages: getPageMessages(locale, ['addPageNumbers']) }, revalidate: 86400 }
}
