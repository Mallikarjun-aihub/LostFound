import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { claimsApi, discoveryApi, errorMessage, mediaUrl, reports, type ChatMessage, type Conversation } from '../api'
import { useAuth } from '../auth/AuthContext'
import { EmptyState, ItemCard, Pagination, Spinner, StatusBadge, TypeBadge } from '../components/shared'
import { Alert, Button } from '../components/ui'
import { formatDate, formatDateTime } from '../format'
import { useApi } from '../useApi'

export function MyReports() {
  const { user } = useAuth()
  const [type, setType] = useState<'' | 'LOST' | 'FOUND'>('')
  const [page, setPage] = useState(1)
  const list = useApi(() => reports.mine({ type: type || undefined, page: String(page) }), [type, page])
  const tabs: ['' | 'LOST' | 'FOUND', string][] = [['', 'All'], ['LOST', 'Lost'], ['FOUND', 'Found']]
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-3xl font-bold tracking-tight">My reports</h1>
        <div className="flex gap-2">
          <Link to="/report/lost" className="rounded-lg bg-rose-700 px-4 py-2 text-sm font-semibold text-white">Report lost</Link>
          <Link to="/report/found" className="rounded-lg border border-[#E2E8F0] bg-white px-4 py-2 text-sm font-semibold text-[#0F172A] dark:border-[#263449] dark:bg-[#111C2E] dark:text-[#F1F5F9]">Report found</Link>
        </div>
      </div>
      <div role="tablist" aria-label="Report type" className="flex gap-2">
        {tabs.map(([v, l]) => (
          <button key={l} role="tab" aria-selected={type === v} onClick={() => { setType(v); setPage(1) }}
            className={`rounded-full px-4 py-1.5 text-sm font-medium ${type === v ? 'bg-[#0F766E] text-white dark:bg-[#2DD4BF] dark:text-[#080F1C]' : 'bg-white ring-1 ring-[#E2E8F0] dark:bg-[#111C2E] dark:ring-[#263449]'}`}>{l}</button>
        ))}
      </div>
      {list.loading ? <Spinner /> : list.data && list.data.items.length === 0 ? (
        <EmptyState title="Nothing here yet">Reports you create will show up here, including drafts.</EmptyState>
      ) : (
        <>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {list.data?.items.map((i) => <ItemCard key={i.id} item={i} timeZone={user?.preferred_timezone ?? 'UTC'} />)}
          </div>
          {list.data && <Pagination page={page} total={list.data.total} pageSize={list.data.page_size} onChange={setPage} />}
        </>
      )}
    </div>
  )
}

