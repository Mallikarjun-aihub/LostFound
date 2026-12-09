import { useEffect, useState } from 'react'
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom'
import { aiApi, claimsApi, discoveryApi, errorMessage, mediaUrl, reports, type Item, type PotentialMatch } from '../api'
import { useAuth } from '../auth/AuthContext'
import { Alert, Button } from '../components/ui'
import {
  ConfirmButton, Panel, ReportButton, SelectField, Spinner, StatusBadge, TextAreaField, TypeBadge,
} from '../components/shared'
import { countryName } from '../countries'
import { formatDate, formatDateTime } from '../format'
import { useApi } from '../useApi'

export default function ItemDetail() {
  const { id = '' } = useParams()
  const { user } = useAuth()
  const location = useLocation()
  const notice = (location.state as { notice?: string } | null)?.notice
  const { data: item, error, loading, reload } = useApi(() => reports.get(id), [id])
  const tz = user?.preferred_timezone ?? 'UTC'

  if (loading) return <Spinner />
  if (error || !item) {
    return (
      <div className="py-16 text-center">
        <h1 className="text-2xl font-bold">Report not found</h1>
        <p className="mt-2 text-slate-600">It may have been removed, or it is not public.</p>
        <Link to="/search" className="mt-4 inline-block font-semibold text-brand-700 underline">Back to search</Link>
      </div>
    )
  }

  return (
    <article className="mx-auto grid max-w-5xl gap-8 lg:grid-cols-[1fr_20rem]">
      <div className="space-y-6">
        {notice && <Alert kind="info">{notice}</Alert>}
        <header>
          <div className="flex flex-wrap items-center gap-2">
            <TypeBadge type={item.report_type} />
            <StatusBadge status={item.status} />
          </div>
          <h1 className="mt-2 text-3xl font-bold tracking-tight">{item.title}</h1>
          <p className="mt-1 text-slate-600">
            {item.report_type === 'LOST' ? 'Lost' : 'Found'} {formatDateTime(item.event_at, tz)} · {item.city}, {countryName(item.country_code)}
          </p>
        </header>

        <StatusNotice item={item} />
        <Gallery item={item} />

        <Panel title="Description">
          <p className="whitespace-pre-wrap">{item.description}</p>
          <dl className="mt-4 grid gap-3 text-sm sm:grid-cols-2">
            <Fact label="Category" value={item.category.name} />
            <Fact label="Location" value={[item.approximate_location, item.city, item.region, countryName(item.country_code)].filter(Boolean).join(', ')} />
            {item.venue && <Fact label="Venue or landmark" value={item.venue} />}
            {item.reward_note && <Fact label="Reward note" value={item.reward_note} />}
            <Fact label="Posted" value={formatDate(item.created_at, tz)} />
            {item.qr_token && <Fact label="Share code" value={`QR-${item.qr_token}`} />}
          </dl>
        </Panel>

        {item.is_mine && item.private && (
          <Panel title="Your private details" tone="info">
            <p className="mb-2 text-sm text-slate-700">Only you and moderators can see this.</p>
            {item.private.details ? <p className="whitespace-pre-wrap">{item.private.details}</p> : <p className="text-sm text-slate-600">None added.</p>}
            {item.report_type === 'FOUND' && (
              <>
                <h3 className="mt-4 text-sm font-semibold">Verification questions</h3>
                <ol className="list-decimal pl-5 text-sm">{item.private.verification_questions.map((q) => <li key={q}>{q}</li>)}</ol>
              </>
            )}
          </Panel>
        )}

        {item.is_mine && item.report_type === 'FOUND' && item.status !== 'draft' && <ClaimsList itemId={item.id} />}
        {item.is_mine && item.report_type === 'LOST' && item.status !== 'draft' && <ResponsesList itemId={item.id} />}
        {item.is_mine && (item.status === 'open' || item.status === 'claim_pending') && (
          <PotentialMatchesPanel itemId={item.id} hasImages={item.images.length > 0} />
        )}
      </div>

      <aside className="space-y-4 self-start">
        {item.is_mine ? <OwnerActions item={item} onChange={reload} /> : <VisitorActions item={item} />}
        {user && !item.is_mine && <SaveAndMessageBox item={item} />}
        <Panel tone="info" title="Stay safe">
          <p className="text-sm text-slate-700">
            Meet in a public, staffed place. Never share passwords, PINs or bank codes. <Link to="/safety" className="font-semibold text-brand-700 underline">Safety guide</Link>
          </p>
        </Panel>
        {!item.is_mine && <ReportButton targetType="item" targetId={item.id} />}
      </aside>
    </article>
  )
}

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-slate-500">{label}</dt>
      <dd className="font-medium">{value}</dd>
    </div>
  )
}

