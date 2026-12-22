import { useKoreanCopy } from '../lib/i18n'
import Link from 'next/link'
import { useRouter } from 'next/router'
import { useState } from 'react'
import { ArrowUpRight, Menu, X, Terminal } from 'lucide-react'
import { useAuth } from '../context/AuthContext'

export default function DeveloperShell({ children, dashboard = false }) {
  const ui = useKoreanCopy()
  const { user } = useAuth()
  const { pathname, asPath, locales, locale, push, query } = useRouter()
  const [open, setOpen] = useState(false)
  const links = [
    ['/developers', 'Overview'], ['/developers/docs/start', 'Docs'],
    ['/developers/docs/reference', 'API reference'], ['/developers/docs/libraries', 'SDKs & integrations'], ['/api-pricing', 'Pricing'], ['/status', 'Status'],
  ]
  // Keep the console palette local even when the tools site has a saved dark theme.
  return <div className="min-h-screen bg-white text-slate-950" style={{
    colorScheme: 'light', '--bg-card': '#fff', '--bg-secondary': '#f8fafc',
    '--text-primary': '#111827', '--text-secondary': '#475569',
    '--border-color': '#e2e8f0', '--shadow-color': 'rgba(0,0,0,.08)',
  }}>
    <a href="#main-content" className="sr-only focus:not-sr-only">{ui("Skip to content")}</a>
    <header className="sticky top-0 z-40 border-b border-slate-200 bg-white">
      <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-2 px-4 sm:px-8">
        <Link href="/developers" className="flex items-center gap-2 text-lg font-bold tracking-tight">
          <Terminal size={32} className="rounded-lg bg-emerald-700 p-1.5 text-white"/>
          <span>SmallPDF<span className="text-emerald-700">.us</span> <span className="font-medium text-slate-500">API</span></span>
        </Link>
        <nav aria-label={ui("Developer platform")}
          className={(open ? 'flex' : 'hidden') + ' absolute inset-x-0 top-16 flex-col gap-5 border-b bg-white p-5 text-sm font-medium lg:static lg:flex lg:flex-row lg:items-center lg:border-0 lg:p-0'}>
          {links.map(([href, text]) => <Link key={href} href={href} onClick={() => setOpen(false)}
            className={asPath.split(/[?#]/)[0].replace(/\/$/, '') === href ? 'text-emerald-700' : 'text-slate-600 hover:text-emerald-700'}>{ui(text)}</Link>)}
          <Link className="lg:hidden" href="/">{ui("PDF tools ↗")}</Link>
          {locales?.length > 1 && <select aria-label={ui("Language")} className="w-14 bg-transparent uppercase text-slate-600"
            value={locale} onChange={e => push({ pathname, query }, asPath, { locale: e.target.value })} onClick={e => e.stopPropagation()}>
            {locales.map(l => <option key={l}>{l}</option>)}
          </select>}
        </nav>
        <div className="flex items-center gap-3">
          <Link href={dashboard ? '/account' : '/developers/console/'} className="inline-flex items-center gap-1 rounded-lg bg-slate-950 px-3 py-2 text-xs font-semibold text-white hover:bg-emerald-800 sm:text-sm">
            {dashboard ? ui('Account') : user ? ui('Console') : ui('Sign in')} <ArrowUpRight size={15}/>
          </Link>
          <button aria-label={ui("Navigation")} aria-expanded={open} className="lg:hidden" onClick={() => setOpen(!open)}>{open ? <X/> : <Menu/>}</button>
        </div>
      </div>
    </header>
    <main id="main-content">{children}</main>
    <footer className="mx-auto flex max-w-7xl flex-wrap gap-5 border-t px-6 py-8 text-sm text-slate-600">
      <Link className="mr-auto font-semibold" href="/">{ui("← SmallPDF.us tools")}</Link>
      <Link href="/developers/docs/start">{ui("Documentation")}</Link>
      <Link href="/api-pricing">{ui("API pricing")}</Link>
      <Link href="/status">{ui("API status")}</Link>
    </footer>
  </div>
}
