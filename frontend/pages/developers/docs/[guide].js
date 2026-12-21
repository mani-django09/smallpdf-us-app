import Developers from '../../developers'
import { guides } from '../../../lib/developerGuides'
import { getPageMessages } from '../../../lib/i18nLoader'

export default function Guide({ guide }) {
  return <Developers key={guide} guide={guide} />
}

export function getStaticPaths() {
  return { paths: Object.keys(guides).map(guide => ({ params: { guide } })), fallback: 'blocking' }
}

export function getStaticProps({ params, locale }) {
  if (!Object.hasOwn(guides, params.guide)) return { notFound: true }
  return { props: { guide: params.guide, messages: getPageMessages(locale, ['developers']) }, revalidate: 86400 }
}