function StatusNotice({ item }: { item: Item }) {
  if (item.status === 'returned') return <Alert kind="success">This item was returned to its owner. The report is resolved.</Alert>
  if (item.status === 'closed') return <Alert kind="info">The owner of this report closed it.</Alert>
  if (item.status === 'expired') return <Alert kind="info">This report expired.</Alert>
  if (item.status === 'claim_pending') return <Alert kind="info">A claim on this item is being reviewed.</Alert>
  if (item.status === 'draft') return <Alert kind="info">This is a draft. Only you can see it until you publish.</Alert>
  if ((item.status === 'hidden' || item.status === 'removed') && item.is_mine) {
    return (
      <div className="space-y-3">
        <Alert kind="error">A moderator {item.status === 'hidden' ? 'hid' : 'removed'} this report.{item.status_reason ? ` Reason: ${item.status_reason}` : ''}</Alert>
        <AppealBox itemId={item.id} />
      </div>
    )
  }
  return null
}

function AppealBox({ itemId }: { itemId: string }) {
  const [message, setMessage] = useState('')
  const [state, setState] = useState<{ kind: 'success' | 'error'; text: string } | null>(null)
  return (
    <Panel title="Appeal this decision">
      {state && <Alert kind={state.kind}>{state.text}</Alert>}
      {state?.kind !== 'success' && (
        <div className="mt-3 space-y-3">
          <TextAreaField label="Tell us why this decision should change" value={message} maxLength={1000} onChange={(e) => setMessage(e.target.value)} />
          <Button disabled={message.trim().length < 10} onClick={async () => {
            try { setState({ kind: 'success', text: (await reports.appeal(itemId, message)).message }) } catch (e) { setState({ kind: 'error', text: errorMessage(e) }) }
          }}>Send appeal</Button>
        </div>
      )}
    </Panel>
  )
}

