import withPreviewSelection from '../../components/withPreviewSelection'
import { pdfUtilities } from '../../lib/pdfUtility'
import PdfUtilityPreview from '../../components/PdfUtilityPreview'
import { getPageMessages } from '../../lib/i18nLoader'

function Page() {
  return <PdfUtilityPreview tool="pdf-to-text" />
}

export async function getStaticProps({ locale }) {
  return { props: { messages: getPageMessages(locale, ['pdfToText']) }, revalidate: 86400 }
}

export default withPreviewSelection(Page, 'pdf-to-text', pdfUtilities['pdf-to-text'].store)
