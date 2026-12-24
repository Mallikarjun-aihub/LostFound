import { useState, type ReactNode } from 'react'
import { Link, NavLink, Outlet } from 'react-router-dom'
import { adminApi, errorMessage, type AdminFlag } from '../../api'
import { useAuth } from '../../auth/AuthContext'
import { Alert, Button, TextField } from '../../components/ui'
import { EmptyState, Pagination, Panel, SelectField, Spinner, StatusBadge, TextAreaField, TypeBadge } from '../../components/shared'
import { formatDateTime } from '../../format'
import { ClaimStatus } from '../MyLists'
import { useApi } from '../../useApi'

export function AdminLayout() {
  const { user } = useAuth()
  const link = ({ isActive }: { isActive: boolean }) =>
    `rounded-full px-4 py-1.5 text-sm font-medium ${isActive ? 'bg-[#0F766E] text-white dark:bg-[#2DD4BF] dark:text-[#080F1C]' : 'bg-white ring-1 ring-[#E2E8F0] dark:bg-[#111C2E] dark:ring-[#263449]'}`
  if (!user || (user.role !== 'moderator' && user.role !== 'admin')) {
    return <Alert kind="error">You do not have access to this area.</Alert>
  }
  return (
    <div className="space-y-6">
      <h1 className="text-3xl font-bold tracking-tight">{user.role === 'admin' ? 'Administration' : 'Moderation'}</h1>
      <nav aria-label="Admin" className="flex flex-wrap gap-2">
        <NavLink end to="/admin" className={link}>Overview</NavLink>
        <NavLink to="/admin/reports" className={link}>Abuse reports</NavLink>
        <NavLink to="/admin/items" className={link}>Listings</NavLink>
        <NavLink to="/admin/claims" className={link}>Claims</NavLink>
        <NavLink to="/admin/appeals" className={link}>Appeals</NavLink>
        <NavLink to="/admin/users" className={link}>Users</NavLink>
        {user.role === 'admin' && <NavLink to="/admin/audit" className={link}>Audit log</NavLink>}
        {user.role === 'admin' && <NavLink to="/admin/settings" className={link}>Categories &amp; settings</NavLink>}
      </nav>
      <Outlet />
    </div>
  )
}

function Table({ head, children }: { head: string[]; children: ReactNode }) {
  return (
    <div className="overflow-x-auto rounded-2xl border border-[#E2E8F0] bg-white shadow-xs dark:border-[#263449] dark:bg-[#111C2E]">
      <table className="w-full text-left text-sm">
        <thead className="border-b border-[#E2E8F0] text-[#64748B] dark:border-[#263449] dark:text-[#94A3B8]">
          <tr>{head.map((h) => <th key={h} scope="col" className="px-4 py-3 font-semibold">{h}</th>)}</tr>
        </thead>
        <tbody className="divide-y divide-[#E2E8F0] dark:divide-[#263449]">{children}</tbody>
      </table>
    </div>
  )
}

export function AdminOverview() {
  const { data, loading, error } = useApi(() => adminApi.analytics(), [])
  if (loading) return <Spinner />
  if (error || !data) return <Alert kind="error">{error}</Alert>
  const cards: [string, string | number][] = [
    ['Active lost', data.active_lost], ['Active found', data.active_found], ['Returned', data.returned],
    ['Claims to review', data.claims_awaiting_review], ['Open abuse reports', data.open_flags], ['Open appeals', data.open_appeals],
    ['Users', data.users_total], ['New users (30 days)', data.users_new_30d],
    ['Avg. hours to resolution', data.avg_hours_to_resolution ?? 'n/a'],
  ]
  return (
    <div className="space-y-6">
      <dl className="grid grid-cols-2 gap-4 md:grid-cols-3">
        {cards.map(([l, n]) => (
          <div key={l} className="rounded-2xl border border-[#E2E8F0] bg-white p-5 shadow-xs dark:border-[#263449] dark:bg-[#111C2E]">
            <dd className="text-3xl font-bold text-brand-700">{n}</dd>
            <dt className="text-sm text-slate-600">{l}</dt>
          </div>
        ))}
      </dl>
      <div className="grid gap-6 md:grid-cols-2">
        <Panel title="Active reports by category">
          {data.by_category.length === 0 ? <p className="text-sm text-slate-600">No data yet.</p> : (
            <ul className="space-y-1 text-sm">{data.by_category.map((c) => <li key={c.name} className="flex justify-between"><span>{c.name}</span><b>{c.count}</b></li>)}</ul>
          )}
        </Panel>
        <Panel title="Active reports by country">
          {data.by_country.length === 0 ? <p className="text-sm text-slate-600">No data yet.</p> : (
            <ul className="space-y-1 text-sm">{data.by_country.map((c) => <li key={c.country} className="flex justify-between"><span>{c.country}</span><b>{c.count}</b></li>)}</ul>
          )}
        </Panel>
      </div>
    </div>
  )
}

