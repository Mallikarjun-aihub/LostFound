import { useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { discoveryApi, errorMessage, reports, type ItemSummary } from '../api'
import { useAuth } from '../auth/AuthContext'
import { Alert, Button, TextField } from '../components/ui'
import { EmptyState, ItemCard, Pagination, Panel, SelectField, Spinner } from '../components/shared'
import { COUNTRIES } from '../countries'
import { useApi } from '../useApi'

const PAGE_SIZE = 12

function MapBrowse({ items }: { items: ItemSummary[] }) {
  const withCoords = items.filter((i) => i.latitude != null && i.longitude != null)
  if (withCoords.length === 0) {
    return (
      <Panel title="Map view">
        <p className="text-sm text-slate-600">
          None of these listings have approximate map coordinates yet. Reports with coordinates appear here.
        </p>
      </Panel>
    )
  }
  const lats = withCoords.map((i) => i.latitude!)
  const lngs = withCoords.map((i) => i.longitude!)
  const minLat = Math.min(...lats) - 0.05
  const maxLat = Math.max(...lats) + 0.05
  const minLng = Math.min(...lngs) - 0.05
  const maxLng = Math.max(...lngs) + 0.05

  return (
    <Panel title="Map view">
      <div className="space-y-4">
        <div className="flex items-center justify-between text-xs text-slate-500">
          <span>Approximate locations only (exact addresses are never shown)</span>
          <span>{withCoords.length} mapped</span>
        </div>
      <div className="relative h-72 w-full overflow-hidden rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] dark:border-[#263449] dark:bg-[#080F1C]">
        <svg viewBox="0 0 100 60" className="h-full w-full">
          <defs>
            <pattern id="grid" width="10" height="10" patternUnits="userSpaceOnUse">
              <path d="M 10 0 L 0 0 0 10" fill="none" stroke="#e2e8f0" strokeWidth="0.4" />
            </pattern>
          </defs>
          <rect width="100" height="60" fill="url(#grid)" />
          {withCoords.map((item, idx) => {
            const baseX = 8 + ((item.longitude! - minLng) / (maxLng - minLng || 1)) * 84
            const baseY = 52 - ((item.latitude! - minLat) / (maxLat - minLat || 1)) * 44
            // Spread markers slightly if multiple items share rounded coordinates
            const angle = idx * 2.4
            const x = Math.max(5, Math.min(95, baseX + Math.cos(angle) * (withCoords.length > 1 ? 2.5 : 0)))
            const y = Math.max(6, Math.min(54, baseY + Math.sin(angle) * (withCoords.length > 1 ? 2.5 : 0)))
            return (
              <Link key={item.id} to={`/items/${item.id}`}>
                <circle cx={x} cy={y} r="2.6" fill={item.report_type === 'LOST' ? '#dc2626' : '#0f766e'} className="cursor-pointer hover:opacity-80" />
                <title>{`${item.report_type}: ${item.title} (${item.city})`}</title>
              </Link>
            )
          })}
        </svg>
      </div>
      <div className="grid gap-2 sm:grid-cols-2">
        {withCoords.map((item) => (
          <Link
            key={item.id}
            to={`/items/${item.id}`}
            className="flex items-center justify-between rounded-lg border border-[#E2E8F0] px-3 py-2 text-sm hover:bg-[#F8FAFC] dark:border-[#263449] dark:hover:bg-[#080F1C]"
          >
            <span className="truncate font-medium text-[#0F172A] dark:text-[#F1F5F9]">
              <span className={item.report_type === 'LOST' ? 'text-rose-700' : 'text-teal-700'}>
                [{item.report_type}]
              </span>{' '}
              {item.title}
            </span>
            <span className="ml-2 shrink-0 text-xs text-slate-500">
              {item.city} {item.distance_km != null ? `· ${item.distance_km} km` : ''}
            </span>
          </Link>
        ))}
      </div>
      </div>
    </Panel>
  )
}

export default function Search() {
  const { user } = useAuth()
  const [params, setParams] = useSearchParams()
  const get = (k: string) => params.get(k) ?? ''
  const [q, setQ] = useState(get('q'))
  const [city, setCity] = useState(get('city'))
  const [viewMode, setViewMode] = useState<'grid' | 'map'>('grid')
  const [saveName, setSaveName] = useState('')
  const [saveMsg, setSaveMsg] = useState('')
  const [locMsg, setLocMsg] = useState('')
  const page = Number(get('page') || 1)
  const cats = useApi(() => reports.categories(), [])

  const key = params.toString()
  const results = useApi(
    () => reports.search({ ...Object.fromEntries(params.entries()), page_size: String(PAGE_SIZE) }),
    [key],
  )

  function set(next: Record<string, string>) {
    const p = new URLSearchParams(params)
    Object.entries(next).forEach(([k, v]) => (v ? p.set(k, v) : p.delete(k)))
    if (!('page' in next)) p.delete('page')
    setParams(p)
  }

  function useMyLocation() {
    setLocMsg('')
    if (!navigator.geolocation) {
      setLocMsg('Browser location is not supported; enter a city or country instead.')
      return
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        set({
          lat: pos.coords.latitude.toFixed(2),
          lng: pos.coords.longitude.toFixed(2),
          radius_km: get('radius_km') || '25',
          sort: 'distance',
        })
      },
      () => setLocMsg('Location permission denied. You can still filter by country and city.'),
    )
  }

  async function saveCurrentSearch() {
    if (!saveName.trim()) {
      setSaveMsg('Enter a name for this saved search.')
      return
    }
    setSaveMsg('')
    try {
      await discoveryApi.saveSearch(saveName.trim(), Object.fromEntries(params.entries()))
      setSaveName('')
      setSaveMsg('Search saved.')
    } catch (e) {
      setSaveMsg(errorMessage(e))
    }
  }

  const parents = cats.data?.filter((c) => c.parent_id === null && !c.is_blocked) ?? []
  const clear = () => {
    setQ('')
    setCity('')
    setParams({})
  }
  const tz = user?.preferred_timezone ?? 'UTC'

  return (
    <div className="grid gap-8 lg:grid-cols-[18rem_1fr]">
      <form
        aria-label="Search filters"
        role="search"
        className="space-y-4 self-start rounded-2xl border border-[#E2E8F0] bg-white p-5 shadow-xs dark:border-[#263449] dark:bg-[#111C2E]"
        onSubmit={(e) => {
          e.preventDefault()
          set({ q: q.trim(), city: city.trim() })
        }}
      >
        <TextField label="Keywords" value={q} maxLength={100} onChange={(e) => setQ(e.target.value)} placeholder="e.g. black wallet" />
        <SelectField label="Type" value={get('type')} onChange={(e) => set({ type: e.target.value })}>
          <option value="">Lost and found</option>
          <option value="LOST">Lost</option>
          <option value="FOUND">Found</option>
        </SelectField>
        <SelectField label="Category" value={get('category_id')} onChange={(e) => set({ category_id: e.target.value })}>
          <option value="">All categories</option>
          {parents.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </SelectField>
        <SelectField label="Country" value={get('country')} onChange={(e) => set({ country: e.target.value })}>
          <option value="">Anywhere</option>
          {COUNTRIES.map((c) => <option key={c.code} value={c.code}>{c.name}</option>)}
        </SelectField>
        <TextField label="City" value={city} maxLength={100} onChange={(e) => setCity(e.target.value)} />
        <div className="space-y-2 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-3 dark:border-[#263449] dark:bg-[#080F1C]">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-[#0F172A] dark:text-[#F1F5F9]">Nearby search</span>
            <button type="button" onClick={useMyLocation} className="text-xs font-semibold text-[#0F766E] hover:underline dark:text-[#2DD4BF]">
              Use my location
            </button>
          </div>
          {get('lat') && (
            <SelectField label="Radius" value={get('radius_km') || '25'} onChange={(e) => set({ radius_km: e.target.value })}>
              <option value="5">Within 5 km</option>
              <option value="25">Within 25 km</option>
              <option value="100">Within 100 km</option>
            </SelectField>
          )}
          {locMsg && <p className="text-xs text-amber-800">{locMsg}</p>}
        </div>
        <div className="grid grid-cols-2 gap-3">
          <TextField label="From" type="date" value={get('date_from')} onChange={(e) => set({ date_from: e.target.value })} />
          <TextField label="To" type="date" value={get('date_to')} onChange={(e) => set({ date_to: e.target.value })} />
        </div>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" className="size-4" checked={get('include_resolved') === 'true'}
            onChange={(e) => set({ include_resolved: e.target.checked ? 'true' : '' })} />
          Include returned items
        </label>
        <div className="flex gap-2">
          <button className="flex-1 rounded-lg bg-[#0F766E] px-4 py-2.5 text-sm font-semibold text-white hover:opacity-90 dark:bg-[#2DD4BF] dark:text-[#080F1C]">Apply</button>
          <button type="button" onClick={clear} className="rounded-lg border border-[#E2E8F0] px-4 py-2.5 text-sm font-semibold text-[#0F172A] dark:border-[#263449] dark:text-[#F1F5F9]">Clear</button>
        </div>

        {user && (
          <div className="space-y-2 border-t border-[#E2E8F0] pt-3 dark:border-[#263449]">
            <TextField label="Save this search" value={saveName} onChange={(e) => setSaveName(e.target.value)} placeholder="e.g. Keys in NYC" />
            <Button type="button" variant="secondary" className="w-full" onClick={saveCurrentSearch}>Save search</Button>
            {saveMsg && <p className="text-xs text-[#64748B] dark:text-[#94A3B8]">{saveMsg}</p>}
          </div>
        )}
      </form>

      <section aria-live="polite">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <h1 className="text-2xl font-bold tracking-tight">
            {results.data ? `${results.data.total} ${results.data.total === 1 ? 'report' : 'reports'}` : 'Search'}
          </h1>
          <div className="flex flex-wrap items-end gap-3">
            <div className="flex rounded-lg ring-1 ring-slate-300">
              <button
                type="button"
                onClick={() => setViewMode('grid')}
                className={`px-3 py-1.5 text-xs font-semibold ${viewMode === 'grid' ? 'bg-brand-700 text-white' : 'text-slate-700'}`}
              >
                List
              </button>
              <button
                type="button"
                onClick={() => setViewMode('map')}
                className={`px-3 py-1.5 text-xs font-semibold ${viewMode === 'map' ? 'bg-brand-700 text-white' : 'text-slate-700'}`}
              >
                Map
              </button>
            </div>
            <div className="w-44">
              <SelectField label="Sort by" value={get('sort') || 'relevance'} onChange={(e) => set({ sort: e.target.value })}>
                <option value="relevance">Best match</option>
                <option value="newest">Newest</option>
                <option value="oldest">Oldest</option>
                {get('lat') && <option value="distance">Nearest</option>}
              </SelectField>
            </div>
          </div>
        </div>
        {results.error && <Alert kind="error">{results.error}</Alert>}
        {results.loading ? <Spinner /> : viewMode === 'map' ? (
          <MapBrowse items={results.data?.items ?? []} />
        ) : results.data && results.data.items.length === 0 ? (
          <EmptyState title="No reports match your search">
            Try fewer keywords, remove a filter, or widen the dates. You can also{' '}
            <a href="/report/lost" className="font-semibold text-brand-700 underline">report your lost item</a> so finders can reach you.
          </EmptyState>
        ) : (
          <>
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
              {results.data?.items.map((i) => <ItemCard key={i.id} item={i} timeZone={tz} />)}
            </div>
            {results.data && <Pagination page={page} total={results.data.total} pageSize={PAGE_SIZE} onChange={(p) => set({ page: String(p) })} />}
          </>
        )}
      </section>
    </div>
  )
}