export function MyClaims() {
  const list = useApi(() => claimsApi.mine(), [])
  return (
    <div className="space-y-6">
      <h1 className="text-3xl font-bold tracking-tight">My claims</h1>
      {list.loading ? <Spinner /> : !list.data || list.data.length === 0 ? (
        <EmptyState title="You have not claimed anything">
          Found something that is yours? <Link to="/search?type=FOUND" className="font-semibold text-brand-700 underline">Search found items</Link>.
        </EmptyState>
      ) : (
        <ul className="space-y-3">
          {list.data.map((c) => (
            <li key={c.id}>
              <Link to={`/claims/${c.id}`} className="flex items-center gap-4 rounded-2xl border border-[#E2E8F0] bg-white p-4 shadow-xs hover:shadow-md dark:border-[#263449] dark:bg-[#111C2E]">
                {c.item.thumb_url ? <img src={mediaUrl(c.item.thumb_url)} alt="" className="size-16 rounded-lg object-cover" /> : <div className="size-16 rounded-lg bg-[#F8FAFC] dark:bg-[#080F1C]" />}
                <div className="min-w-0 flex-1">
                  <p className="truncate font-semibold">{c.item.title}</p>
                  <p className="text-sm text-slate-600">Updated {formatDate(c.updated_at)}</p>
                </div>
                <ClaimStatus status={c.status} />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

export function ClaimStatus({ status }: { status: string }) {
  const styles: Record<string, string> = {
    pending: 'bg-amber-100 text-amber-900', info_requested: 'bg-amber-100 text-amber-900', approved: 'bg-emerald-100 text-emerald-900',
    rejected: 'bg-red-100 text-red-900', withdrawn: 'bg-slate-200 text-slate-800',
  }
  const labels: Record<string, string> = { pending: 'Under review', info_requested: 'More info needed', approved: 'Approved', rejected: 'Not approved', withdrawn: 'Withdrawn' }
  return <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${styles[status] ?? 'bg-slate-200'}`}>{labels[status] ?? status}</span>
}

export function Messages() {
  const list = useApi(() => claimsApi.conversations(), [])
  const [active, setActive] = useState<Conversation | null>(null)
  const [msgs, setMsgs] = useState<ChatMessage[]>([])
  const [text, setText] = useState('')
  const [err, setErr] = useState('')

  useEffect(() => {
    if (!active) return
    let mounted = true
    const load = () => claimsApi.messages(active.id).then((m) => mounted && setMsgs(m)).catch(() => {})
    load()
    const id = setInterval(load, 8000)
    return () => { mounted = false; clearInterval(id) }
  }, [active])

  async function send(e: React.FormEvent) {
    e.preventDefault()
    if (!active || !text.trim()) return
    setErr('')
    try {
      const m = await claimsApi.send(active.id, text.trim())
      setMsgs((prev) => [...prev, m])
      setText('')
    } catch (ex) {
      setErr(errorMessage(ex))
    }
  }

  async function blockOther(c: Conversation) {
    if (!c.other_user_id) return
    await discoveryApi.block(c.other_user_id)
    setActive(null)
    list.reload()
  }

  return (
    <div className="space-y-6">
      <h1 className="text-3xl font-bold tracking-tight">Messages</h1>
      <p className="text-sm text-slate-600">Private conversations never expose your email or phone number.</p>
      {err && <Alert kind="error">{err}</Alert>}
      {list.loading ? <Spinner /> : !list.data || list.data.length === 0 ? (
        <EmptyState title="No conversations yet">Start a conversation from any open listing or approved claim.</EmptyState>
      ) : (
        <div className="grid gap-6 lg:grid-cols-[20rem_1fr]">
          <ul className="space-y-3">
            {list.data.map((c) => (
              <li key={c.id}>
                <button
                  onClick={() => setActive(c)}
                  className={`w-full text-left flex items-center justify-between gap-3 rounded-2xl bg-white p-4 shadow-xs ring-1 dark:bg-[#111C2E] ${active?.id === c.id ? 'ring-[#0F766E] dark:ring-[#2DD4BF]' : 'ring-[#E2E8F0] dark:ring-[#263449]'} hover:shadow-md`}
                >
                  <div className="min-w-0">
                    <p className="truncate font-semibold">{c.item_title}</p>
                    <p className="text-xs text-slate-600">With {c.other_display_name}{c.read_only ? ' · closed' : ''}</p>
                    {c.last_message && <p className="truncate text-xs text-slate-500">{c.last_message}</p>}
                  </div>
                  {c.unread > 0 && <span className="rounded-full bg-brand-700 px-2 py-0.5 text-xs font-bold text-white">{c.unread}</span>}
                </button>
              </li>
            ))}
          </ul>

          {active ? (
            <div className="rounded-2xl border border-[#E2E8F0] bg-white p-5 shadow-xs space-y-4 dark:border-[#263449] dark:bg-[#111C2E]">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E2E8F0] pb-3 dark:border-[#263449]">
                <div>
                  <h2 className="font-semibold text-[#0F172A] dark:text-[#F1F5F9]">{active.item_title}</h2>
                  <p className="text-xs text-[#64748B] dark:text-[#94A3B8]">With {active.other_display_name}</p>
                </div>
                <div className="flex items-center gap-2">
                  {active.claim_id && (
                    <Link to={`/claims/${active.claim_id}`} className="text-xs font-semibold text-brand-700 underline">
                      Open claim
                    </Link>
                  )}
                  {active.other_user_id && (
                    <Button variant="secondary" onClick={() => blockOther(active)}>Block user</Button>
                  )}
                </div>
              </div>

              <div className="max-h-80 space-y-2 overflow-y-auto">
                {msgs.map((m) => (
                  <div key={m.id} className={`rounded-xl px-3 py-2 text-sm ${m.mine ? 'ml-8 bg-[#CCFBF1] text-[#0F172A] dark:bg-[#123C3B] dark:text-[#F1F5F9]' : 'mr-8 bg-[#F8FAFC] text-[#0F172A] dark:bg-[#080F1C] dark:text-[#F1F5F9]'}`}>
                    <p className="whitespace-pre-wrap">{m.body}</p>
                    <p className="mt-1 text-[11px] text-[#64748B] dark:text-[#94A3B8]">{formatDateTime(m.created_at)}</p>
                  </div>
                ))}
              </div>

              {!active.read_only && (
                <form onSubmit={send} className="flex gap-2">
                  <input
                    className="flex-1 rounded-lg border border-[#E2E8F0] bg-white px-3 py-2 text-sm text-[#0F172A] dark:border-[#263449] dark:bg-[#080F1C] dark:text-[#F1F5F9]"
                    placeholder="Write a message…"
                    value={text}
                    onChange={(e) => setText(e.target.value)}
                  />
                  <Button type="submit">Send</Button>
                </form>
              )}
            </div>
          ) : (
            <div className="rounded-2xl border border-[#E2E8F0] bg-white p-6 text-sm text-[#64748B] dark:border-[#263449] dark:bg-[#111C2E] dark:text-[#94A3B8]">
              Select a conversation to read and reply.
            </div>
          )}
        </div>
      )}
    </div>
  )
}

export { StatusBadge, TypeBadge }