export function AdminReports() {
  const [status, setStatus] = useState('open')
  const [page, setPage] = useState(1)
  const list = useApi(() => adminApi.reports(status, page), [status, page])
  return (
    <div className="space-y-4">
      <div className="w-48"><SelectField label="Status" value={status} onChange={(e) => { setStatus(e.target.value); setPage(1) }}>
        <option value="open">Open</option><option value="resolved">Resolved</option><option value="dismissed">Dismissed</option>
      </SelectField></div>
      {list.loading ? <Spinner /> : list.data && list.data.items.length === 0 ? <EmptyState title="Nothing in this queue" /> : (
        <>
          {list.data?.items.map((f) => <FlagCard key={f.id} flag={f} onDone={list.reload} />)}
          {list.data && <Pagination page={page} total={list.data.total} pageSize={list.data.page_size} onChange={setPage} />}
        </>
      )}
    </div>
  )
}

function FlagCard({ flag, onDone }: { flag: AdminFlag; onDone: () => void }) {
  const [note, setNote] = useState('')
  const [error, setError] = useState('')
  const [hideReason, setHideReason] = useState('')
  const t = flag.target
  const review = async (status: 'resolved' | 'dismissed') => {
    try { await adminApi.reviewReport(flag.id, status, note); onDone() } catch (e) { setError(errorMessage(e)) }
  }
  // Hiding or removing also closes the report, in one step, using the same reason.
  const moderate = async (action: 'hide' | 'remove') => {
    const reason = (hideReason || note).trim()
    try {
      await adminApi.moderateItem(t.id, action, reason)
      await adminApi.reviewReport(flag.id, 'resolved', note.trim().length >= 3 ? note.trim() : `Listing ${action === 'hide' ? 'hidden' : 'removed'}: ${reason}`)
      onDone()
    } catch (e) { setError(errorMessage(e)) }
  }
  return (
    <Panel>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="font-semibold">{flag.reason.replace('_', ' ')} <span className="font-normal text-slate-500">· on {t.type.replace('_', ' ')} · by {flag.reporter} · {formatDateTime(flag.created_at)}</span></p>
        {t.status && <span className="text-sm text-slate-600">Target status: {t.status}</span>}
      </div>
      <p className="mt-1">{t.type === 'item' ? <Link className="font-medium text-brand-700 underline" to={`/items/${t.id}`}>{t.label}</Link> : t.label}</p>
      {t.snippet && <blockquote className="mt-2 border-l-4 border-slate-300 pl-3 text-sm italic">{t.snippet}</blockquote>}
      {flag.details && <p className="mt-2 text-sm text-slate-700">Reporter says: {flag.details}</p>}
      {flag.status !== 'open' ? <p className="mt-2 text-sm text-slate-600">{flag.status}: {flag.resolution_note}</p> : (
        <div className="mt-3 space-y-3">
          {error && <Alert kind="error">{error}</Alert>}
          <TextAreaField label="Note (required, recorded in the audit log)" rows={2} value={note} onChange={(e) => setNote(e.target.value)} />
          <div className="flex flex-wrap gap-2">
            {t.type === 'item' && (
              <>
                <TextField className="w-64" label="Reason shown to the owner" value={hideReason} onChange={(e) => setHideReason(e.target.value)} />
                <Button variant="secondary" disabled={!(hideReason || note).trim()} onClick={() => void moderate('hide')}>Hide listing</Button>
                <Button variant="danger" disabled={!(hideReason || note).trim()} onClick={() => void moderate('remove')}>Remove listing</Button>
              </>
            )}
          </div>
          <div className="flex gap-2">
            <Button disabled={note.trim().length < 3} onClick={() => void review('resolved')}>Mark resolved</Button>
            <Button variant="secondary" disabled={note.trim().length < 3} onClick={() => void review('dismissed')}>Dismiss</Button>
          </div>
        </div>
      )}
    </Panel>
  )
}

