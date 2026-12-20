import LocalPdfLanding from '../../components/LocalPdfLanding'
import { getPageMessages } from '../../lib/i18nLoader'
import { signing } from '../../lib/signPdf'

export default function Page() {
  return <LocalPdfLanding tool="sign-pdf" namespace="signPdf" store={signing} />
}

export async function getStaticProps({ locale }) {
  return { props: { messages: getPageMessages(locale, ['signPdf']) } }
}
