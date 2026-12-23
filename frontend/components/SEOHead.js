import Head from 'next/head'
import { useRouter } from 'next/router'
import { getLocalizedRoute, getCanonicalRoute, routeTranslations } from '../lib/route-translations'

// All supported locales and their BCP-47 language tags for hreflang
const LOCALE_LANG_MAP = {
  en: 'en',
  ja: 'ja',
  de: 'de',
  fr: 'fr',
  es: 'es',
  it: 'it',
  id: 'id',
  pt: 'pt-BR',
  vi: 'vi',
  hi: 'hi',
  ar: 'ar',
  tr: 'tr',
  ru: 'ru',
  pl: 'pl',
  ko: 'ko',
  nl: 'nl',
  'zh-tw': 'zh-TW',
  'zh-cn': 'zh-CN',
}

// Locales that use translated URL slugs (ja uses English slugs under /ja/)
const LOCALIZED_LOCALES = ['de', 'fr', 'es', 'it', 'id', 'pt', 'vi', 'hi', 'ar', 'tr', 'ru', 'pl', 'ko', 'nl', 'zh-tw', 'zh-cn']

export default function SEOHead({
  title,
  description,
  keywords,
  canonical,
  ogImage = 'https://smallpdf.us/og-image.jpg',
  structuredData = null,
  // Pass noIndex={true} on post-processing pages (download, preview) that
  // have no meaningful static content for search engines.
  noIndex = false,
  // false for single-language content (the blog is English-only): skips the
  // hreflang cluster instead of advertising "translations" that are the same
  // English text under /de/, /fr/, ...
  hreflang = true,
}) {
  const router = useRouter()
  const { locale = 'en', query = {} } = router
  // router.pathname is the route *pattern* (e.g. '/blog/[slug]'); fill in the
  // dynamic segments or the URLs below come out with a literal "[slug]" in them.
  const pathname = router.pathname.replace(/\[{1,2}(?:\.\.\.)?([^\]]+)\]{1,2}/g, (_, key) => {
    const v = query[key]
    return Array.isArray(v) ? v.join('/') : (v ?? '')
  })
  const baseUrl = process.env.NEXT_PUBLIC_SITE_URL || 'https://smallpdf.us'

  const defaultTitle = locale === 'zh-cn' ? '免费在线 PDF 工具，合并、拆分、压缩和转换 PDF | SmallPDF.us' : locale === 'zh-tw' ? '免費線上 PDF 工具：合併、分割、壓縮與轉檔 | SmallPDF.us' : 'Free PDF Tools - Merge, Split, Compress & Convert | SmallPDF.us'
  const defaultDescription = locale === 'zh-cn' ? '在线合并、拆分、压缩和编辑 PDF，支持 Word、Excel 和图片转换，无需安装。' : locale === 'zh-tw' ? '線上合併、分割、壓縮及編輯 PDF，支援 Word、Excel 和圖片轉檔，免安裝。' :
    'Free online PDF tools to convert, merge, split, compress PDFs and more. No signup required. Fast, secure, and easy to use. Convert PDF to Word, JPG to PDF, and compress images instantly.'
  const defaultKeywords = locale === 'zh-cn' ? '免费 PDF 工具,合并 PDF,压缩 PDF,PDF 转 Word,PDF 编辑器' : locale === 'zh-tw' ? '免費 PDF 工具,合併 PDF,壓縮 PDF,PDF 轉 Word,PDF 編輯器' :
    'PDF converter, merge PDF, split PDF, compress PDF, PDF to Word, JPG to PDF, free PDF tools, online PDF editor, PDF to image converter'

  const finalTitle = title || defaultTitle
  const finalDescription = description || defaultDescription
  const finalKeywords = keywords || defaultKeywords

  // ── Canonical & hreflang logic ───────────────────────────────────────────────
  //
  // Strategy:
  //   - The canonical for each page points to ITSELF (self-referencing canonical).
  //     This is correct per Google's guidelines. The x-default hreflang handles
  //     the "preferred" version for unmatched languages.
  //   - Every page emits hreflang tags for all 8 supported locales so Google
  //     understands the full language cluster.
  //
  // pathname is always the EN file path in Next.js (e.g. '/merge-pdf', '/').
  const cleanPath = pathname.replace(/^\//, '').replace(/\/$/, '')

  /**
   * Build the full URL for a given locale using the correct localized slug.
   */
  function buildLocaleUrl(targetLocale) {
    if (targetLocale === 'en') {
      return `${baseUrl}/${cleanPath ? cleanPath + '/' : ''}`
    }
    const slug = LOCALIZED_LOCALES.includes(targetLocale)
      ? getLocalizedRoute(cleanPath, targetLocale)
      : cleanPath  // ja uses English slugs
    return `${baseUrl}/${targetLocale}/${slug ? slug + '/' : ''}`
  }

  // Current page's own URL (used for og:url and as the self-referencing canonical)
  const currentUrl = buildLocaleUrl(locale)
  const canonicalUrl = canonical || currentUrl

  // Build all alternate URLs for hreflang
  const alternateUrls = Object.keys(LOCALE_LANG_MAP).map((loc) => ({
    hrefLang: LOCALE_LANG_MAP[loc],
    href: buildLocaleUrl(loc),
  }))

  // ── Structured Data ──────────────────────────────────────────────────────────
  const defaultStructuredData = {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'Organization',
        '@id': `${baseUrl}/#organization`,
        name: 'SmallPDF.us',
        url: baseUrl,
        logo: {
          '@type': 'ImageObject',
          url: `${baseUrl}/logo.png`,
          width: 512,
          height: 512,
        },
        description:
          locale === 'zh-cn' ? '在线合并、拆分、压缩和转换 PDF 文件。' : locale === 'zh-tw' ? '線上合併、分割、壓縮及轉換 PDF 檔案。' : locale === 'nl' ? 'Converteer, bewerk, combineer en comprimeer PDF-bestanden online.' : locale === 'ko' ? 'PDF를 무료로 변환하고 편집하세요. 여러 문서를 합치거나 분할하고 파일 용량을 줄일 수 있습니다.' : locale === 'ja'
            ? '無料のオンラインPDF変換・編集ツール。PDFの変換、結合、分割、圧縮を簡単に。'
            : 'Free online PDF conversion and editing tools. Convert, merge, split, and compress PDFs with ease.',
        foundingDate: '2024',
        founder: {
          '@type': 'Person',
          '@id': `${baseUrl}/#founder`,
          name: 'Manikant Yadav',
          jobTitle: 'Founder & Developer',
          url: `${baseUrl}/about`,
        },
        // Official profiles/pages of the same entity (helps AI and search engines
        // connect this site with its maker, source code and guides).
        sameAs: [
          'https://github.com/mani-django09',
          'https://github.com/mani-django09/smallpdf-us-app',
          'https://github.com/mani-django09/smallpdf-chrome-extension',
          'https://mani-django09.github.io/',
        ],
        // Street-level address intentionally omitted from public structured
        // data (it's a residential address). Country is enough for schema.org.
        address: {
          '@type': 'PostalAddress',
          addressCountry: 'IN',
        },
        contactPoint: {
          '@type': 'ContactPoint',
          contactType: 'Customer Support',
          email: 'support@smallpdf.us',
          availableLanguage: ['English', 'Hindi'],
        },
      },
      // Person schema for founder — boosts E-E-A-T by identifying the human behind the site
      {
        '@type': 'Person',
        '@id': `${baseUrl}/#founder`,
        name: 'Manikant Yadav',
        jobTitle: 'Founder & Developer',
        worksFor: { '@id': `${baseUrl}/#organization` },
        url: `${baseUrl}/about`,
        sameAs: ['https://github.com/mani-django09', 'https://mani-django09.github.io/'],
        address: { '@type': 'PostalAddress', addressLocality: 'New Delhi', addressCountry: 'IN' },
        knowsAbout: ['PDF tools', 'Document processing', 'Web development', 'Node.js', 'Next.js'],
      },
      {
        '@type': 'WebSite',
        '@id': `${baseUrl}/#website`,
        url: baseUrl,
        name: 'SmallPDF.us - ' + (locale === 'zh-cn' ? '免费 PDF 工具' : locale === 'zh-tw' ? '免費 PDF 工具' : locale === 'nl' ? 'Gratis PDF-tools' : locale === 'ko' ? '무료 PDF 도구' : locale === 'ja' ? '無料PDFツール' : 'Free PDF Tools'),
        description:
          locale === 'zh-cn' ? '免费在线 PDF 工具' : locale === 'zh-tw' ? '免費線上 PDF 工具' : locale === 'ko' ? '누구나 무료로 사용할 수 있는 온라인 PDF 도구' : locale === 'ja' ? '誰でも使える無料PDFツール' : 'Free online PDF tools for everyone',
        publisher: { '@id': `${baseUrl}/#organization` },
        inLanguage: LOCALE_LANG_MAP[locale] || 'en',
        // SearchAction omitted: requires a working /?s= search endpoint.
        // Add back once site search is implemented.
      },
      {
        '@type': 'WebPage',
        '@id': `${canonicalUrl}#webpage`,
        url: currentUrl,
        name: finalTitle,
        description: finalDescription,
        inLanguage: LOCALE_LANG_MAP[locale] || 'en',
        isPartOf: { '@id': `${baseUrl}/#website` },
        about: { '@id': `${baseUrl}/#organization` },
        datePublished: '2024-01-01T00:00:00+00:00',
      },
      {
        '@type': 'SoftwareApplication',
        name: 'SmallPDF.us PDF Tools',
        operatingSystem: 'Any (Web Browser)',
        applicationCategory: 'BusinessApplication',
        applicationSubCategory: 'Productivity Software',
        inLanguage: LOCALE_LANG_MAP[locale] || 'en',
        offers: {
          '@type': 'Offer',
          price: '0',
          priceCurrency: 'USD',
          availability: 'https://schema.org/InStock',
        },
        // aggregateRating removed: must reflect real verified user reviews.
        // Add back when you have a genuine review/rating collection mechanism.
        featureList:
          locale === 'zh-cn' ? '合并、拆分、压缩、编辑 PDF 和文字识别' : locale === 'zh-tw' ? '合併、分割、壓縮、編輯 PDF 及文字辨識' : locale === 'nl' ? 'Converteer, bewerk, combineer en comprimeer PDF-bestanden online.' : locale === 'ko' ? 'PDF를 무료로 변환하고 편집하세요. 여러 문서를 합치거나 분할하고 파일 용량을 줄일 수 있습니다.' : locale === 'ja'
            ? [
                'PDFからWordへ変換',
                'PDFファイルの結合',
                'PDFドキュメントの分割',
                'PDFサイズの圧縮',
                'PDFからJPGへ変換',
                'JPGからPDFへ変換',
                'PNGからPDFへ変換',
                'PDFからPNGへ変換',
                'PDFからExcelへ変換',
                'ExcelからPDFへ変換',
                'PDFからPowerPointへ変換',
                'PowerPointからPDFへ変換',
                'PDFファイルのロック解除',
              ]
            : [
                'PDF to Word Converter',
                'Merge PDF Files',
                'Split PDF Documents',
                'Compress PDF Size',
                'PDF to JPG Converter',
                'JPG to PDF Converter',
                'PNG to PDF Converter',
                'PDF to PNG Converter',
                'PDF to Excel Converter',
                'Excel to PDF Converter',
                'PDF to PowerPoint Converter',
                'PowerPoint to PDF Converter',
                'Unlock PDF Files',
              ],
      },
      {
        '@type': 'BreadcrumbList',
        '@id': `${currentUrl}#breadcrumb`,
        itemListElement: [
          {
            '@type': 'ListItem',
            position: 1,
            name: locale === 'zh-cn' ? '首页' : locale === 'zh-tw' ? '首頁' : locale === 'ko' ? '홈' : locale === 'ja' ? 'ホーム' : 'Home',
            item: locale === 'en' ? `${baseUrl}/` : `${baseUrl}/${locale}/`,
          },
          // Add the tool page as position 2 when we're on a sub-page or tool page
          ...(cleanPath
            ? [
                {
                  '@type': 'ListItem',
                  position: 2,
                  name: finalTitle.split(' - ')[0].trim(),
                  item: currentUrl,
                },
              ]
            : []),
        ],
      },
      // FAQPage only on the homepage — these 4 questions are visible there.
      // Emitting the same FAQPage on every URL violates Google's "markup must
      // match visible page content" rule and risks the schema being ignored.
      ...(cleanPath !== '' ? [] : [{
        '@type': 'FAQPage',
        mainEntity: [
          {
            '@type': 'Question',
            name:
              locale === 'zh-cn' ? 'SmallPDF.us 可以免费使用吗？' : locale === 'zh-tw' ? 'SmallPDF.us 可以免費使用嗎？' : locale === 'ko' ? 'SmallPDF.us는 무료인가요?' : locale === 'ja'
                ? 'SmallPDF.usは無料で使えますか？'
                : 'Is SmallPDF.us free to use?',
            acceptedAnswer: {
              '@type': 'Answer',
              text:
                locale === 'zh-cn' ? '可以。免费套餐有文件大小和使用次数限制，详情请查看套餐介绍。' : locale === 'zh-tw' ? '可以。免費方案有檔案大小及使用次數限制，詳情請參閱方案介紹。' : locale === 'ko' ? '네. 무료 요금제에서는 파일 크기와 일괄 처리 수에 제한이 있습니다. 더 큰 파일을 처리하려면 유료 요금제를 이용하세요.' : locale === 'ja'
                  ? 'はい、SmallPDF.usは無料で使えます。無料プランでは主要ツールをすべて利用でき、ファイルサイズや処理数に制限があります。より大きなファイルや無制限の処理が必要な場合は有料プランをご利用ください。'
                  : 'Yes, SmallPDF.us offers a free plan that lets you use all core tools with file size and batch limits. For unlimited conversions, larger files, and priority processing, a paid Starter or Pro plan is available. No account needed for free use.',
            },
          },
          {
            '@type': 'Question',
            name:
              locale === 'zh-cn' ? '如何保护上传的文件？' : locale === 'zh-tw' ? '上傳的檔案如何受到保護？' : locale === 'ko' ? '업로드한 파일은 어떻게 보호되나요?' : locale === 'ja'
                ? 'アップロードしたファイルのセキュリティはどうなっていますか？'
                : 'How secure are my files when I upload them?',
            acceptedAnswer: {
              '@type': 'Answer',
              text:
                locale === 'zh-cn' ? '文件传输时会加密，免费用户的临时文件通常在一小时内自动删除。' : locale === 'zh-tw' ? '檔案傳輸時會加密，免費方案的暫存檔案會在一小時內自動刪除。' : locale === 'ko' ? '전송 중에는 256비트 SSL 암호화로 파일을 보호합니다. 일반 파일은 처리 후 1시간 이내에 자동으로 삭제됩니다.' : locale === 'ja'
                  ? 'アップロードされたファイルは256ビットSSL暗号化で保護され、処理後1時間以内に自動削除されます。'
                  : 'Every file is protected with 256-bit SSL encryption during transfer and automatically deleted from our servers within 1 hour after processing.',
            },
          },
          {
            '@type': 'Question',
            name:
              locale === 'zh-cn' ? '使用 SmallPDF.us 需要注册吗？' : locale === 'zh-tw' ? '使用 SmallPDF.us 需要註冊嗎？' : locale === 'ko' ? 'SmallPDF.us를 사용하려면 계정을 만들어야 하나요?' : locale === 'ja'
                ? 'アカウントを作成する必要がありますか？'
                : 'Do I need to create an account to use SmallPDF.us?',
            acceptedAnswer: {
              '@type': 'Answer',
              text:
                locale === 'zh-cn' ? '无需注册。选择工具并上传文件即可开始。' : locale === 'zh-tw' ? '不需要。選擇工具並上傳檔案即可開始。' : locale === 'ko' ? '아니요. 원하는 도구를 선택하고 파일을 업로드하면 바로 사용할 수 있습니다.' : locale === 'ja'
                  ? 'アカウント作成は不要です。サイトにアクセスし、ツールを選択するだけで使えます。'
                  : 'No account creation is required. Simply visit the site, choose your tool, upload your file, and start immediately.',
            },
          },
          {
            '@type': 'Question',
            name:
              locale === 'zh-cn' ? '支持哪些文件格式？' : locale === 'zh-tw' ? '支援哪些檔案格式？' : locale === 'ko' ? '어떤 파일 형식을 지원하나요?' : locale === 'ja'
                ? 'どのファイル形式をサポートしていますか？'
                : 'What file formats does SmallPDF.us support?',
            acceptedAnswer: {
              '@type': 'Answer',
              text:
                locale === 'zh-cn' ? '支持 PDF、Word、Excel、PowerPoint、JPG、PNG 和 WebP。' : locale === 'zh-tw' ? '支援 PDF、Word、Excel、PowerPoint、JPG、PNG 和 WebP。' : locale === 'ko' ? 'PDF, Word(DOC, DOCX), Excel(XLS, XLSX), PowerPoint(PPT, PPTX), JPG, PNG, WebP를 지원합니다.' : locale === 'ja'
                  ? 'PDF、Word（DOC/DOCX）、Excel（XLS/XLSX）、PowerPoint（PPT/PPTX）、JPG、PNG、WebPなどをサポートしています。'
                  : 'We support PDF, Word (DOC, DOCX), Excel (XLS, XLSX), PowerPoint (PPT, PPTX), and image formats including JPG, PNG, and WebP.',
            },
          },
        ],
      }]),
    ],
  }

  return (
    <Head>
      {/* Primary Meta Tags */}
      <title>{finalTitle}</title>
      <meta name="title" content={finalTitle} />
      <meta name="description" content={finalDescription} />
      <meta name="keywords" content={finalKeywords} />

      {/* Robots — noIndex=true for pages with no static content (download, preview) */}
      {noIndex ? (
        <meta name="robots" content="noindex, nofollow" />
      ) : (
        <>
          <meta
            name="robots"
            content="index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1"
          />
          <meta
            name="googlebot"
            content="index, follow, max-video-preview:-1, max-image-preview:large, max-snippet:-1"
          />
          <meta
            name="bingbot"
            content="index, follow, max-video-preview:-1, max-image-preview:large, max-snippet:-1"
          />
        </>
      )}

      {/* ── Canonical URL — self-referencing for every locale ── */}
      <link rel="canonical" href={canonicalUrl} />

      {/* ── hreflang — all 8 supported locales ── */}
      {hreflang && alternateUrls.map(({ hrefLang, href }) => (
        <link key={hrefLang} rel="alternate" hrefLang={hrefLang} href={href} />
      ))}
      {/* x-default points to the English version */}
      {hreflang && <link rel="alternate" hrefLang="x-default" href={buildLocaleUrl('en')} />}

      {/* Open Graph */}
      <meta property="og:type" content="website" />
      <meta property="og:url" content={currentUrl} />
      <meta property="og:title" content={finalTitle} />
      <meta property="og:description" content={finalDescription} />
      <meta property="og:image" content={ogImage} />
      <meta property="og:image:width" content="1200" />
      <meta property="og:image:height" content="630" />
      <meta property="og:site_name" content="SmallPDF.us" />
      <meta property="og:locale" content={locale === 'zh-cn' ? 'zh_CN' : locale === 'zh-tw' ? 'zh_TW' : locale === 'ja' ? 'ja_JP' : locale === 'pt' ? 'pt_BR' : locale === 'de' ? 'de_DE' : locale === 'fr' ? 'fr_FR' : locale === 'es' ? 'es_ES' : locale === 'it' ? 'it_IT' : locale === 'id' ? 'id_ID' : locale === 'vi' ? 'vi_VN' : locale === 'hi' ? 'hi_IN' : locale === 'ar' ? 'ar_AR' : locale === 'tr' ? 'tr_TR' : locale === 'ru' ? 'ru_RU' : locale === 'pl' ? 'pl_PL' : locale === 'nl' ? 'nl_NL' : locale === 'ko' ? 'ko_KR' : 'en_US'} />

      {/* Twitter */}
      <meta name="twitter:card" content="summary_large_image" />
      <meta name="twitter:url" content={currentUrl} />
      <meta name="twitter:title" content={finalTitle} />
      <meta name="twitter:description" content={finalDescription} />
      <meta name="twitter:image" content={ogImage} />

      {/* Mobile */}
      <meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=5" />
      <meta name="theme-color" content="#DC2626" />
      <meta name="apple-mobile-web-app-capable" content="yes" />
      <meta name="apple-mobile-web-app-status-bar-style" content="black-translucent" />
      <meta name="author" content="SmallPDF.us" />

      {/* Structured Data */}
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: JSON.stringify(structuredData || defaultStructuredData),
        }}
      />
    </Head>
  )
}