export function AdminItems() {
  const [q, setQ] = useState('')
  const [status, setStatus] = useState('')
  const [page, setPage] = useState(1)
  const [reason, setReason] = useState('')
  const [error, setError] = useState('')
  const list = useApi(() => adminApi.items({ q: q || undefined, status: status || undefined, page: String(page) }), [q, status, page])
  const act = async (id: string, action: 'hide' | 'restore' | 'remove') => {
    setError('')
    try { await adminApi.moderateItem(id, action, reason); list.reload() } catch (e) { setError(errorMessage(e)) }
  }
  return (
    <div className="space-y-4">
      {error && <Alert kind="error">{error}</Alert>}
      <div className="grid gap-3 sm:grid-cols-3">
        <TextField label="Search title" value={q} onChange={(e) => { setQ(e.target.value); setPage(1) }} />
        <SelectField label="Status" value={status} onChange={(e) => { setStatus(e.target.value); setPage(1) }}>
          <option value="">All</option>
          {['draft', 'open', 'claim_pending', 'returned', 'closed', 'expired', 'hidden', 'removed'].map((s) => <option key={s} value={s}>{s.replace('_', ' ')}</option>)}
        </SelectField>
        <TextField label="Reason for the action" value={reason} onChange={(e) => setReason(e.target.value)} hint="Required, min 3 characters" />
      </div>
      {list.loading ? <Spinner /> : (
        <>
          <Table head={['Report', 'Type', 'Status', 'Actions']}>
            {list.data?.items.map((i) => (
              <tr key={i.id}>
                <td className="px-4 py-3"><Link className="font-medium text-brand-700 underline" to={`/items/${i.id}`}>{i.title}</Link></td>
                <td className="px-4 py-3"><TypeBadge type={i.report_type} /></td>
                <td className="px-4 py-3"><StatusBadge status={i.status} /></td>
                <td className="flex gap-2 px-4 py-3">
                  {i.status === 'hidden' || i.status === 'removed' ? <Button variant="secondary" disabled={reason.trim().length < 3} onClick={() => void act(i.id, 'restore')}>Restore</Button> : (
                    <>
                      <Button variant="secondary" disabled={reason.trim().length < 3} onClick={() => void act(i.id, 'hide')}>Hide</Button>
                      <Button variant="danger" disabled={reason.trim().length < 3} onClick={() => void act(i.id, 'remove')}>Remove</Button>
                    </>
                  )}
                </td>
              </tr>
            ))}
          </Table>
          {list.data && <Pagination page={page} total={list.data.total} pageSize={list.data.page_size} onChange={setPage} />}
        </>
      )}
    </div>
  )
}

export function AdminClaims() {
  const [status, setStatus] = useState('')
  const [page, setPage] = useState(1)
  const list = useApi(() => adminApi.claims({ status: status || undefined, page: String(page) }), [status, page])
  return (
    <div className="space-y-4">
      <div className="w-56"><SelectField label="Status" value={status} onChange={(e) => { setStatus(e.target.value); setPage(1) }}>
        <option value="">All</option>
        {['pending', 'info_requested', 'approved', 'rejected', 'withdrawn'].map((s) => <option key={s} value={s}>{s.replace('_', ' ')}</option>)}
      </SelectField></div>
      {list.loading ? <Spinner /> : list.data && list.data.items.length === 0 ? <EmptyState title="No claims" /> : (
        <>
          <Table head={['Item', 'Claimant', 'Status', 'Updated']}>
            {list.data?.items.map((c) => (
              <tr key={c.id}>
                <td className="px-4 py-3"><Link className="font-medium text-brand-700 underline" to={`/claims/${c.id}`}>{c.item.title}</Link></td>
                <td className="px-4 py-3">{c.claimant_display_name}</td>
                <td className="px-4 py-3"><ClaimStatus status={c.status} /></td>
                <td className="px-4 py-3">{formatDateTime(c.updated_at)}</td>
              </tr>
            ))}
          </Table>
          {list.data && <Pagination page={page} total={list.data.total} pageSize={list.data.page_size} onChange={setPage} />}
        </>
      )}
    </div>
  )
}

