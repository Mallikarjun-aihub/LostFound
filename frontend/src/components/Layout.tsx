import { useEffect, useState } from 'react'
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom'
import { api, discoveryApi } from '../api'
import { useAuth } from '../auth/AuthContext'
import { isRtl, t, type MessageKey } from '../i18n'
import { Button } from './ui'

function VerifyBanner() {
  const { user } = useAuth()
  const [state, setState] = useState<'idle' | 'sending' | 'sent' | 'error'>('idle')
  if (!user || user.email_verified) return null

  async function resend() {
    setState('sending')
    try {
      await api.resendVerification()
      setState('sent')
    } catch {
      setState('error')
    }
  }

  return (
    <div className="border-b border-amber-200 bg-amber-50 px-4 py-2 text-sm text-amber-900">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-2">
        <span>
          <strong>Verify your email</strong> to publish reports and submit claims. Check your inbox for the link.
        </span>
        {state === 'sent' ? (
          <span>Sent. Check your inbox.</span>
        ) : (
          <button onClick={resend} disabled={state === 'sending'} className="font-semibold underline">
            {state === 'error' ? 'Failed, try again' : 'Resend email'}
          </button>
        )}
      </div>
    </div>
  )
}

export default function Layout() {
  const { user, logout } = useAuth()
  const [menu, setMenu] = useState(false)
  const location = useLocation()
  const lang = user?.preferred_language ?? 'en'
  const tr = (k: MessageKey) => t(k, lang)
  const [unreadNotifs, setUnreadNotifs] = useState(0)

  useEffect(() => {
    const titles: Record<string, string> = {
      '/': 'Lost & Found — Report, Find & Return Belongings',
      '/search': 'Search Listings · Lost & Found',
      '/report/lost': 'Report Lost Item · Lost & Found',
      '/report/found': 'Report Found Item · Lost & Found',
      '/login': 'Sign In · Lost & Found',
      '/register': 'Create Account · Lost & Found',
      '/how-it-works': 'How It Works · Lost & Found',
      '/safety': 'Safety Guide · Lost & Found',
      '/about': 'About · Lost & Found',
      '/faq': 'Help & FAQ · Lost & Found',
      '/contact': 'Contact · Lost & Found',
      '/terms': 'Terms of Service · Lost & Found',
      '/privacy': 'Privacy Notice · Lost & Found',
      '/messages': 'Messages · Lost & Found',
      '/saved': 'Saved · Lost & Found',
      '/notifications': 'Notifications · Lost & Found',
      '/organizations': 'Organizations · Lost & Found',
      '/settings': 'Settings · Lost & Found',
    }
    document.title = titles[location.pathname] ?? 'Lost & Found'
  }, [location.pathname])

  useEffect(() => {
    document.documentElement.dir = isRtl(lang) ? 'rtl' : 'ltr'
    document.documentElement.lang = lang
  }, [lang])

  useEffect(() => {
    if (!user) { setUnreadNotifs(0); return }
    let active = true
    const load = () => discoveryApi.notifications(true).then((r) => active && setUnreadNotifs(r.unread_count)).catch(() => {})
    load()
    const id = setInterval(load, 20000)
    return () => { active = false; clearInterval(id) }
  }, [user])
  const link = ({ isActive }: { isActive: boolean }) =>
    `block rounded-md px-3 py-2 text-sm font-medium ${isActive ? 'text-brand-700' : 'text-slate-700 hover:text-slate-900'}`
  const staff = user && (user.role === 'moderator' || user.role === 'admin')

  return (
    <div className="flex min-h-screen flex-col">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-lg focus:bg-brand-700 focus:px-4 focus:py-2 focus:text-sm focus:font-semibold focus:text-white"
      >
        Skip to content
      </a>
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-4 py-3">
          <Link to="/" className="text-lg font-bold tracking-tight text-brand-700">
            Lost &amp; Found
          </Link>
          <button
            className="rounded-md px-3 py-2 text-sm font-medium ring-1 ring-slate-300 md:hidden"
            aria-expanded={menu}
            aria-controls="main-nav"
            onClick={() => setMenu((m) => !m)}
          >
            Menu
          </button>
          <nav
            id="main-nav"
            aria-label="Main"
            className={`${menu ? 'flex' : 'hidden'} absolute left-0 right-0 top-14 z-10 flex-col gap-1 border-b border-slate-200 bg-white p-4 md:static md:flex md:flex-row md:items-center md:border-0 md:p-0`}
            onClick={() => setMenu(false)}
          >
            <NavLink to="/search" className={link}>{tr('nav.search')}</NavLink>
            <NavLink to="/report/lost" className={link}>{tr('nav.reportLost')}</NavLink>
            <NavLink to="/report/found" className={link}>{tr('nav.reportFound')}</NavLink>
            {user ? (
              <>
                <NavLink to="/my/reports" className={link}>{tr('nav.myReports')}</NavLink>
                <NavLink to="/my/claims" className={link}>{tr('nav.myClaims')}</NavLink>
                <NavLink to="/saved" className={link}>{tr('nav.saved')}</NavLink>
                <NavLink to="/messages" className={link}>{tr('nav.messages')}</NavLink>
                <NavLink to="/notifications" className={link}>
                  {tr('nav.notifications')}
                  {unreadNotifs > 0 && (
                    <span className="ml-1 inline-flex items-center rounded-full bg-brand-700 px-1.5 py-0.5 text-xs text-white">
                      {unreadNotifs}
                    </span>
                  )}
                </NavLink>
                <NavLink to="/organizations" className={link}>{tr('nav.orgs')}</NavLink>
                {staff && <NavLink to="/admin" className={link}>{tr('nav.admin')}</NavLink>}
                <NavLink to="/settings" className={link}>{user.display_name}</NavLink>
                <Button variant="secondary" onClick={() => void logout()}>{tr('nav.signOut')}</Button>
              </>
            ) : user === null ? (
              <>
                <NavLink to="/login" className={link}>{tr('nav.signIn')}</NavLink>
                <Link to="/register" className="rounded-lg bg-brand-700 px-4 py-2 text-center text-sm font-semibold text-white hover:bg-brand-800">
                  {tr('nav.createAccount')}
                </Link>
              </>
            ) : null}
          </nav>
        </div>
      </header>
      <VerifyBanner />
      <main id="main-content" className="mx-auto w-full max-w-6xl flex-1 px-4 py-8">
        <Outlet />
      </main>
      <footer className="border-t border-slate-200 bg-white">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-5 text-sm text-slate-600">
          <span>© Lost &amp; Found (working title)</span>
          <nav aria-label="Footer" className="flex flex-wrap gap-4">
            <Link to="/how-it-works" className="hover:underline">{tr('footer.howItWorks')}</Link>
            <Link to="/safety" className="hover:underline">{tr('footer.safety')}</Link>
            <Link to="/about" className="hover:underline">{tr('footer.about')}</Link>
            <Link to="/faq" className="hover:underline">{tr('footer.faq')}</Link>
            <Link to="/contact" className="hover:underline">{tr('footer.contact')}</Link>
            <Link to="/terms" className="hover:underline">{tr('footer.terms')}</Link>
            <Link to="/privacy" className="hover:underline">{tr('footer.privacy')}</Link>
          </nav>
        </div>
      </footer>
    </div>
  )
}
