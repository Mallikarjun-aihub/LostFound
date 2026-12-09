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
    <div className="space-y-14">
      <section className="mx-auto max-w-3xl pt-6 text-center">
        <h1 className="text-4xl font-bold tracking-tight sm:text-5xl">{t('home.title', lang)}</h1>
        <p className="mt-4 text-lg text-slate-600">{t('home.subtitle', lang)}</p>
        <form onSubmit={onSearch} role="search" className="mx-auto mt-8 flex max-w-xl gap-2">
          <label htmlFor="home-search" className="sr-only">{t('home.searchPlaceholder', lang)}</label>
          <input
            id="home-search" value={q} onChange={(e) => setQ(e.target.value)} maxLength={100}
            placeholder={t('home.searchPlaceholder', lang)}
            className="min-w-0 flex-1 rounded-lg border border-slate-300 bg-white px-4 py-3 shadow-sm"
          />
          <button className="rounded-lg bg-brand-700 px-5 py-3 text-sm font-semibold text-white hover:bg-brand-800">
            {t('home.searchButton', lang)}
          </button>
        </form>
        <div className="mt-6 flex flex-wrap justify-center gap-3">
          <Link to="/report/lost" className="rounded-lg bg-rose-700 px-5 py-3 text-sm font-semibold text-white hover:bg-rose-800">
            I lost something
          </Link>
          <Link to="/report/found" className="rounded-lg bg-white px-5 py-3 text-sm font-semibold ring-1 ring-slate-300 hover:bg-slate-50">
            I found something
          </Link>
        </div>
      </section>

      <section aria-labelledby="recent-h">
        <div className="mb-4 flex items-baseline justify-between">
          <h2 id="recent-h" className="text-2xl font-bold tracking-tight">{t('home.recent', lang)}</h2>
          <Link to="/search" className="text-sm font-semibold text-brand-700 underline">View all</Link>
        </div>
        {recent.loading ? <Spinner /> : recent.data && recent.data.items.length > 0 ? (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {recent.data.items.map((i) => <ItemCard key={i.id} item={i} timeZone={tz} />)}
          </div>
        ) : (
          <p className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center text-slate-600">
            No reports yet. Be the first to report a lost or found item.
          </p>
        )}
      </section>

      <section aria-labelledby="cat-h">
        <h2 id="cat-h" className="mb-4 text-2xl font-bold tracking-tight">{t('home.categories', lang)}</h2>
        <div className="flex flex-wrap gap-2">
          {cats.data?.filter((c) => c.parent_id === null && !c.is_blocked).map((c) => (
            <Link key={c.id} to={`/search?category_id=${c.id}`}
              className="rounded-full bg-white px-4 py-2 text-sm font-medium ring-1 ring-slate-300 hover:bg-brand-50">
              {c.name}
            </Link>
          ))}
        </div>
      </section>

      <section aria-labelledby="how-h" className="grid gap-6 md:grid-cols-3">
        <h2 id="how-h" className="sr-only">{t('home.how', lang)}</h2>
        {[
          ['1. Report', 'Describe what you lost or found. Keep identifying details private; you decide what is public.'],
          ['2. Match', 'Search by keyword, place and date. Finders can also message owners through the platform.'],
          ['3. Verify and return', 'Claims are checked with private questions. Hand over in a public, staffed place.'],
        ].map(([h, p]) => (
          <div key={h} className="rounded-2xl bg-white p-6 shadow-sm ring-1 ring-slate-200">
            <h3 className="font-semibold">{h}</h3>
            <p className="mt-2 text-sm text-slate-600">{p}</p>
          </div>
        ))}
      </section>

      <section aria-labelledby="safe-h" className="rounded-2xl bg-brand-50 p-6 ring-1 ring-brand-100">
        <h2 id="safe-h" className="text-xl font-bold">{t('home.safety', lang)}</h2>
        <p className="mt-2 text-sm text-slate-700">
          Your email and phone number are never shown. Exact locations stay approximate. Ownership is proven with details only the
          real owner knows. <Link to="/safety" className="font-semibold text-brand-700 underline">Read our safety guide</Link>.
        </p>
      </section>

      {stats.data && (
        <section aria-labelledby="impact-h">
          <h2 id="impact-h" className="mb-4 text-2xl font-bold tracking-tight">{t('home.impact', lang)}</h2>
          <dl className="grid grid-cols-3 gap-4 text-center">
            {[['Active lost reports', stats.data.active_lost], ['Active found reports', stats.data.active_found], ['Items returned', stats.data.returned]].map(([l, n]) => (
              <div key={String(l)} className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200">
                <dd className="text-3xl font-bold text-brand-700">{n}</dd>
                <dt className="mt-1 text-sm text-slate-600">{l}</dt>
              </div>
            ))}
          </dl>
        </section>
      )}
    </div>
  )
}