export function AdminAppeals() {
  const list = useApi(() => adminApi.appeals('open'), [])
  const [notes, setNotes] = useState<Record<string, string>>({})
  const [error, setError] = useState('')
  const review = async (id: string, status: 'accepted' | 'rejected') => {
    try { await adminApi.reviewAppeal(id, status, notes[id] ?? ''); list.reload() } catch (e) { setError(errorMessage(e)) }
  }
  if (list.loading) return <Spinner />
  if (!list.data || list.data.length === 0) return <EmptyState title="No open appeals" />
  return (
    <div className="space-y-4">
      {error && <Alert kind="error">{error}</Alert>}
      {list.data.map((a) => (
        <Panel key={a.id}>
          <p className="font-semibold"><Link className="text-brand-700 underline" to={`/items/${a.item_id}`}>{a.item_title}</Link> <span className="font-normal text-slate-500">· {a.item_status} · by {a.user}</span></p>
          {a.item_status_reason && <p className="text-sm text-slate-600">Moderation reason: {a.item_status_reason}</p>}
          <p className="mt-2 whitespace-pre-wrap">{a.message}</p>
          <div className="mt-3 space-y-3">
            <TextAreaField label="Decision note (sent to the user)" rows={2} value={notes[a.id] ?? ''} onChange={(e) => setNotes((n) => ({ ...n, [a.id]: e.target.value }))} />
            <div className="flex gap-2">
              <Button disabled={(notes[a.id] ?? '').trim().length < 3} onClick={() => void review(a.id, 'accepted')}>Accept and restore</Button>
              <Button variant="secondary" disabled={(notes[a.id] ?? '').trim().length < 3} onClick={() => void review(a.id, 'rejected')}>Reject</Button>
            </div>
          </div>
        </Panel>
      ))}
    </div>
  )
}

export function AdminUsers() {
  const { user: me } = useAuth()
  const [q, setQ] = useState('')
  const [page, setPage] = useState(1)
  const [reason, setReason] = useState('')
  const [error, setError] = useState('')
  const list = useApi(() => adminApi.users({ q: q || undefined, page: String(page) }), [q, page])
  const run = (fn: () => Promise<unknown>) => async () => {
    setError('')
    try { await fn(); list.reload() } catch (e) { setError(errorMessage(e)) }
  }
  return (
    <div className="space-y-4">
      {error && <Alert kind="error">{error}</Alert>}
      <div className="grid gap-3 sm:grid-cols-2">
        <TextField label="Search name or email" value={q} onChange={(e) => { setQ(e.target.value); setPage(1) }} />
        <TextField label="Reason for suspending or restoring" value={reason} onChange={(e) => setReason(e.target.value)} hint="Required, min 3 characters" />
      </div>
      {list.loading ? <Spinner /> : (
        <>
          <Table head={['Name', 'Email', 'Role', 'Status', 'Actions']}>
            {list.data?.items.map((u) => (
              <tr key={u.id}>
                <td className="px-4 py-3">{u.display_name}</td>
                <td className="px-4 py-3">{u.email}{!u.email_verified && <span className="text-slate-500"> (unverified)</span>}</td>
                <td className="px-4 py-3">
                  {me?.role === 'admin' && u.id !== me.id ? (
                    <select aria-label={`Role for ${u.display_name}`} value={u.role} className="rounded border border-slate-300 px-2 py-1"
                      onChange={(e) => void run(() => adminApi.setUserRole(u.id, e.target.value))()}>
                      <option value="user">user</option><option value="moderator">moderator</option><option value="admin">admin</option>
                    </select>
                  ) : u.role}
                </td>
                <td className="px-4 py-3">{u.account_status}</td>
                <td className="px-4 py-3">
                  {u.id !== me?.id && u.account_status === 'active' && <Button variant="danger" disabled={reason.trim().length < 3} onClick={run(() => adminApi.setUserStatus(u.id, 'suspended', reason))}>Suspend</Button>}
                  {u.id !== me?.id && u.account_status === 'suspended' && <Button variant="secondary" disabled={reason.trim().length < 3} onClick={run(() => adminApi.setUserStatus(u.id, 'active', reason))}>Restore</Button>}
                </td>
              </tr>
            ))}
          </Table>
          {list.data && <Pagination page={page} total={list.data.total} pageSize={list.data.page_size} onChange={setPage} />}
        </>
      )}
    </div>
  )
}

export function AdminAudit() {
  const [page, setPage] = useState(1)
  const list = useApi(() => adminApi.audit(page), [page])
  if (list.loading) return <Spinner />
  return (
    <div className="space-y-4">
      <Table head={['When', 'Who', 'Action', 'Target', 'Reason']}>
        {list.data?.items.map((r) => (
          <tr key={r.id}>
            <td className="px-4 py-3 whitespace-nowrap">{formatDateTime(r.created_at)}</td>
            <td className="px-4 py-3">{r.actor}</td>
            <td className="px-4 py-3">{r.action}</td>
            <td className="px-4 py-3 font-mono text-xs">{r.target_type}:{r.target_id.slice(0, 8)}</td>
            <td className="px-4 py-3">{r.reason}</td>
          </tr>
        ))}
      </Table>
      {list.data && <Pagination page={page} total={list.data.total} pageSize={list.data.page_size} onChange={setPage} />}
    </div>
  )
}

