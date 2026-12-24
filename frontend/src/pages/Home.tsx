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
  const [typeFilter, setTypeFilter] = useState('')
  const recent = useApi(() => reports.search({ sort: 'newest', page_size: '8' }), [])
  const cats = useApi(() => reports.categories(), [])
  const stats = useApi(() => reports.publicStats(), [])
  const tz = user?.preferred_timezone ?? 'UTC'

  function onSearch(e: FormEvent) {
    e.preventDefault()
    const u = new URLSearchParams()
    if (q.trim()) u.set('q', q.trim())
    if (typeFilter) u.set('type', typeFilter)
    const qs = u.toString()
    navigate(`/search${qs ? `?${qs}` : ''}`)
  }

  return (
    <div className="space-y-14">
      {/* Asymmetric Architectural Hero (Precision Ledger) */}
      <section className="rounded-2xl border border-[#E2E8F0] bg-white p-6 shadow-xs transition-colors duration-200 sm:p-10 lg:p-12 dark:border-[#263449] dark:bg-[#111C2E]">
        <div className="grid grid-cols-1 items-center gap-10 lg:grid-cols-12">
          <div className="flex flex-col gap-5 lg:col-span-7">
            <div className="inline-flex items-center gap-2 self-start rounded-full border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-1 text-xs font-medium text-[#64748B] dark:border-[#263449] dark:bg-[#080F1C] dark:text-[#94A3B8]">
              <svg className="size-3.5 text-[#0F766E] dark:text-[#2DD4BF]" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M9 12.75L11.25 15 15 9.75m-3-7.036A11.959 11.959 0 013.598 6 11.99 11.99 0 003 9.749c0 5.592 3.824 10.29 9 11.623 5.176-1.332 9-6.03 9-11.622 0-1.31-.21-2.571-.598-3.751h-.152c-3.196 0-6.1-1.248-8.25-3.285z" />
              </svg>
              <span>Zero phone or email exposure · Auto EXIF stripping</span>
            </div>

            <h1 className="text-[36px] font-bold leading-tight tracking-tight text-[#0F172A] sm:text-[46px] dark:text-[#F1F5F9]">
              {t('home.title', lang)}
            </h1>

            <p className="max-w-[54ch] text-[16px] leading-relaxed text-[#64748B] dark:text-[#94A3B8]">
              {t('home.subtitle', lang)}
            </p>

            {/* Prominent Search Bar */}
            <form
              onSubmit={onSearch}
              role="search"
              className="max-w-[600px] rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-1.5 dark:border-[#263449] dark:bg-[#080F1C]"
            >
              <div className="flex flex-col items-stretch gap-1.5 sm:flex-row sm:items-center">
                <div className="flex flex-1 items-center gap-2.5 px-3 py-2">
                  <svg className="size-4 shrink-0 text-[#64748B] dark:text-[#94A3B8]" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M21 21l-5.197-5.197m0 0A7.5 7.5 0 105.196 5.196a7.5 7.5 0 0010.607 10.607z" />
                  </svg>
                  <label htmlFor="home-search" className="sr-only">{t('home.searchPlaceholder', lang)}</label>
                  <input
                    id="home-search"
                    value={q}
                    onChange={(e) => setQ(e.target.value)}
                    maxLength={100}
                    placeholder={t('home.searchPlaceholder', lang)}
                    className="w-full border-0 bg-transparent p-0 text-[14px] text-[#0F172A] placeholder:text-[#64748B] focus:outline-none dark:text-[#F1F5F9] dark:placeholder:text-[#94A3B8]"
                  />
                </div>
                <div className="flex items-center gap-1.5 px-1.5 sm:px-0">
                  <select
                    aria-label="Filter type"
                    value={typeFilter}
                    onChange={(e) => setTypeFilter(e.target.value)}
                    className="rounded-lg border border-[#E2E8F0] bg-white py-2 pl-3 pr-6 text-[13px] font-medium text-[#64748B] dark:border-[#263449] dark:bg-[#111C2E] dark:text-[#94A3B8]"
                  >
                    <option value="">All reports</option>
                    <option value="LOST">Lost only</option>
                    <option value="FOUND">Found only</option>
                  </select>
                  <button className="shrink-0 rounded-lg bg-[#0F172A] px-4 py-2 text-[13px] font-semibold text-white transition hover:opacity-90 dark:bg-[#F1F5F9] dark:text-[#080F1C]">
                    {t('home.searchButton', lang)}
                  </button>
                </div>
              </div>
            </form>

            {/* Two Clear Actions */}
            <div className="flex flex-wrap items-center gap-3 pt-1">
              <Link
                to="/report/lost"
                className="inline-flex items-center gap-2 rounded-lg bg-[#0F766E] px-4 py-2.5 text-[14px] font-semibold text-white transition hover:opacity-90 dark:bg-[#2DD4BF] dark:text-[#080F1C]"
              >
                I Lost Something
              </Link>
              <Link
                to="/report/found"
                className="inline-flex items-center gap-2 rounded-lg border border-[#E2E8F0] bg-white px-4 py-2.5 text-[14px] font-semibold text-[#0F172A] transition hover:border-[#0F766E] dark:border-[#263449] dark:bg-[#080F1C] dark:text-[#F1F5F9] dark:hover:border-[#2DD4BF]"
              >
                I Found Something
              </Link>
            </div>
          </div>

          {/* Right: Live Match & Privacy Engine Card */}
          <div className="lg:col-span-5">
            <div className="overflow-hidden rounded-2xl border border-[#E2E8F0] bg-white shadow-lg shadow-slate-200/50 dark:border-[#263449] dark:bg-[#080F1C] dark:shadow-none">
              <div className="flex items-center justify-between border-b border-[#E2E8F0] bg-[#F8FAFC] px-5 py-3.5 dark:border-[#263449] dark:bg-[#111C2E]">
                <span className="text-xs font-semibold uppercase tracking-wider text-[#0F172A] dark:text-[#F1F5F9]">
                  Match Engine
                </span>
                <span className="font-mono text-[11px] text-[#64748B] dark:text-[#94A3B8]">PRIVACY LEDGER</span>
              </div>

              <div className="flex flex-col gap-3.5 p-5">
                <div className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-3.5 dark:border-[#263449] dark:bg-[#111C2E]">
                  <div className="flex items-center justify-between gap-2">
                    <span className="rounded border border-[#E2E8F0] bg-white px-2 py-0.5 text-[11px] font-medium dark:border-[#263449] dark:bg-[#080F1C]">
                      Lost report
                    </span>
                    <span className="font-mono text-[11px] text-[#64748B] dark:text-[#94A3B8]">Zone ~400m</span>
                  </div>
                  <p className="mt-1.5 text-[14px] font-semibold text-[#0F172A] dark:text-[#F1F5F9]">
                    Instant keyword, category &amp; photo matching
                  </p>
                </div>

                <div className="flex items-center justify-between rounded-lg bg-[#CCFBF1] px-3.5 py-2.5 dark:bg-[#123C3B]">
                  <span className="text-[13px] font-medium text-[#0F172A] dark:text-[#F1F5F9]">
                    Potential match signals
                  </span>
                  <span className="font-mono text-[12px] font-semibold text-[#0F766E] dark:text-[#2DD4BF]">
                    ADVISORY ONLY
                  </span>
                </div>

                <div className="rounded-xl border border-[#0F766E]/30 bg-white p-3.5 dark:border-[#2DD4BF]/30 dark:bg-[#111C2E]">
                  <div className="flex items-center justify-between gap-2">
                    <span className="rounded bg-[#CCFBF1] px-2 py-0.5 text-[11px] font-medium text-[#0F766E] dark:bg-[#123C3B] dark:text-[#2DD4BF]">
                      Found item
                    </span>
                    <span className="font-mono text-[11px] text-[#64748B] dark:text-[#94A3B8]">1-step report</span>
                  </div>
                  <p className="mt-1.5 text-[14px] font-semibold text-[#0F172A] dark:text-[#F1F5F9]">
                    Private in-app relay chat &amp; optional OTP
                  </p>
                </div>

                <div className="flex items-center justify-between border-t border-[#E2E8F0] pt-3 text-[12px] text-[#64748B] dark:border-[#263449] dark:text-[#94A3B8]">
                  <span>EXIF GPS stripped · Relay ready</span>
                  <Link to="/search" className="font-semibold text-[#0F766E] hover:underline dark:text-[#2DD4BF]">
                    Browse →
                  </Link>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Recently Reported */}
      <section aria-labelledby="recent-h">
        <div className="mb-6 flex flex-col justify-between gap-3 sm:flex-row sm:items-end">
          <div>
            <h2 id="recent-h" className="text-[24px] font-semibold tracking-tight text-[#0F172A] dark:text-[#F1F5F9]">
              {t('home.recent', lang)}
            </h2>
            <p className="mt-1 text-[14px] text-[#64748B] dark:text-[#94A3B8]">
              Verified community listings with approximate privacy-safe zones.
            </p>
          </div>
          <Link to="/search" className="text-[13px] font-semibold text-[#0F766E] hover:underline dark:text-[#2DD4BF]">
            Browse all listings →
          </Link>
        </div>
        {recent.loading ? (
          <Spinner />
        ) : recent.data && recent.data.items.length > 0 ? (
          <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-4">
            {recent.data.items.map((i) => <ItemCard key={i.id} item={i} timeZone={tz} />)}
          </div>
        ) : (
          <div className="rounded-xl border border-dashed border-[#E2E8F0] bg-white p-10 text-center dark:border-[#263449] dark:bg-[#111C2E]">
            <p className="font-medium text-[#0F172A] dark:text-[#F1F5F9]">No reports yet.</p>
            <p className="mt-1 text-sm text-[#64748B] dark:text-[#94A3B8]">Be the first to report a lost or found item.</p>
          </div>
        )}
      </section>

      {/* Browse by Category */}
      <section aria-labelledby="cat-h" className="rounded-2xl border border-[#E2E8F0] bg-white p-6 sm:p-8 dark:border-[#263449] dark:bg-[#111C2E]">
        <div className="mb-6 flex items-center justify-between">
          <h2 id="cat-h" className="text-[20px] font-semibold text-[#0F172A] dark:text-[#F1F5F9]">
            {t('home.categories', lang)}
          </h2>
          <Link to="/search" className="text-[13px] text-[#64748B] hover:underline dark:text-[#94A3B8]">
            View all
          </Link>
        </div>
        <div className="grid grid-cols-2 gap-3.5 sm:grid-cols-3 lg:grid-cols-5">
          {cats.data?.filter((c) => c.parent_id === null && !c.is_blocked).map((c) => (
            <Link
              key={c.id}
              to={`/search?category_id=${c.id}`}
              className="flex flex-col gap-1.5 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-4 transition hover:border-[#0F766E] dark:border-[#263449] dark:bg-[#080F1C] dark:hover:border-[#2DD4BF]"
            >
              <span className="text-[14px] font-semibold text-[#0F172A] dark:text-[#F1F5F9]">{c.name}</span>
              <span className="font-mono text-[11px] text-[#64748B] dark:text-[#94A3B8]">Browse →</span>
            </Link>
          ))}
        </div>
      </section>

      {/* How It Works & Privacy Split */}
      <section aria-labelledby="safe-h" className="grid grid-cols-1 items-start gap-10 rounded-2xl border border-[#E2E8F0] bg-white p-6 sm:p-10 lg:grid-cols-12 dark:border-[#263449] dark:bg-[#111C2E]">
        <div className="flex flex-col gap-4 lg:col-span-5">
          <span className="font-mono text-[12px] font-medium uppercase tracking-wider text-[#0F766E] dark:text-[#2DD4BF]">
            {t('home.how', lang)} · {t('home.safety', lang)}
          </span>
          <h2 id="safe-h" className="text-[28px] font-semibold leading-tight tracking-tight text-[#0F172A] dark:text-[#F1F5F9]">
            Built for verified recovery, never data exposure.
          </h2>
          <p className="text-[15px] leading-relaxed text-[#64748B] dark:text-[#94A3B8]">
            Your email and phone number are never shown. Exact coordinates stay approximate, and photo GPS metadata is stripped automatically on upload.
          </p>
          {stats.data && (
            <div className="flex flex-wrap items-center gap-6 pt-2 font-mono text-[13px] text-[#0F172A] dark:text-[#F1F5F9]">
              <span><strong>{stats.data.active_lost}</strong> active lost</span>
              <span><strong>{stats.data.active_found}</strong> active found</span>
              <span><strong>{stats.data.returned}</strong> returned</span>
            </div>
          )}
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3 lg:col-span-7">
          {[
            ['1. Report in 60s', 'Post a lost or found item in one step. Verification questions are optional.'],
            ['2. Discover matches', 'Search by keyword, city, or map. Get automatic match suggestions.'],
            ['3. Relay & return', 'Message privately in-app without sharing contact info, then mark as returned.'],
          ].map(([h, p]) => (
            <div key={h} className="flex flex-col gap-2 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-5 dark:border-[#263449] dark:bg-[#080F1C]">
              <h3 className="text-[15px] font-semibold text-[#0F172A] dark:text-[#F1F5F9]">{h}</h3>
              <p className="text-[13px] leading-relaxed text-[#64748B] dark:text-[#94A3B8]">{p}</p>
            </div>
          ))}
        </div>
      </section>
    </div>
  )
}
