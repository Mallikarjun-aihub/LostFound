import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { discoveryApi, errorMessage, reports, type Category, type ItemSummary, type SavedSearch } from '../api'
import { useAuth } from '../auth/AuthContext'
import { ItemCard } from '../components/shared'
import { Alert, Button } from '../components/ui'

export default function Saved() {
  const { user } = useAuth()
  const tz = user?.preferred_timezone ?? 'UTC'
  const [items, setItems] = useState<ItemSummary[] | null>(null)
  const [searches, setSearches] = useState<SavedSearch[] | null>(null)
  const [categories, setCategories] = useState<Category[]>([])
  const [err, setErr] = useState('')

  useEffect(() => {
    let active = true
    Promise.all([discoveryApi.savedItems(), discoveryApi.savedSearches(), reports.categories()]).then(([si, ss, cats]) => {
      if (active) { setItems(si); setSearches(ss); setCategories(cats) }
    }).catch((e) => active && setErr(errorMessage(e)))
    return () => { active = false }
  }, [])

  async function removeItem(id: string) {
    await discoveryApi.unsaveItem(id)
    setItems((prev) => prev?.filter((i) => i.id !== id) ?? null)
  }

  async function removeSearch(id: string) {
    await discoveryApi.deleteSavedSearch(id)
    setSearches((prev) => prev?.filter((s) => s.id !== id) ?? null)
  }

  function searchUrl(params: Record<string, string>) {
    const u = new URLSearchParams(params)
    return `/search?${u.toString()}`
  }

  function formatSearchSummary(params: Record<string, string>) {
    const labels: Record<string, string> = {
      q: 'Keywords',
      type: 'Type',
      category_id: 'Category',
      country_code: 'Country',
      city: 'City',
      from: 'From',
      to: 'To',
      include_returned: 'Include returned',
    }
    const parts = Object.entries(params)
      .filter(([, v]) => v)
      .map(([k, v]) => {
        if (k === 'category_id') {
          const cat = categories.find((c) => String(c.id) === String(v))
          return `Category: ${cat?.name ?? v}`
        }
        return `${labels[k] ?? k}: ${v}`
      })
    return parts.join(' · ') || 'All listings'
  }

  return (
    <div className="space-y-8">
      <h1 className="text-2xl font-bold text-[#0F172A] dark:text-[#F1F5F9]">Saved listings &amp; searches</h1>
      {err && <Alert kind="error">{err}</Alert>}

      <section className="space-y-3">
        <h2 className="text-lg font-semibold text-[#0F172A] dark:text-[#F1F5F9]">Saved searches</h2>
        {searches === null ? (
          <p className="text-sm text-[#64748B] dark:text-[#94A3B8]">Loading…</p>
        ) : searches.length === 0 ? (
          <div className="rounded-2xl border border-[#E2E8F0] bg-white p-6 shadow-xs dark:border-[#263449] dark:bg-[#111C2E]">
            <p className="text-sm text-[#64748B] dark:text-[#94A3B8]">No saved searches yet. Save a search from the Search page.</p>
          </div>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2">
            {searches.map((s) => (
              <div key={s.id} className="flex items-center justify-between gap-3 rounded-2xl border border-[#E2E8F0] bg-white p-5 shadow-xs dark:border-[#263449] dark:bg-[#111C2E]">
                <div>
                  <Link to={searchUrl(s.search_parameters)} className="font-semibold text-brand-700 hover:underline">
                    {s.name}
                  </Link>
                  <p className="text-xs text-[#64748B] dark:text-[#94A3B8]">
                    {formatSearchSummary(s.search_parameters)}
                  </p>
                </div>
                <Button variant="secondary" onClick={() => removeSearch(s.id)}>Remove</Button>
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="space-y-3">
        <h2 className="text-lg font-semibold text-[#0F172A] dark:text-[#F1F5F9]">Saved listings</h2>
        {items === null ? (
          <p className="text-sm text-[#64748B] dark:text-[#94A3B8]">Loading…</p>
        ) : items.length === 0 ? (
          <div className="rounded-2xl border border-[#E2E8F0] bg-white p-6 shadow-xs dark:border-[#263449] dark:bg-[#111C2E]">
            <p className="text-sm text-[#64748B] dark:text-[#94A3B8]">No saved listings yet.</p>
          </div>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {items.map((item) => (
              <div key={item.id} className="space-y-2">
                <ItemCard item={item} timeZone={tz} />
                <Button variant="secondary" className="w-full" onClick={() => removeItem(item.id)}>
                  Remove from saved
                </Button>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  )
}
