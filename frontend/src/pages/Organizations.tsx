import { useEffect, useState } from 'react'
import { errorMessage, orgsApi, type ItemSummary, type Organization } from '../api'
import { useAuth } from '../auth/AuthContext'
import { ConfirmButton, ItemCard, SelectField } from '../components/shared'
import { Alert, Button, TextField } from '../components/ui'
import { COUNTRIES } from '../countries'

export default function Organizations() {
  const { user } = useAuth()
  const tz = user?.preferred_timezone ?? 'UTC'
  const [mine, setMine] = useState<Organization[]>([])
  const [all, setAll] = useState<Organization[]>([])
  const [selected, setSelected] = useState<(Organization & {
    members: { user_id: string; display_name: string; email: string; role: string }[]
    items: ItemSummary[]
  }) | null>(null)
  const [name, setName] = useState('')
  const [slug, setSlug] = useState('')
  const [type, setType] = useState('campus')
  const [country, setCountry] = useState('')
  const [city, setCity] = useState('')
  const [memberEmail, setMemberEmail] = useState('')
  const [memberRole, setMemberRole] = useState('staff')
  const [err, setErr] = useState('')
  const [msg, setMsg] = useState('')

  async function load() {
    try {
      const [m, a] = await Promise.all([orgsApi.mine(), orgsApi.list()])
      setMine(m)
      setAll(a)
    } catch (e) {
      setErr(errorMessage(e))
    }
  }

  useEffect(() => {
    let active = true
    Promise.all([orgsApi.mine(), orgsApi.list()]).then(([m, a]) => {
      if (active) { setMine(m); setAll(a) }
    }).catch((e) => active && setErr(errorMessage(e)))
    return () => { active = false }
  }, [])

  async function openOrg(id: string) {
    setErr('')
    try {
      setSelected(await orgsApi.get(id))
    } catch (e) {
      setErr(errorMessage(e))
    }
  }

  async function createOrg(e: React.FormEvent) {
    e.preventDefault()
    setErr('')
    setMsg('')
    try {
      const org = await orgsApi.create({ name, slug, type, country_code: country || 'XX', city })
      setName(''); setSlug(''); setCity(''); setCountry('')
      setMsg(`Created workspace "${org.name}".`)
      await load()
      await openOrg(org.id)
    } catch (e) {
      setErr(errorMessage(e))
    }
  }

  async function addMember(e: React.FormEvent) {
    e.preventDefault()
    if (!selected) return
    setErr('')
    setMsg('')
    try {
      await orgsApi.addMember(selected.id, memberEmail, memberRole)
      setMemberEmail('')
      setMsg('Member added to workspace.')
      await openOrg(selected.id)
    } catch (e) {
      setErr(errorMessage(e))
    }
  }

  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-2xl font-bold text-[#0F172A] dark:text-[#F1F5F9]">Organization workspaces</h1>
        <p className="text-sm text-[#64748B] dark:text-[#94A3B8]">
          For campuses, offices, venues, and transport operators managing lost &amp; found desks.
        </p>
      </div>
      {err && <Alert kind="error">{err}</Alert>}
      {msg && <Alert kind="success">{msg}</Alert>}

      <div className="grid gap-6 lg:grid-cols-2">
        <div className="space-y-4 rounded-2xl border border-[#E2E8F0] bg-white p-6 shadow-xs dark:border-[#263449] dark:bg-[#111C2E]">
          <h2 className="text-lg font-semibold text-[#0F172A] dark:text-[#F1F5F9]">Your workspaces</h2>
          {mine.length === 0 ? (
            <p className="text-sm text-[#64748B] dark:text-[#94A3B8]">You are not a member of any organization workspace yet.</p>
          ) : (
            <ul className="divide-y divide-[#E2E8F0] dark:divide-[#263449]">
              {mine.map((o) => (
                <li key={o.id} className="flex items-center justify-between py-2">
                  <div>
                    <p className="font-semibold text-[#0F172A] dark:text-[#F1F5F9]">{o.name}</p>
                    <p className="text-xs text-[#64748B] dark:text-[#94A3B8]">
                      {o.type} · {o.city}{o.country_code && o.country_code !== 'XX' ? `, ${o.country_code}` : ''} · Role: {o.my_role}
                    </p>
                  </div>
                  <Button variant="secondary" onClick={() => openOrg(o.id)}>Open</Button>
                </li>
              ))}
            </ul>
          )}

          <h3 className="pt-2 text-sm font-semibold text-[#64748B] dark:text-[#94A3B8]">All active organizations</h3>
          <div className="flex flex-wrap gap-2">
            {all.map((o) => (
              <button
                key={o.id}
                onClick={() => openOrg(o.id)}
                className="rounded-full bg-[#F8FAFC] px-3 py-1 text-xs font-medium text-[#0F172A] ring-1 ring-[#E2E8F0] hover:bg-[#CCFBF1] dark:bg-[#080F1C] dark:text-[#F1F5F9] dark:ring-[#263449]"
              >
                {o.name} ({o.city})
              </button>
            ))}
          </div>
        </div>

        <div className="rounded-2xl border border-[#E2E8F0] bg-white p-6 shadow-xs dark:border-[#263449] dark:bg-[#111C2E]">
          <h2 className="mb-3 text-lg font-semibold text-[#0F172A] dark:text-[#F1F5F9]">Create organization workspace</h2>
          <form onSubmit={createOrg} className="space-y-3">
            <TextField label="Name" value={name} onChange={(e) => setName(e.target.value)} required />
            <TextField label="URL slug (lowercase letters, numbers, hyphens)" value={slug} onChange={(e) => setSlug(e.target.value)} required />
            <SelectField label="Type" value={type} onChange={(e) => setType(e.target.value)}>
              <option value="campus">Campus</option>
              <option value="office">Office</option>
              <option value="venue">Venue</option>
              <option value="transport">Transport operator</option>
              <option value="other">Other</option>
            </SelectField>
            <div className="grid gap-3 sm:grid-cols-2">
              <SelectField label="Country (optional)" value={country} onChange={(e) => setCountry(e.target.value)}>
                <option value="">Any / not specified</option>
                {COUNTRIES.map((c) => <option key={c.code} value={c.code}>{c.name}</option>)}
              </SelectField>
              <TextField label="City" value={city} onChange={(e) => setCity(e.target.value)} required />
            </div>
            <Button type="submit">Create workspace</Button>
          </form>
        </div>
      </div>

      {selected && (
        <div className="space-y-6 rounded-2xl border border-[#E2E8F0] bg-white p-6 shadow-xs dark:border-[#263449] dark:bg-[#111C2E]">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-xl font-bold text-[#0F172A] dark:text-[#F1F5F9]">{selected.name}</h2>
              <p className="text-sm text-[#64748B] dark:text-[#94A3B8]">
                {selected.type} · {selected.city}{selected.country_code && selected.country_code !== 'XX' ? `, ${selected.country_code}` : ''}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {(selected.my_role === 'admin' || selected.my_role === 'staff') && (
                <a
                  href={orgsApi.exportUrl(selected.id)}
                  className="rounded-lg bg-brand-700 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-800"
                >
                  Export CSV report
                </a>
              )}
              {selected.my_role === 'admin' && (
                <ConfirmButton
                  label="Delete workspace"
                  confirmLabel="Yes, delete workspace"
                  message="Delete this organization workspace? Reports will remain visible as personal reports."
                  onConfirm={async () => {
                    await orgsApi.deleteOrg(selected.id)
                    setSelected(null)
                    setMsg('Workspace deleted.')
                    await load()
                  }}
                />
              )}
            </div>
          </div>

          {selected.my_role === 'admin' && (
            <form onSubmit={addMember} className="flex flex-wrap items-end gap-3 rounded-lg bg-[#F8FAFC] p-4 dark:bg-[#080F1C]">
              <TextField label="Add member by email" type="email" value={memberEmail} onChange={(e) => setMemberEmail(e.target.value)} required />
              <SelectField label="Role" value={memberRole} onChange={(e) => setMemberRole(e.target.value)}>
                <option value="staff">Staff</option>
                <option value="member">Member</option>
                <option value="admin">Admin</option>
              </SelectField>
              <Button type="submit">Add member</Button>
            </form>
          )}

          {selected.members.length > 0 && (
            <div>
              <h3 className="mb-2 text-sm font-semibold text-slate-700">Members</h3>
              <div className="flex flex-wrap gap-2">
                {selected.members.map((m) => (
                  <span key={m.user_id} className="inline-flex items-center gap-2 rounded-full bg-slate-100 px-3 py-1 text-xs">
                    {m.display_name} ({m.role})
                    {selected.my_role === 'admin' && (
                      <button
                        className="text-rose-700 hover:underline"
                        onClick={async () => { await orgsApi.removeMember(selected.id, m.user_id); await openOrg(selected.id) }}
                      >
                        ×
                      </button>
                    )}
                  </span>
                ))}
              </div>
            </div>
          )}

          <div>
            <h3 className="mb-3 text-sm font-semibold text-slate-700">Workspace reports ({selected.items.length})</h3>
            {selected.items.length === 0 ? (
              <p className="text-sm text-slate-600">No reports assigned to this workspace yet.</p>
            ) : (
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {selected.items.map((it) => <ItemCard key={it.id} item={it} timeZone={tz} />)}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
