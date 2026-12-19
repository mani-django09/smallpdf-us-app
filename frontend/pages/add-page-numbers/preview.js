import PdfUtilityPreview from '../../components/PdfUtilityPreview'
import { getPageMessages } from '../../lib/i18nLoader'

export default function Page() {
  return <PdfUtilityPreview tool="add-page-numbers" />
}

export async function getStaticProps({ locale }) {
  return { props: { messages: getPageMessages(locale, ['addPageNumbers']) }, revalidate: 86400 }
}
