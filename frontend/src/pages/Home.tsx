import { useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { reports } from '../api'
import { useAuth } from '../auth/AuthContext'
import { ItemCard, Spinner } from '../components/shared'
import { t } from '../i18n'
import { useApi } from '../useApi'

export default function Home() {
  const { user } = useAuth()
  const navigate = useNavigate()
  const lang = user?.preferred_language ?? 'en'
  const [q, setQ] = useState('')
  const [city, setCity] = useState('')
  const recent = useApi(() => reports.search({ sort: 'newest', page_size: '8' }), [])
  const cats = useApi(() => reports.categories(), [])
  const stats = useApi(() => reports.publicStats(), [])
  const tz = user?.preferred_timezone ?? 'UTC'

  function onSearch(e: FormEvent) {
    e.preventDefault()
    const u = new URLSearchParams()
    if (q.trim()) u.set('q', q.trim())
    if (city.trim()) u.set('city', city.trim())
    const qs = u.toString()
    navigate(`/search${qs ? `?${qs}` : ''}`)
  }

  const topCategories = cats.data?.filter((c) => c.parent_id === null && !c.is_blocked) ?? []

  return (
    <div className="-mt-8">
      {/* Light-Mint Subtle Gradient Hero with Dual-Input Search */}
      <section className="-mx-4 border-b border-[#E2E8F0] bg-gradient-to-b from-[#ECFDF5] to-[#F8FAFC] px-4 py-14 sm:-mx-6 sm:px-6 sm:py-16 lg:-mx-8 lg:px-8">
        <div className="mx-auto flex max-w-4xl flex-col items-center gap-6 text-center">
          <h1 className="font-display text-3xl font-bold tracking-tight text-[#0F172A] sm:text-5xl sm:leading-[1.12]">
            {t('home.title', lang)}
          </h1>
          <p className="max-w-2xl text-base leading-relaxed text-[#64748B] sm:text-[17px]">
            {t('home.subtitle', lang)}
          </p>

          {/* Dual-Input Search Bar (Item + Approximate Location) */}
          <form
            onSubmit={onSearch}
            role="search"
            className="flex w-full max-w-3xl flex-col items-stretch gap-2 rounded-2xl border border-[#CBD5E1] bg-white p-2 shadow-xs transition-colors focus-within:border-[#0F766E] md:flex-row md:items-center"
          >
            <div className="flex flex-1 items-center gap-2.5 px-3 py-2">
              <svg className="size-5 shrink-0 text-[#0F766E]" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M21 21l-5.197-5.197m0 0A7.5 7.5 0 105.196 5.196a7.5 7.5 0 0010.607 10.607z" />
              </svg>
              <label htmlFor="home-search" className="sr-only">{t('home.searchPlaceholder', lang)}</label>
              <input
                id="home-search"
                type="search"
                value={q}
                onChange={(e) => setQ(e.target.value)}
                maxLength={100}
                placeholder={t('home.searchPlaceholder', lang)}
                className="w-full border-0 bg-transparent p-0 text-[15px] text-[#0F172A] placeholder:text-[#64748B] focus:outline-none"
              />
            </div>

            <div className="hidden h-8 w-px bg-[#E2E8F0] md:block" aria-hidden="true" />

            <div className="flex flex-1 items-center gap-2.5 border-t border-[#E2E8F0] px-3 py-2 md:border-t-0">
              <svg className="size-5 shrink-0 text-[#64748B]" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M15 10.5a3 3 0 11-6 0 3 3 0 016 0z" />
                <path strokeLinecap="round" strokeLinejoin="round" d="M19.5 10.5c0 7.142-7.5 11.25-7.5 11.25S4.5 17.642 4.5 10.5a7.5 7.5 0 1115 0z" />
              </svg>
              <label htmlFor="home-city" className="sr-only">City or neighborhood</label>
              <input
                id="home-city"
                type="text"
                value={city}
                onChange={(e) => setCity(e.target.value)}
                maxLength={80}
                placeholder="City, station, or neighbourhood..."
                className="w-full border-0 bg-transparent p-0 text-[15px] text-[#0F172A] placeholder:text-[#64748B] focus:outline-none"
              />
            </div>

            <button
              type="submit"
              className="shrink-0 whitespace-nowrap rounded-xl bg-[#0F766E] px-6 py-3 text-sm font-semibold text-white transition hover:bg-[#0D645D]"
            >
              {t('home.searchButton', lang)}
            </button>
          </form>

          {/* Quick Action Row */}
          <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
            <Link
              to="/report/lost"
              className="inline-flex items-center gap-2 whitespace-nowrap rounded-lg bg-[#0F766E] px-5 py-3 text-sm font-semibold text-white transition hover:bg-[#0D645D]"
            >
              I Lost Something
            </Link>
            <Link
              to="/report/found"
              className="inline-flex items-center gap-2 whitespace-nowrap rounded-lg border border-[#CBD5E1] bg-white px-5 py-3 text-sm font-semibold text-[#0F172A] transition hover:bg-[#F1F5F9]"
            >
              I Found Something
            </Link>
          </div>
        </div>
      </section>

      {/* Browse by Category Pill Strip */}
      {topCategories.length > 0 && (
        <section aria-labelledby="cat-h" className="-mx-4 border-b border-[#E2E8F0] bg-white px-4 py-5 sm:-mx-6 sm:px-6 lg:-mx-8 lg:px-8">
          <h2 id="cat-h" className="sr-only">{t('home.categories', lang)}</h2>
          <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-center gap-2">
            {topCategories.map((c, idx) => (
              <Link
                key={c.id}
                to={`/search?category_id=${c.id}`}
                className={`inline-flex items-center whitespace-nowrap rounded-full px-4 py-2 text-[13px] font-medium transition ${
                  idx === 0
                    ? 'bg-[#ECFDF5] text-[#0F766E] hover:bg-[#D1FAE5]'
                    : 'border border-[#E2E8F0] bg-white text-[#0F172A] hover:border-[#0F766E] hover:bg-[#ECFDF5]'
                }`}
              >
                {c.name}
              </Link>
            ))}
          </div>
        </section>
      )}

      {/* Recently Reported */}
      <section aria-labelledby="recent-h" className="py-12 sm:py-16">
        <div className="mb-8 flex items-end justify-between gap-4">
          <div>
            <h2 id="recent-h" className="font-display text-2xl font-bold tracking-tight text-[#0F172A] sm:text-3xl">
              {t('home.recent', lang)}
            </h2>
            <p className="mt-1 text-[15px] text-[#64748B]">
              Verified community reports with approximate privacy-safe locations.
            </p>
          </div>
          <Link to="/search" className="shrink-0 whitespace-nowrap text-sm font-semibold text-[#0F766E] hover:text-[#0D645D]">
            See all listings →
          </Link>
        </div>

        {recent.loading ? (
          <Spinner />
        ) : recent.data && recent.data.items.length > 0 ? (
          <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-4">
            {recent.data.items.map((i) => <ItemCard key={i.id} item={i} timeZone={tz} />)}
          </div>
        ) : (
          <div className="rounded-xl border border-dashed border-[#E2E8F0] bg-white p-10 text-center">
            <p className="font-medium text-[#0F172A]">No reports yet.</p>
            <p className="mt-1 text-sm text-[#64748B]">Be the first to report a lost or found item.</p>
          </div>
        )}
      </section>

      {/* How It Works (Clean 3-column open layout on white band) */}
      <section aria-labelledby="safe-h" className="-mx-4 -mb-8 border-t border-[#E2E8F0] bg-white px-4 py-14 sm:-mx-6 sm:px-6 sm:py-16 lg:-mx-8 lg:px-8">
        <div className="mx-auto max-w-7xl">
          <div className="mb-10 flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
            <div>
              <h2 id="safe-h" className="font-display text-2xl font-bold tracking-tight text-[#0F172A] sm:text-3xl">
                {t('home.how', lang)}
              </h2>
              <p className="mt-1 text-[15px] text-[#64748B]">
                Built for safe recovery — zero phone or email exposure, automatic EXIF GPS stripping.
              </p>
            </div>
            {stats.data && (
              <div className="flex flex-wrap items-center gap-5 font-mono text-xs text-[#64748B]">
                <span><strong className="text-[#0F172A]">{stats.data.active_lost}</strong> active lost</span>
                <span><strong className="text-[#0F172A]">{stats.data.active_found}</strong> active found</span>
                <span><strong className="text-[#0F766E]">{stats.data.returned}</strong> returned</span>
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 gap-8 md:grid-cols-3">
            <div className="flex flex-col gap-2.5">
              <div className="flex size-10 items-center justify-center rounded-xl bg-[#ECFDF5] text-[#0F766E]">
                <svg className="size-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M12 9v6m3-3H9m12 0a9 9 0 11-18 0 9 9 0 0118 0z" />
                </svg>
              </div>
              <h3 className="text-lg font-semibold text-[#0F172A]">Report an item</h3>
              <p className="text-[15px] leading-relaxed text-[#64748B]">
                Share a photo, category, and approximate location where the item was lost or found.
              </p>
            </div>

            <div className="flex flex-col gap-2.5">
              <div className="flex size-10 items-center justify-center rounded-xl bg-[#ECFDF5] text-[#0F766E]">
                <svg className="size-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M21 21l-5.197-5.197m0 0A7.5 7.5 0 105.196 5.196a7.5 7.5 0 0010.607 10.607z" />
                </svg>
              </div>
              <h3 className="text-lg font-semibold text-[#0F172A]">Search and discover</h3>
              <p className="text-[15px] leading-relaxed text-[#64748B]">
                Browse nearby reports with filters for date, category, and status, or inspect potential matches.
              </p>
            </div>

            <div className="flex flex-col gap-2.5">
              <div className="flex size-10 items-center justify-center rounded-xl bg-[#ECFDF5] text-[#0F766E]">
                <svg className="size-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M9 12.75L11.25 15 15 9.75M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
                </svg>
              </div>
              <h3 className="text-lg font-semibold text-[#0F172A]">Connect and return</h3>
              <p className="text-[15px] leading-relaxed text-[#64748B]">
                Message privately in-app without sharing contact info, verify ownership, and confirm handover.
              </p>
            </div>
          </div>
        </div>
      </section>
    </div>
  )
}
