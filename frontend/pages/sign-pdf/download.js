import LocalPdfDownload from '../../components/LocalPdfDownload'
import { getPageMessages } from '../../lib/i18nLoader'
import { signing } from '../../lib/signPdf'

export default function Page() {
  return <LocalPdfDownload tool="sign-pdf" namespace="signPdf" store={signing} />
}

export async function getStaticProps({ locale }) {
  return { props: { messages: getPageMessages(locale, ['signPdf']) } }
}
