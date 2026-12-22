import withPreviewSelection from '../../components/withPreviewSelection'
import { pdfUtilities } from '../../lib/pdfUtility'
import PdfUtilityPreview from '../../components/PdfUtilityPreview'
import { getPageMessages } from '../../lib/i18nLoader'

function Page() {
  return <PdfUtilityPreview tool="add-page-numbers" />
}

export async function getStaticProps({ locale }) {
  return { props: { messages: getPageMessages(locale, ['addPageNumbers']) }, revalidate: 86400 }
}

export default withPreviewSelection(Page, 'add-page-numbers', pdfUtilities['add-page-numbers'].store)