function Gallery({ item }: { item: Item }) {
  const [index, setIndex] = useState(0)
  if (item.images.length === 0) return null
  const current = item.images[Math.min(index, item.images.length - 1)]
  return (
    <section aria-label="Photos" className="space-y-3">
      <img src={mediaUrl(current.url)} alt={`${item.title}, photo ${index + 1} of ${item.images.length}`}
        className="max-h-[28rem] w-full rounded-2xl bg-slate-100 object-contain ring-1 ring-slate-200" />
      {item.images.length > 1 && (
        <ul className="flex gap-2">
          {item.images.map((img, i) => (
            <li key={img.id}>
              <button onClick={() => setIndex(i)} aria-label={`Show photo ${i + 1}`} aria-pressed={i === index}
                className={`overflow-hidden rounded-lg ring-2 ${i === index ? 'ring-brand-600' : 'ring-transparent'}`}>
                <img src={mediaUrl(img.thumb_url)} alt="" className="size-16 object-cover" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

// ---------------------------------------------------------------- owner

function OwnerActions({ item, onChange }: { item: Item; onChange: () => void }) {
  const { user } = useAuth()
  const navigate = useNavigate()
  const [error, setError] = useState('')
  const run = (fn: () => Promise<unknown>) => async () => {
    setError('')
    try {
      await fn()
      onChange()
    } catch (e) {
      setError(errorMessage(e))
    }
  }
  const edit = <Link to={`/items/${item.id}/edit`} className="inline-flex items-center justify-center rounded-lg bg-white px-4 py-2.5 text-sm font-semibold ring-1 ring-slate-300 hover:bg-slate-50">Edit report</Link>
  const s = item.status

  return (
    <Panel title="Manage your report">
      <div className="flex flex-col items-stretch gap-3">
        {error && <Alert kind="error">{error}</Alert>}
        {s === 'draft' && (
          <>
            {user && !user.email_verified && <p className="text-sm text-amber-800">Verify your email to publish.</p>}
            <Button onClick={run(() => reports.publish(item.id))}>Publish report</Button>
          </>
        )}
        {(s === 'closed' || s === 'expired') && <Button onClick={run(() => reports.reopen(item.id))}>Reopen report</Button>}
        {['draft', 'open', 'claim_pending', 'closed', 'expired'].includes(s) && edit}
        {s === 'open' && (
          <ConfirmButton
            label={item.report_type === 'LOST' ? 'I got it back' : 'Mark as returned'}
            confirmLabel="Yes, mark as returned"
            message="Mark this item as returned? The report will be resolved."
            onConfirm={run(() => reports.resolve(item.id))}
          />
        )}
        {s === 'open' && <ConfirmButton label="Close report" message="Close this report? It will leave search. You can reopen it later." onConfirm={run(() => reports.close(item.id))} />}
        {['draft', 'open', 'closed', 'expired', 'returned'].includes(s) && (
          <ConfirmButton variant="danger" label="Delete report" confirmLabel="Yes, delete" message="Delete this report? This cannot be undone."
            onConfirm={run(async () => { await reports.remove(item.id); navigate('/my/reports') })} />
        )}
        {s === 'claim_pending' && <p className="text-sm text-slate-600">Review the claims below. You cannot close or delete while a claim is open.</p>}
        {item.expires_at && s === 'open' && <p className="text-xs text-slate-500">Expires {formatDate(item.expires_at, user?.preferred_timezone ?? 'UTC')}</p>}
      </div>
    </Panel>
  )
}

function ClaimsList({ itemId }: { itemId: string }) {
  const { data, loading } = useApi(() => claimsApi.forItem(itemId), [itemId])
  if (loading) return null
  return (
    <Panel title="Claims on this item">
      {!data || data.length === 0 ? <p className="text-sm text-slate-600">No claims yet.</p> : (
        <ul className="divide-y divide-slate-100">
          {data.map((c) => (
            <li key={c.id} className="flex items-center justify-between py-2">
              <Link to={`/claims/${c.id}`} className="font-medium text-brand-700 underline">{c.claimant_display_name}</Link>
              <span className="text-sm text-slate-600">{c.status.replace('_', ' ')}</span>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  )
}

function ResponsesList({ itemId }: { itemId: string }) {
  const { data, loading, reload } = useApi(() => reports.responses(itemId), [itemId])
  const [error, setError] = useState('')
  if (loading) return null
  const act = async (id: string, a: 'request_found_report' | 'dismiss') => {
    try { await reports.actOnResponse(id, a); reload() } catch (e) { setError(errorMessage(e)) }
  }
  return (
    <Panel title="Messages from finders">
      {error && <Alert kind="error">{error}</Alert>}
      {!data || data.length === 0 ? <p className="text-sm text-slate-600">Nobody has responded yet. Finders can message you without seeing your contact details.</p> : (
        <ul className="space-y-4">
          {data.filter((r) => r.status !== 'dismissed').map((r) => (
            <li key={r.id} className="rounded-lg bg-slate-50 p-4">
              <p className="text-sm text-slate-500">{r.responder_display_name} · {formatDate(r.created_at)}</p>
              <p className="mt-1 whitespace-pre-wrap">{r.message}</p>
              {r.image_url && <img src={mediaUrl(r.image_url)} alt="Finder attachment" className="mt-2 max-h-48 rounded-lg object-cover" />}
              {r.found_item && <Link to={`/items/${r.found_item.id}`} className="mt-2 inline-block text-sm font-semibold text-brand-700 underline">Open their found report: {r.found_item.title}</Link>}
              {r.status === 'found_report_requested' && <p className="mt-2 text-sm text-slate-600">You asked them to publish a found report.</p>}
              <div className="mt-3 flex flex-wrap gap-2">
                {!r.found_item && r.status === 'new' && <Button variant="secondary" onClick={() => void act(r.id, 'request_found_report')}>Ask them to publish a found report</Button>}
                <Button variant="secondary" onClick={() => void act(r.id, 'dismiss')}>Dismiss</Button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  )
}

// ---------------------------------------------------------------- visitors and other users

function VisitorActions({ item }: { item: Item }) {
  const { user } = useAuth()
  const location = useLocation()
  const open = item.status === 'open' || item.status === 'claim_pending'
  if (!open) return null
  const found = item.report_type === 'FOUND'
  if (item.report_type === 'LOST' && item.status !== 'open') return null

  if (!user) {
    return (
      <Panel title={found ? 'Is this yours?' : 'Did you find this?'}>
        <Link to="/login" state={{ from: location.pathname }} className="inline-flex w-full justify-center rounded-lg bg-brand-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-brand-800">
          Sign in to continue
        </Link>
      </Panel>
    )
  }
  if (!user.email_verified) {
    return <Panel title={found ? 'Is this yours?' : 'Did you find this?'}><p className="text-sm text-amber-800">Verify your email first. Check your inbox for the link.</p></Panel>
  }
  return (
    <div className="space-y-4">
      <VisitorPrimaryActions item={item} />
    </div>
  )
}

function VisitorPrimaryActions({ item }: { item: Item }) {
  const navigate = useNavigate()
  const [chatErr, setChatErr] = useState('')
  const [chatBusy, setChatBusy] = useState(false)
  const found = item.report_type === 'FOUND'

  async function contactNow() {
    setChatErr('')
    setChatBusy(true)
    try {
      await discoveryApi.startConversation(item.id)
      navigate('/messages')
    } catch (e) {
      setChatErr(errorMessage(e))
      setChatBusy(false)
    }
  }

  return (
    <>
      <Panel title={found ? 'Is this yours?' : 'Did you find this?'}>
        <div className="space-y-3">
          {chatErr && <Alert kind="error">{chatErr}</Alert>}
          <p className="text-sm text-slate-600">
            {found
              ? 'Message the finder directly in private chat to verify and arrange pickup.'
              : 'Message the owner directly in private chat without sharing your phone or email.'}
          </p>
          <Button className="w-full" loading={chatBusy} onClick={contactNow}>
            {found ? 'Contact finder' : 'Contact owner'}
          </Button>
        </div>
      </Panel>
      {found ? <ClaimForm item={item} /> : <ResponseForm item={item} />}
    </>
  )
}

function ClaimForm({ item }: { item: Item }) {
  const navigate = useNavigate()
  const [open, setOpen] = useState(false)
  const form = useApi(() => (open ? reports.claimForm(item.id) : Promise.resolve(null)), [open, item.id])
  const [answers, setAnswers] = useState<string[]>([])
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const questions = form.data?.questions ?? []

  async function submit() {
    setError('')
    if (questions.some((_, i) => !(answers[i] ?? '').trim())) return setError('Please answer every question.')
    setBusy(true)
    try {
      const claim = await claimsApi.create(item.id, questions.map((_, i) => (answers[i] ?? '').trim()), message)
      navigate(`/claims/${claim.id}`)
    } catch (e) {
      setError(errorMessage(e))
      setBusy(false)
    }
  }

  if (!open) {
    return (
      <Panel title="Is this yours?">
        <p className="mb-3 text-sm text-slate-600">Answer a few private questions to prove it is yours. The finder decides.</p>
        <Button className="w-full" onClick={() => setOpen(true)}>This is mine</Button>
      </Panel>
    )
  }
  return (
    <Panel title="Claim this item">
      {form.loading ? <Spinner /> : (
        <div className="space-y-4">
          {(error || form.error) && <Alert kind="error">{error || form.error}</Alert>}
          <p className="text-sm text-slate-600">Only the finder sees your answers. Do not share passwords or card numbers.</p>
          {questions.map((q, i) => (
            <TextAreaField key={q} label={q} rows={2} maxLength={500} value={answers[i] ?? ''}
              onChange={(e) => setAnswers((a) => { const n = [...a]; n[i] = e.target.value; return n })} />
          ))}
          <TextAreaField label="Anything else? (optional)" rows={2} maxLength={1000} value={message} onChange={(e) => setMessage(e.target.value)} />
          <div className="flex gap-2">
            <Button loading={busy} onClick={() => void submit()}>Submit claim</Button>
            <Button variant="secondary" onClick={() => setOpen(false)}>Cancel</Button>
          </div>
        </div>
      )}
    </Panel>
  )
}

function ResponseForm({ item }: { item: Item }) {
  const [open, setOpen] = useState(false)
  const mine = useApi(() => (open ? reports.mine({ type: 'FOUND' }) : Promise.resolve(null)), [open])
  const [message, setMessage] = useState('')
  const [foundId, setFoundId] = useState('')
  const [photo, setPhoto] = useState<File | null>(null)
  const [state, setState] = useState<{ kind: 'success' | 'error'; text: string } | null>(null)
  const [busy, setBusy] = useState(false)
  const options = mine.data?.items.filter((i) => i.status === 'open') ?? []

  if (!open) {
    return (
      <Panel title="Did you find this?">
        <p className="mb-3 text-sm text-slate-600">Message the owner without sharing your contact details.</p>
        <Button className="w-full" onClick={() => setOpen(true)}>I may have found this</Button>
      </Panel>
    )
  }
  if (state?.kind === 'success') return <Panel title="Sent"><Alert kind="success">{state.text}</Alert></Panel>
  return (
    <Panel title="I may have found this">
      <div className="space-y-4">
        {state && <Alert kind={state.kind}>{state.text}</Alert>}
        <TextAreaField label="Describe what you found" hint="Where and when? What does it look like?" maxLength={1000} value={message} onChange={(e) => setMessage(e.target.value)} />
        {options.length > 0 && (
          <SelectField label="Link your found report (optional)" value={foundId} onChange={(e) => setFoundId(e.target.value)}>
            <option value="">None</option>
            {options.map((o) => <option key={o.id} value={o.id}>{o.title}</option>)}
          </SelectField>
        )}
        <div>
          <label className="block text-sm font-medium text-slate-800">Optional photo</label>
          <input type="file" accept="image/jpeg,image/png,image/webp" className="mt-1 text-xs"
            onChange={(e) => setPhoto(e.target.files?.[0] ?? null)} />
        </div>
        <div className="flex gap-2">
          <Button loading={busy} disabled={message.trim().length < 10} onClick={async () => {
            setBusy(true)
            try {
              const res = await reports.respond(item.id, message.trim(), foundId || null)
              if (photo) await reports.uploadResponseImage(res.id, photo)
              setState({ kind: 'success', text: 'Sent. The owner can reply by asking you to publish a found report.' })
            }
            catch (e) { setState({ kind: 'error', text: errorMessage(e) }); setBusy(false) }
          }}>Send</Button>
          <Button variant="secondary" onClick={() => setOpen(false)}>Cancel</Button>
        </div>
      </div>
    </Panel>
  )
}

function SaveAndMessageBox({ item }: { item: Item }) {
  const navigate = useNavigate()
  const [saved, setSaved] = useState(false)
  const [err, setErr] = useState('')

  useEffect(() => {
    discoveryApi.savedItems().then((list) => setSaved(list.some((i) => i.id === item.id))).catch(() => {})
  }, [item.id])

  async function toggleSave() {
    if (saved) {
      await discoveryApi.unsaveItem(item.id)
      setSaved(false)
    } else {
      await discoveryApi.saveItem(item.id)
      setSaved(true)
    }
  }

  async function startChat() {
    setErr('')
    try {
      await discoveryApi.startConversation(item.id)
      navigate('/messages')
    } catch (e) {
      setErr(errorMessage(e))
    }
  }

  return (
    <Panel title="Actions">
      <div className="space-y-2">
        {err && <Alert kind="error">{err}</Alert>}
        <Button variant="secondary" className="w-full" onClick={toggleSave}>
          {saved ? 'Saved (click to remove)' : 'Save listing'}
        </Button>
        {(item.status === 'open' || item.status === 'claim_pending') && (
          <Button variant="secondary" className="w-full" onClick={startChat}>
            Message owner
          </Button>
        )}
      </div>
    </Panel>
  )
}

function PotentialMatchesPanel({ itemId, hasImages }: { itemId: string; hasImages: boolean }) {
  const [matches, setMatches] = useState<PotentialMatch[] | null>(null)
  const [visual, setVisual] = useState<{ similarity: number; item: PotentialMatch['item'] }[]>([])

  useEffect(() => {
    discoveryApi.potentialMatches(itemId).then(setMatches).catch(() => setMatches([]))
    if (hasImages) {
      aiApi.similarVisual(itemId).then(setVisual).catch(() => {})
    }
  }, [itemId, hasImages])

  if (matches === null) return null
  if (matches.length === 0 && visual.length === 0) return null

  return (
    <Panel title="Potential matches (advisory suggestions)">
      <p className="mb-3 text-xs text-slate-600">
        Suggestions are based on category, location, date, keywords, and photo similarity — never proof of ownership.
      </p>
      {matches.length > 0 && (
        <ul className="space-y-3">
          {matches.map((m) => (
            <li key={m.match_id} className="rounded-lg bg-slate-50 p-3 text-sm">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <Link to={`/items/${m.item.id}`} className="font-semibold text-brand-700 underline">
                  {m.item.title} ({m.item.city})
                </Link>
                <span className="rounded-full bg-brand-100 px-2 py-0.5 text-xs font-semibold text-brand-800">
                  {Math.round(m.score * 100)}% match · {m.match_type}
                </span>
              </div>
              <p className="mt-1 text-xs text-slate-600">{m.reasons.join(' · ')}</p>
              <div className="mt-2 flex gap-2">
                <Button variant="secondary" onClick={async () => {
                  await discoveryApi.matchFeedback(m.match_id, 'dismissed')
                  setMatches((prev) => prev?.filter((x) => x.match_id !== m.match_id) ?? null)
                }}>Dismiss</Button>
                <Button variant="secondary" onClick={async () => {
                  await discoveryApi.matchFeedback(m.match_id, 'reported_incorrect')
                  setMatches((prev) => prev?.filter((x) => x.match_id !== m.match_id) ?? null)
                }}>Not a match</Button>
              </div>
            </li>
          ))}
        </ul>
      )}
      {visual.length > 0 && (
        <div className="mt-4 border-t border-slate-200 pt-3">
          <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">Visually similar photos</h3>
          <div className="flex flex-wrap gap-3">
            {visual.map((v) => (
              <Link key={v.item.id} to={`/items/${v.item.id}`} className="rounded-lg border border-slate-200 p-2 text-xs hover:bg-slate-50">
                {v.item.title} ({Math.round(v.similarity * 100)}% visual)
              </Link>
            ))}
          </div>
        </div>
      )}
    </Panel>
  )
}
