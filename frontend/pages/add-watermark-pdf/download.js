import LocalPdfDownload from '../../components/LocalPdfDownload'
import { getPageMessages } from '../../lib/i18nLoader'
import { watermark } from '../../lib/watermark'

export default function Page() {
  return <LocalPdfDownload tool="add-watermark-pdf" namespace="watermark" store={watermark} />
}

export async function getStaticProps({ locale }) {
  return { props: { messages: getPageMessages(locale, ['watermark']) } }
}
