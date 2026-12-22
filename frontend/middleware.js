import { NextResponse } from 'next/server'
import { redirects } from './lib/localizedRoutes.cjs'

// NextURL separates the locale and preserves search params and data requests.
export function middleware(request) {
  const url = request.nextUrl.clone()
  if (url.locale === 'en') return NextResponse.next()
  const prefix = '/' + url.locale
  const path = prefix + url.pathname.replace(/\/$/, '')
  const target = redirects.get(path)
  if (!target) return NextResponse.next()
  url.pathname = target.slice(prefix.length) + '/'
  return NextResponse.redirect(url, 308)
}

// Require a slug so Next.js serves the locale homepages directly.
export const config = { matcher: ['/((?!api/|_next/static|_next/image|.*\\..*).+)'] }
