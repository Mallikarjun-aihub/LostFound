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
  const recent = useApi(() => reports.search({ sort: 'newest', page_size: '6' }), [])
  const cats = useApi(() => reports.categories(), [])
  const stats = useApi(() => reports.publicStats(), [])
  const tz = user?.preferred_timezone ?? 'UTC'

  function onSearch(e: FormEvent) {
    e.preventDefault()
    navigate(`/search${q.trim() ? `?q=${encodeURIComponent(q.trim())}` : ''}`)
  }

  return (
    <div className="space-y-16">
      <section className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-brand-50 via-white to-sky-50 px-6 py-12 text-center shadow-sm ring-1 ring-slate-200/80 sm:px-10 sm:py-16">
        <div className="mx-auto max-w-3xl">
          <span className="inline-flex items-center gap-2 rounded-full bg-white px-3.5 py-1 text-xs font-semibold text-brand-800 shadow-xs ring-1 ring-brand-200">
            <span className="size-2 rounded-full bg-brand-600" />
            Privacy-first · Global Lost &amp; Found
          </span>
          <h1 className="mt-5 text-4xl font-extrabold tracking-tight text-slate-900 sm:text-5xl">
            {t('home.title', lang)}
          </h1>
          <p className="mx-auto mt-4 max-w-2xl text-lg text-slate-600">{t('home.subtitle', lang)}</p>

          <form onSubmit={onSearch} role="search" className="mx-auto mt-8 flex max-w-xl gap-2 rounded-2xl bg-white p-1.5 shadow-md shadow-slate-200/70 ring-1 ring-slate-200">
            <label htmlFor="home-search" className="sr-only">{t('home.searchPlaceholder', lang)}</label>
            <input
              id="home-search" value={q} onChange={(e) => setQ(e.target.value)} maxLength={100}
              placeholder={t('home.searchPlaceholder', lang)}
              className="min-w-0 flex-1 rounded-xl bg-transparent px-4 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none"
            />
            <button className="rounded-xl bg-brand-700 px-6 py-2.5 text-sm font-semibold text-white shadow-xs transition hover:bg-brand-800 active:scale-[0.99]">
              {t('home.searchButton', lang)}
            </button>
          </form>

          <div className="mt-7 flex flex-wrap justify-center gap-3">
            <Link to="/report/lost" className="inline-flex items-center gap-2 rounded-xl bg-rose-700 px-5 py-3 text-sm font-semibold text-white shadow-sm transition hover:bg-rose-800 active:scale-[0.99]">
              I lost something
            </Link>
            <Link to="/report/found" className="inline-flex items-center gap-2 rounded-xl bg-white px-5 py-3 text-sm font-semibold text-slate-800 shadow-xs ring-1 ring-slate-300 transition hover:bg-slate-50 active:scale-[0.99]">
              I found something
            </Link>
          </div>
        </div>
      </section>

      <section aria-labelledby="recent-h">
        <div className="mb-5 flex items-baseline justify-between">
          <h2 id="recent-h" className="text-2xl font-bold tracking-tight text-slate-900">{t('home.recent', lang)}</h2>
          <Link to="/search" className="text-sm font-semibold text-brand-700 hover:underline">View all →</Link>
        </div>
        {recent.loading ? <Spinner /> : recent.data && recent.data.items.length > 0 ? (
          <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {recent.data.items.map((i) => <ItemCard key={i.id} item={i} timeZone={tz} />)}
          </div>
        ) : (
          <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center">
            <p className="font-medium text-slate-700">No reports yet.</p>
            <p className="mt-1 text-sm text-slate-500">Be the first to report a lost or found item.</p>
          </div>
        )}
      </section>

      <section aria-labelledby="cat-h">
        <h2 id="cat-h" className="mb-4 text-2xl font-bold tracking-tight text-slate-900">{t('home.categories', lang)}</h2>
        <div className="flex flex-wrap gap-2.5">
          {cats.data?.filter((c) => c.parent_id === null && !c.is_blocked).map((c) => (
            <Link key={c.id} to={`/search?category_id=${c.id}`}
              className="rounded-full bg-white px-4 py-2 text-sm font-medium text-slate-700 shadow-xs ring-1 ring-slate-200 transition hover:-translate-y-0.5 hover:bg-brand-50 hover:text-brand-800 hover:ring-brand-200">
              {c.name}
            </Link>
          ))}
        </div>
      </section>

      <section aria-labelledby="how-h" className="grid gap-6 md:grid-cols-3">
        <h2 id="how-h" className="sr-only">{t('home.how', lang)}</h2>
        {[
          ['1', 'Report', 'Describe what you lost or found in under a minute. Keep private details hidden.'],
          ['2', 'Discover & Match', 'Search by keyword, city, or map. Get automatic potential-match suggestions.'],
          ['3', 'Contact & Return', 'Message privately in-app without sharing phone or email, then mark as returned.'],
        ].map(([num, h, p]) => (
          <div key={h} className="rounded-2xl bg-white p-6 shadow-sm ring-1 ring-slate-200/80 transition hover:shadow-md">
            <span className="inline-flex size-8 items-center justify-center rounded-lg bg-brand-100 text-sm font-bold text-brand-800">
              {num}
            </span>
            <h3 className="mt-4 text-base font-semibold text-slate-900">{h}</h3>
            <p className="mt-2 text-sm leading-relaxed text-slate-600">{p}</p>
          </div>
        ))}
      </section>

      <section aria-labelledby="safe-h" className="flex flex-wrap items-center justify-between gap-4 rounded-2xl bg-gradient-to-r from-brand-50 to-teal-50/60 p-6 ring-1 ring-brand-200/70 sm:p-8">
        <div className="max-w-2xl">
          <h2 id="safe-h" className="text-xl font-bold text-slate-900">{t('home.safety', lang)}</h2>
          <p className="mt-2 text-sm leading-relaxed text-slate-700">
            Your email and phone number are never shown. Exact locations stay approximate, and photo GPS metadata is stripped automatically.
          </p>
        </div>
        <Link to="/safety" className="rounded-xl bg-white px-4 py-2.5 text-sm font-semibold text-brand-800 shadow-xs ring-1 ring-brand-200 transition hover:bg-brand-50">
          Read our safety guide
        </Link>
      </section>

      {stats.data && (
        <section aria-labelledby="impact-h">
          <h2 id="impact-h" className="mb-4 text-2xl font-bold tracking-tight text-slate-900">{t('home.impact', lang)}</h2>
          <dl className="grid gap-4 text-center sm:grid-cols-3">
            {[
              ['Active lost reports', stats.data.active_lost, 'text-rose-700'],
              ['Active found reports', stats.data.active_found, 'text-brand-700'],
              ['Items returned', stats.data.returned, 'text-emerald-700'],
            ].map(([l, n, color]) => (
              <div key={String(l)} className="rounded-2xl bg-white p-6 shadow-sm ring-1 ring-slate-200/80">
                <dd className={`text-3xl font-extrabold ${color}`}>{n}</dd>
                <dt className="mt-1 text-sm font-medium text-slate-600">{l}</dt>
              </div>
            ))}
          </dl>
        </section>
      )}
    </div>
  )
}
