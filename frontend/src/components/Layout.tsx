import { useEffect, useState } from 'react'
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom'
import { discoveryApi } from '../api'
import { useAuth } from '../auth/AuthContext'
import { isRtl, t, type MessageKey } from '../i18n'
import { Button } from './ui'

export default function Layout() {
  const { user, logout } = useAuth()
  const [menu, setMenu] = useState(false)
  const [dark, setDark] = useState(() => localStorage.getItem('lf_theme') === 'dark')
  const location = useLocation()
  const lang = user?.preferred_language ?? 'en'
  const tr = (k: MessageKey) => t(k, lang)
  const [unreadNotifs, setUnreadNotifs] = useState(0)

  useEffect(() => {
    document.documentElement.classList.toggle('dark', dark)
    localStorage.setItem('lf_theme', dark ? 'dark' : 'light')
  }, [dark])

  useEffect(() => {
    const titles: Record<string, string> = {
      '/': 'Lost & Found — Precision Ledger',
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
    `block whitespace-nowrap rounded-lg px-3 py-1.5 text-sm font-medium transition ${
      isActive
        ? 'bg-[#CCFBF1] text-[#0F766E] dark:bg-[#123C3B] dark:text-[#2DD4BF]'
        : 'text-[#64748B] hover:text-[#0F172A] dark:text-[#94A3B8] dark:hover:text-[#F1F5F9]'
    }`
  const staff = user && (user.role === 'moderator' || user.role === 'admin')

  return (
    <div className="flex min-h-screen flex-col">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-lg focus:bg-[#0F766E] focus:px-4 focus:py-2 focus:text-sm focus:font-semibold focus:text-white"
      >
        Skip to content
      </a>
      <header className="sticky top-0 z-30 border-b border-[#E2E8F0] bg-white/90 backdrop-blur-sm transition-colors duration-200 dark:border-[#263449] dark:bg-[#080F1C]/90">
        <div className="mx-auto flex h-16 max-w-[1200px] items-center justify-between gap-4 px-4 sm:px-6">
          <Link to="/" className="flex shrink-0 items-center gap-2.5">
            <span className="flex size-8 items-center justify-center rounded-lg bg-[#0F766E] text-white dark:bg-[#2DD4BF] dark:text-[#080F1C]">
              <svg className="size-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M21 21l-5.197-5.197m0 0A7.5 7.5 0 105.196 5.196a7.5 7.5 0 0010.607 10.607z" />
              </svg>
            </span>
            <span className="text-[16px] font-semibold tracking-tight text-[#0F172A] dark:text-[#F1F5F9]">Lost &amp; Found</span>
            <span className="hidden items-center rounded-full bg-[#CCFBF1] px-2 py-0.5 text-[11px] font-medium text-[#0F766E] sm:inline-flex dark:bg-[#123C3B] dark:text-[#2DD4BF]">
              Privacy-First
            </span>
          </Link>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setDark((d) => !d)}
              aria-label="Toggle color theme"
              className="flex size-9 items-center justify-center rounded-lg border border-[#E2E8F0] bg-white text-[#64748B] transition hover:text-[#0F172A] dark:border-[#263449] dark:bg-[#111C2E] dark:text-[#94A3B8] dark:hover:text-[#F1F5F9]"
            >
              {dark ? (
                <svg className="size-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M12 3v2.25m6.364.386l-1.591 1.591M21 12h-2.25m-.386 6.364l-1.591-1.591M12 18.75V21m-4.773-4.227l-1.591 1.591M5.25 12H3m4.227-4.773L5.636 5.636M15.75 12a3.75 3.75 0 11-7.5 0 3.75 3.75 0 017.5 0z" />
                </svg>
              ) : (
                <svg className="size-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M21.752 15.002A9.718 9.718 0 0118 15.75c-5.385 0-9.75-4.365-9.75-9.75 0-1.33.266-2.597.748-3.752A9.753 9.753 0 003 11.25C3 16.635 7.365 21 12.75 21a9.753 9.753 0 009.002-5.998z" />
                </svg>
              )}
            </button>
            <button
              className="rounded-lg border border-[#E2E8F0] px-3 py-1.5 text-sm font-medium md:hidden dark:border-[#263449]"
              aria-expanded={menu}
              aria-controls="main-nav"
              onClick={() => setMenu((m) => !m)}
            >
              Menu
            </button>
          </div>

          <nav
            id="main-nav"
            aria-label="Main"
            className={`${menu ? 'flex' : 'hidden'} absolute left-0 right-0 top-16 z-20 flex-col gap-1 border-b border-[#E2E8F0] bg-white p-4 md:static md:flex md:flex-row md:items-center md:border-0 md:bg-transparent md:p-0 dark:border-[#263449] dark:bg-[#080F1C] md:dark:bg-transparent`}
            onClick={() => setMenu(false)}
          >
            <NavLink to="/search" className={link}>{tr('nav.search')}</NavLink>
            <NavLink to="/report/found" className={link}>{tr('nav.reportFound')}</NavLink>
            <NavLink to="/report/lost" className={link}>{tr('nav.reportLost')}</NavLink>
            {user ? (
              <>
                <NavLink to="/my/reports" className={link}>{tr('nav.myReports')}</NavLink>
                <NavLink to="/my/claims" className={link}>{tr('nav.myClaims')}</NavLink>
                <NavLink to="/saved" className={link}>{tr('nav.saved')}</NavLink>
                <NavLink to="/messages" className={link}>{tr('nav.messages')}</NavLink>
                <NavLink to="/notifications" className={link}>
                  {tr('nav.notifications')}
                  {unreadNotifs > 0 && (
                    <span className="ml-1 inline-flex items-center rounded-full bg-[#0F766E] px-1.5 py-0.5 text-xs text-white dark:bg-[#2DD4BF] dark:text-[#080F1C]">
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
                <Link
                  to="/register"
                  className="whitespace-nowrap rounded-lg bg-[#0F766E] px-3.5 py-2 text-center text-[13px] font-semibold text-white transition hover:opacity-90 dark:bg-[#2DD4BF] dark:text-[#080F1C]"
                >
                  {tr('nav.createAccount')}
                </Link>
              </>
            ) : null}
          </nav>
        </div>
      </header>

      <main id="main-content" tabIndex={-1} className="mx-auto w-full max-w-[1200px] flex-1 px-4 py-8 sm:px-6 focus:outline-none">
        <Outlet />
      </main>

      <footer className="border-t border-[#E2E8F0] bg-white transition-colors duration-200 dark:border-[#263449] dark:bg-[#111C2E]">
        <div className="mx-auto flex max-w-[1200px] flex-col items-center justify-between gap-4 px-4 py-8 text-[13px] text-[#64748B] sm:flex-row sm:px-6 dark:text-[#94A3B8]">
          <span className="font-semibold text-[#0F172A] dark:text-[#F1F5F9]">Lost &amp; Found · Privacy-first global recovery</span>
          <nav aria-label="Footer" className="flex flex-wrap items-center gap-6">
            <Link to="/how-it-works" className="hover:text-[#0F172A] dark:hover:text-[#F1F5F9]">{tr('footer.howItWorks')}</Link>
            <Link to="/safety" className="hover:text-[#0F172A] dark:hover:text-[#F1F5F9]">{tr('footer.safety')}</Link>
            <Link to="/about" className="hover:text-[#0F172A] dark:hover:text-[#F1F5F9]">{tr('footer.about')}</Link>
            <Link to="/faq" className="hover:text-[#0F172A] dark:hover:text-[#F1F5F9]">{tr('footer.faq')}</Link>
            <Link to="/contact" className="hover:text-[#0F172A] dark:hover:text-[#F1F5F9]">{tr('footer.contact')}</Link>
            <Link to="/terms" className="hover:text-[#0F172A] dark:hover:text-[#F1F5F9]">{tr('footer.terms')}</Link>
            <Link to="/privacy" className="hover:text-[#0F172A] dark:hover:text-[#F1F5F9]">{tr('footer.privacy')}</Link>
          </nav>
        </div>
      </footer>
    </div>
  )
}
