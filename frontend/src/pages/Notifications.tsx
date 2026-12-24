import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { discoveryApi, errorMessage, type AppNotification } from '../api'
import { Alert, Button } from '../components/ui'
import { formatDateTime } from '../format'

export default function Notifications() {
  const [items, setItems] = useState<AppNotification[] | null>(null)
  const [unreadCount, setUnreadCount] = useState(0)
  const [err, setErr] = useState('')

  async function load() {
    try {
      const r = await discoveryApi.notifications()
      setItems(r.items)
      setUnreadCount(r.unread_count)
    } catch (e) {
      setErr(errorMessage(e))
    }
  }

  useEffect(() => {
    let active = true
    discoveryApi.notifications().then((r) => {
      if (active) { setItems(r.items); setUnreadCount(r.unread_count) }
    }).catch((e) => active && setErr(errorMessage(e)))
    return () => { active = false }
  }, [])

  async function markRead(id: string) {
    await discoveryApi.markRead(id)
    await load()
  }

  async function markAll() {
    await discoveryApi.markAllRead()
    await load()
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-[#0F172A] dark:text-[#F1F5F9]">Notifications</h1>
          <p className="text-sm text-[#64748B] dark:text-[#94A3B8]">{unreadCount} unread</p>
        </div>
        {unreadCount > 0 && (
          <Button variant="secondary" onClick={markAll}>Mark all as read</Button>
        )}
      </div>
      {err && <Alert kind="error">{err}</Alert>}
      {items === null ? (
        <p className="text-sm text-slate-600">Loading…</p>
      ) : items.length === 0 ? (
        <div className="rounded-2xl border border-[#E2E8F0] bg-white p-6 shadow-xs dark:border-[#263449] dark:bg-[#111C2E]">
          <p className="text-sm text-[#64748B] dark:text-[#94A3B8]">You have no notifications yet.</p>
        </div>
      ) : (
        <div className="space-y-3">
          {items.map((n) => (
            <div key={n.id} className={`rounded-2xl bg-white p-5 shadow-xs ring-1 dark:bg-[#111C2E] ${n.read_at ? 'opacity-80 ring-[#E2E8F0] dark:ring-[#263449]' : 'ring-[#0F766E]/40 bg-[#CCFBF1]/30 dark:ring-[#2DD4BF]/40 dark:bg-[#123C3B]/40'}`}>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    {!n.read_at && <span className="h-2 w-2 rounded-full bg-[#0F766E] dark:bg-[#2DD4BF]" />}
                    <h2 className="font-semibold text-[#0F172A] dark:text-[#F1F5F9]">{n.title}</h2>
                  </div>
                  <p className="text-sm text-[#64748B] dark:text-[#94A3B8]">{n.body}</p>
                  <p className="text-xs text-[#64748B] dark:text-[#94A3B8]">{formatDateTime(n.created_at)}</p>
                </div>
                <div className="flex items-center gap-2">
                  {n.link && (
                    <Link to={n.link} className="rounded-lg bg-brand-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-brand-800">
                      Open
                    </Link>
                  )}
                  {!n.read_at && (
                    <Button variant="secondary" onClick={() => markRead(n.id)}>Mark read</Button>
                  )}
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
