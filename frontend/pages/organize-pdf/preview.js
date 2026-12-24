import withPreviewSelection from '../../components/withPreviewSelection'
import { pdfUtilities } from '../../lib/pdfUtility'
import PdfUtilityPreview from '../../components/PdfUtilityPreview'
import { getPageMessages } from '../../lib/i18nLoader'

function Page() {
  return <PdfUtilityPreview tool="organize-pdf" />
}

export async function getStaticProps({ locale }) {
  return { props: { messages: getPageMessages(locale, ['organizePdf']) }, revalidate: 86400 }
}

export default withPreviewSelection(Page, 'organize-pdf', pdfUtilities['organize-pdf'].store)
