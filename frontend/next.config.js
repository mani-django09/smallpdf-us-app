const { rewrites: localized } = require('./lib/localizedRoutes.cjs')

// One optional trailing slash covers both the HTML and client data requests.
// Next applies locale prefixes to the three English tool aliases itself.
function buildSameToolAliasRewrites(fromSlug, toSlug) {
  return ['preview', 'download'].map(page => ({
    source: '/' + fromSlug + '/' + page + '{/}?',
    destination: '/' + toSlug + '/' + page + '/',
  }))
}

const nextConfig = {
  distDir: process.env.BROWSER_TEST === '1'
    ? (/^dashboard-[a-z0-9_]+$/.test(process.env.DASHBOARD_TEST_DIR || '')
      ? '.next-browser/' + process.env.DASHBOARD_TEST_DIR : '.next-browser')
    : '.next',
  reactStrictMode: true,
  trailingSlash: true,

  i18n: {
    locales: ['en', 'ja', 'de', 'fr', 'es', 'it', 'id', 'pt', 'vi', 'hi', 'ar', 'tr', 'ru', 'pl', 'ko', 'nl', 'zh-tw', 'zh-cn'],
    defaultLocale: 'en',
    localeDetection: false, // ← Prevent Accept-Language header causing redirects for Googlebot
  },

  swcMinify: true,

  images: {
    remotePatterns: [
      { protocol: 'https', hostname: 'smallpdf.us', port: '', pathname: '/**' },
      { protocol: 'https', hostname: 'www.smallpdf.us', port: '', pathname: '/**' },
    ],
    formats: ['image/avif', 'image/webp'],
    minimumCacheTTL: 86400,          // cache optimized images for 24h
    deviceSizes: [640, 750, 828, 1080, 1200, 1920],
    imageSizes: [16, 32, 48, 64, 96, 128, 256],
  },

  compress: true,
  productionBrowserSourceMaps: false,
  poweredByHeader: false,            // remove X-Powered-By header (security + tiny perf gain)

  env: {
    NEXT_PUBLIC_API_URL:  process.env.NEXT_PUBLIC_API_URL  || 'http://localhost:5011',
    NEXT_PUBLIC_SITE_URL: process.env.NEXT_PUBLIC_SITE_URL || 'https://smallpdf.us',
  },

  async rewrites() {
    return {
      // The apex has its own index page, so match the developer host before filesystem routes.
      beforeFiles: [{
        source: '/',
        has: [{ type: 'host', value: 'developers\\.smallpdf\\.us' }],
        destination: '/developers/home/',
      }],
      afterFiles: [
      ...Array.from(localized, ([source, destination]) => ({
        source: source + '{/}?', destination: destination + '/', locale: false,
      })),
      // compress-image-to-*kb landing pages → compress-image preview/download pages
      ...buildSameToolAliasRewrites('compress-image-to-50kb', 'compress-image'),
      ...buildSameToolAliasRewrites('compress-image-to-100kb', 'compress-image'),
      ...buildSameToolAliasRewrites('compress-image-to-20kb', 'compress-image'),
      ],
    }
  },

  async redirects() {
    // ── www → apex canonicalization ────────────────────────────────────────
    // www.smallpdf.us currently serves the exact same content as smallpdf.us
    // with no redirect, which is duplicate content for search engines. Force
    // everything on the www host to the canonical apex domain, preserving the
    // original path and query string.
    const wwwCanonical = [
      {
        source: '/',
        has: [{ type: 'host', value: 'www.smallpdf.us' }],
        destination: 'https://smallpdf.us/',
        permanent: true,
      },
      {
        source: '/:path+',
        has: [{ type: 'host', value: 'www.smallpdf.us' }],
        destination: 'https://smallpdf.us/:path+/',
        permanent: true,
      },
      {
        source: '/:path+/',
        has: [{ type: 'host', value: 'www.smallpdf.us' }],
        destination: 'https://smallpdf.us/:path+/',
        permanent: true,
      },
    ]

    // ── Common EN misspellings / old URL patterns → canonical EN slugs ────────
    // Both non-slash and slash variants needed because trailingSlash:true can
    // rewrite /foo → /foo/ before custom redirects fire in some Next.js versions.
    function misspelling(source, destination) {
      return [
        { source,          destination: `${destination}/`, permanent: true },
        { source: `${source}/`, destination: `${destination}/`, permanent: true },
      ]
    }
    const enMisspellings = [
      // compress-pdf variants
      ...misspelling('/compress',            '/compress-pdf'),
      ...misspelling('/pdf-compress',        '/compress-pdf'),
      ...misspelling('/pdf-compressor',      '/compress-pdf'),
      ...misspelling('/reduce-pdf',          '/compress-pdf'),
      ...misspelling('/reduce-pdf-size',     '/compress-pdf'),
      // merge-pdf variants
      ...misspelling('/merge',               '/merge-pdf'),
      ...misspelling('/combine-pdf',         '/merge-pdf'),
      ...misspelling('/join-pdf',            '/merge-pdf'),
      // split-pdf variants
      ...misspelling('/split',               '/split-pdf'),
      ...misspelling('/pdf-split',           '/split-pdf'),
      ...misspelling('/extract-pdf',         '/split-pdf'),
      // unlock-pdf variants
      ...misspelling('/unlock',              '/unlock-pdf'),
      ...misspelling('/pdf-unlock',          '/unlock-pdf'),
      ...misspelling('/remove-pdf-password', '/unlock-pdf'),
      ...misspelling('/decrypt-pdf',         '/unlock-pdf'),
      // pdf-to-word variants
      ...misspelling('/pdf-word',            '/pdf-to-word'),
      ...misspelling('/pdf2word',            '/pdf-to-word'),
      ...misspelling('/pdf-to-doc',          '/pdf-to-word'),
      ...misspelling('/pdf-to-docx',         '/pdf-to-word'),
      // word-to-pdf variants
      ...misspelling('/word-pdf',            '/word-to-pdf'),
      ...misspelling('/doc-to-pdf',          '/word-to-pdf'),
      ...misspelling('/docx-to-pdf',         '/word-to-pdf'),
      // pdf-to-excel variants
      ...misspelling('/pdf-excel',           '/pdf-to-excel'),
      ...misspelling('/pdf2excel',           '/pdf-to-excel'),
      // pdf-to-jpg variants
      ...misspelling('/pdf-jpg',             '/pdf-to-jpg'),
      ...misspelling('/pdf-image',           '/pdf-to-jpg'),
      ...misspelling('/pdf-to-image',        '/pdf-to-jpg'),
      // jpg-to-pdf variants
      ...misspelling('/jpg-pdf',             '/jpg-to-pdf'),
      ...misspelling('/image-to-pdf',        '/jpg-to-pdf'),
      ...misspelling('/images-to-pdf',       '/jpg-to-pdf'),
      // ocr variants
      ...misspelling('/ocr',                 '/ocr-pdf'),
      ...misspelling('/pdf-ocr',             '/ocr-pdf'),
      // compress-image variants
      ...misspelling('/compress-img',        '/compress-image'),
      ...misspelling('/image-compressor',    '/compress-image'),
      ...misspelling('/resize-image',        '/compress-image'),
      // ppt variants
      ...misspelling('/pdf-ppt',             '/pdf-to-ppt'),
      ...misspelling('/ppt-pdf',             '/ppt-to-pdf'),
      // no-hyphen old-style patterns
      ...misspelling('/pdftojpg',            '/pdf-to-jpg'),
      ...misspelling('/jpgtopdf',            '/jpg-to-pdf'),
      ...misspelling('/pdftoword',           '/pdf-to-word'),
      ...misspelling('/wordtopdf',           '/word-to-pdf'),
      ...misspelling('/mergepdf',            '/merge-pdf'),
      ...misspelling('/splitpdf',            '/split-pdf'),
    ]

    return [
      ...wwwCanonical,
      ...enMisspellings,
    ]
  },

  async headers() {
    return [
      // ── Security + performance headers for all pages ──────────────────────
      {
        source: '/:path*',
        headers: [
          // X-Frame-Options, nosniff, X-XSS-Protection, Referrer-Policy and HSTS are
          // set by nginx (sites-enabled/smallpdf.us). Setting them here too sent each header twice.
          { key: 'X-DNS-Prefetch-Control',  value: 'on' },
          { key: 'Permissions-Policy',       value: 'camera=(), microphone=(), geolocation=()' },
          { key: 'Content-Language',         value: 'en, ja, de, fr, es, it, id, pt, vi, hi, ar, tr, ru, pl, ko, nl, zh-TW, zh-CN' },
        ],
      },
      // ── Immutable cache for Next.js JS/CSS chunks (fingerprinted filenames) ──
      {
        source: '/_next/static/:path*',
        headers: [{ key: 'Cache-Control', value: 'public, max-age=31536000, immutable' }],
      },
      // ── Long cache for static public assets ──────────────────────────────
      {
        source: '/static/:path*',
        headers: [{ key: 'Cache-Control', value: 'public, max-age=31536000, immutable' }],
      },
      // ── Images: cache 7 days ──────────────────────────────────────────────
      {
        source: '/:file(.*\\.(?:jpg|jpeg|png|webp|avif|gif|ico|svg))',
        headers: [{ key: 'Cache-Control', value: 'public, max-age=604800, stale-while-revalidate=86400' }],
      },
      // ── Fonts: cache 1 year ───────────────────────────────────────────────
      {
        source: '/:file(.*\\.(?:woff|woff2|ttf|otf|eot))',
        headers: [{ key: 'Cache-Control', value: 'public, max-age=31536000, immutable' }],
      },
      // ── Sitemap/robots: 24h cache ─────────────────────────────────────────
      {
        source: '/sitemap.xml',
        headers: [{ key: 'Cache-Control', value: 'public, max-age=86400, stale-while-revalidate=3600' }],
      },
      {
        source: '/robots.txt',
        headers: [{ key: 'Cache-Control', value: 'public, max-age=86400' }],
      },
    ]
  },

  webpack: (config, { isServer, dev }) => {
    if (!isServer) {
      config.resolve.fallback = { ...config.resolve.fallback, fs: false, net: false, tls: false }
    }
    // Production-only: split large vendor chunks for better caching
    if (!dev && !isServer) {
      config.optimization.splitChunks = {
        ...config.optimization.splitChunks,
        cacheGroups: {
          ...config.optimization.splitChunks?.cacheGroups,
          // Separate lucide-react into its own chunk (large icon library)
          lucide: {
            name: 'lucide',
            test: /[\\/]node_modules[\\/]lucide-react[\\/]/,
            chunks: 'all',
            priority: 30,
          },
        },
      }
    }
    return config
  },

  experimental: {
    optimizeCss: true,
    scrollRestoration: true,
  },
}

module.exports = nextConfig