export function AdminSettings() {
  const cats = useApi(() => adminApi.categories(), [])
  const settings = useApi(() => adminApi.settings(), [])
  const [catName, setCatName] = useState('')
  const [highRisk, setHighRisk] = useState(false)
  const [locName, setLocName] = useState('')
  const [locCountry, setLocCountry] = useState('US')
  const [locTz, setLocTz] = useState('UTC')
  const [expiryDays, setExpiryDays] = useState('90')
  const [msg, setMsg] = useState('')
  const [err, setErr] = useState('')

  async function addCategory(e: React.FormEvent) {
    e.preventDefault()
    setErr(''); setMsg('')
    try {
      await adminApi.createCategory({ name: catName, parent_id: null, is_high_risk: highRisk, is_blocked: false, sort_order: 99 })
      setCatName(''); setHighRisk(false); setMsg('Category created.')
      cats.reload()
    } catch (ex) { setErr(errorMessage(ex)) }
  }

  async function addLocation(e: React.FormEvent) {
    e.preventDefault()
    setErr(''); setMsg('')
    try {
      await adminApi.createLocation({ type: 'city', name: locName, country_code: locCountry, timezone: locTz })
      setLocName(''); setMsg('Location added.')
    } catch (ex) { setErr(errorMessage(ex)) }
  }

  async function saveRetention(e: React.FormEvent) {
    e.preventDefault()
    setErr(''); setMsg('')
    try {
      await adminApi.setSetting('retention', { item_expiry_days: Number(expiryDays) || 90 })
      setMsg('Platform setting saved.')
      settings.reload()
    } catch (ex) { setErr(errorMessage(ex)) }
  }

  return (
    <div className="space-y-6">
      {err && <Alert kind="error">{err}</Alert>}
      {msg && <Alert kind="success">{msg}</Alert>}

      <Panel title="Categories">
        <form onSubmit={addCategory} className="mb-4 flex flex-wrap items-end gap-3">
          <TextField label="New category" value={catName} onChange={(e) => setCatName(e.target.value)} required />
          <label className="flex items-center gap-2 text-sm pb-2">
            <input type="checkbox" className="size-4" checked={highRisk} onChange={(e) => setHighRisk(e.target.checked)} />
            High risk (no photos)
          </label>
          <Button type="submit">Add category</Button>
        </form>
        {cats.data && (
          <div className="flex flex-wrap gap-2">
            {cats.data.map((c) => (
              <button
                key={c.id}
                onClick={async () => { await adminApi.updateCategory(c.id, { is_active: !c.is_active }); cats.reload() }}
                className={`rounded-full px-3 py-1 text-xs font-medium ring-1 ${c.is_active ? 'bg-white ring-[#E2E8F0] dark:bg-[#080F1C] dark:ring-[#263449]' : 'bg-slate-100 text-slate-400 ring-slate-200 line-through dark:bg-[#080F1C]/40 dark:ring-[#263449]'}`}
              >
                {c.name} {c.is_high_risk ? '(high-risk)' : ''} {c.is_blocked ? '(blocked)' : ''}
              </button>
            ))}
          </div>
        )}
      </Panel>

      <Panel title="Add supported city / location">
        <form onSubmit={addLocation} className="flex flex-wrap items-end gap-3">
          <TextField label="City name" value={locName} onChange={(e) => setLocName(e.target.value)} required />
          <TextField label="Country code (2-letter)" value={locCountry} maxLength={2} onChange={(e) => setLocCountry(e.target.value.toUpperCase())} required />
          <TextField label="Timezone" value={locTz} onChange={(e) => setLocTz(e.target.value)} required />
          <Button type="submit">Add location</Button>
        </form>
      </Panel>

      <Panel title="Platform settings">
        <form onSubmit={saveRetention} className="flex flex-wrap items-end gap-3">
          <TextField label="Default item expiry (days)" type="number" value={expiryDays} onChange={(e) => setExpiryDays(e.target.value)} />
          <Button type="submit">Save setting</Button>
        </form>
        {settings.data && (
          <pre className="mt-3 rounded-lg bg-[#F8FAFC] p-3 text-xs text-[#0F172A] dark:bg-[#080F1C] dark:text-[#F1F5F9]">
            {JSON.stringify(settings.data, null, 2)}
          </pre>
        )}
      </Panel>
    </div>
  )
}
