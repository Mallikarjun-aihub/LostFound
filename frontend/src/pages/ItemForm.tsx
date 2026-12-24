import { zodResolver } from '@hookform/resolvers/zod'
import { useEffect, useMemo, useState } from 'react'
import { useForm } from 'react-hook-form'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { z } from 'zod'
import { aiApi, errorMessage, mediaUrl, orgsApi, reports, type Item, type ItemInput } from '../api'
import { useAuth } from '../auth/AuthContext'
import { Alert, Button, TextField } from '../components/ui'
import { Panel, SelectField, Spinner, TextAreaField } from '../components/shared'
import { COUNTRIES } from '../countries'
import { nowLocalInput, toLocalInput } from '../format'
import { useApi } from '../useApi'

const MAX_IMAGES = 5

const schema = z.object({
  title: z.string().trim().min(3, 'Enter at least 3 characters').max(120),
  description: z.string().trim().min(10, 'Describe it in at least 10 characters').max(2000),
  event_at: z.string().min(1, 'Choose when'),
  country_code: z.string(),
  region: z.string().max(100),
  city: z.string().trim().min(1, 'Enter a city').max(100),
  approximate_location: z.string().max(200),
  venue: z.string().max(150),
  private_details: z.string().max(2000),
  q1: z.string().max(200),
  q2: z.string().max(200),
  q3: z.string().max(200),
})
type Form = z.infer<typeof schema>

export default function ItemForm({ type }: { type?: 'LOST' | 'FOUND' }) {
  const { id } = useParams()
  const isEdit = Boolean(id)
  const existing = useApi(() => (id ? reports.get(id) : Promise.resolve(undefined)), [id])
  if (isEdit && existing.loading) return <Spinner />
  if (isEdit && (existing.error || !existing.data)) return <Alert kind="error">{existing.error ?? 'Not found'}</Alert>
  if (existing.data && !existing.data.is_mine) return <Alert kind="error">You can only edit your own reports.</Alert>
  return <FormBody type={existing.data?.report_type ?? type ?? 'LOST'} item={existing.data} />
}

function FormBody({ type, item }: { type: 'LOST' | 'FOUND'; item?: Item }) {
  const { user } = useAuth()
  const navigate = useNavigate()
  const cats = useApi(() => reports.categories(), [])
  const found = type === 'FOUND'
  const isDraft = !item || item.status === 'draft'
  const locked = item?.status === 'claim_pending'

  const all = cats.data ?? []
  const parents = all.filter((c) => c.parent_id === null)
  const initialCat = item?.category
  const [parentId, setParentId] = useState(initialCat ? String(initialCat.parent_id ?? initialCat.id) : '')
  const [childId, setChildId] = useState(initialCat?.parent_id ? String(initialCat.id) : '')
  const children = all.filter((c) => String(c.parent_id) === parentId)
  const categoryId = Number(childId || parentId || 0)
  const category = all.find((c) => c.id === categoryId)

  const [files, setFiles] = useState<File[]>([])
  const previews = useMemo(() => files.map((f) => URL.createObjectURL(f)), [files])
  useEffect(() => () => previews.forEach((u) => URL.revokeObjectURL(u)), [previews])
  const [existingImages, setExistingImages] = useState(item?.images ?? [])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [lat, setLat] = useState<number | null>(item?.latitude ?? null)
  const [lng, setLng] = useState<number | null>(item?.longitude ?? null)
  const [locMsg, setLocMsg] = useState('')
  const [orgId, setOrgId] = useState(item?.organization_id ?? '')
  const [rewardNote, setRewardNote] = useState(item?.reward_note ?? '')
  const [aiTips, setAiTips] = useState<string[]>([])
  const orgs = useApi(() => orgsApi.mine(), [])

  const qs = item?.private?.verification_questions ?? []
  const { register, handleSubmit, getValues, setValue, formState: { errors } } = useForm<Form>({
    resolver: zodResolver(schema),
    defaultValues: {
      title: item?.title ?? '', description: item?.description ?? '',
      event_at: item ? toLocalInput(item.event_at) : nowLocalInput(),
      country_code: item?.country_code && item.country_code !== 'XX' ? item.country_code : '',
      region: item?.region ?? '', city: item?.city ?? '',
      approximate_location: item?.approximate_location ?? '', venue: item?.venue ?? '',
      private_details: item?.private?.details ?? '', q1: qs[0] ?? '', q2: qs[1] ?? '', q3: qs[2] ?? '',
    },
  })

  const photosBlocked = Boolean(category?.is_high_risk)
  const blocked = Boolean(category?.is_blocked)

  async function save(values: Form, publish: boolean) {
    setError('')
    if (!categoryId) return setError('Please choose a category.')
    const questions = [values.q1, values.q2, values.q3].map((q) => q.trim()).filter(Boolean)
    if (questions.some((q) => q.length < 5)) return setError('Each verification question needs at least 5 characters.')

    const payload: ItemInput = {
      title: values.title, description: values.description, category_id: categoryId,
      event_at: new Date(values.event_at).toISOString(), country_code: values.country_code || 'XX',
      region: values.region.trim() || null, city: values.city, approximate_location: values.approximate_location.trim() || null,
      venue: values.venue.trim() || null, latitude: lat, longitude: lng,
      organization_id: orgId || null, reward_note: rewardNote.trim() || null,
      private_details: values.private_details.trim() || null,
      verification_questions: found ? questions : [],
    }
    setBusy(true)
    const notes: string[] = []
    try {
      let saved: Item
      if (item) {
        const { verification_questions, ...rest } = payload
        saved = await reports.update(item.id, locked ? rest : found ? { ...rest, verification_questions } : rest)
      } else {
        saved = await reports.create({ ...payload, report_type: type })
      }
      for (const f of files) {
        try {
          await reports.uploadImage(saved.id, f)
        } catch (e) {
          notes.push(`Photo "${f.name}": ${errorMessage(e)}`)
        }
      }
      if (publish && saved.status === 'draft') {
        try {
          await reports.publish(saved.id)
        } catch (e) {
          notes.push(`Not published yet: ${errorMessage(e)} Your report is saved as a draft.`)
        }
      }
      navigate(`/items/${saved.id}`, { state: { notice: notes.join(' ') || undefined } })
    } catch (e) {
      setError(errorMessage(e))
      setBusy(false)
    }
  }

  function pick(list: FileList | null) {
    if (!list) return
    // Copy the files NOW: the input is cleared right after this call, which empties a live FileList.
    const chosen = Array.from(list)
    const room = MAX_IMAGES - existingImages.length - files.length
    setFiles((prev) => [...prev, ...chosen.slice(0, Math.max(room, 0))])
  }

  async function removeExisting(imageId: string) {
    if (!item) return
    try {
      await reports.deleteImage(item.id, imageId)
      setExistingImages((imgs) => imgs.filter((i) => i.id !== imageId))
    } catch (e) {
      setError(errorMessage(e))
    }
  }

  const title = item ? 'Edit report' : found ? 'Report a found item' : 'Report a lost item'
  const publicHint = 'Public: anyone can see this.'

  return (
    <form noValidate className="mx-auto max-w-2xl space-y-6" onSubmit={(e) => e.preventDefault()}>
      <header>
        <h1 className="text-3xl font-bold tracking-tight">{title}</h1>
        <p className="mt-1 text-slate-600">
          {found ? 'Thank you for helping. Share only general details; keep unique ones private.' : 'The more precise (but not secret) details you share, the easier it is to match.'}
        </p>
      </header>
      {error && <Alert kind="error">{error}</Alert>}
      {user && !user.email_verified && (
        <Alert kind="info">You can save a draft now. Verify your email to publish.</Alert>
      )}

      <Panel title="1. What is it?">
        <div className="space-y-4">
          <TextField label="Title" hint={publicHint} error={errors.title?.message} {...register('title')} />
          <div className="grid gap-4 sm:grid-cols-2">
            <SelectField label="Category" value={parentId} onChange={(e) => { setParentId(e.target.value); setChildId('') }}>
              <option value="">Choose…</option>
              {parents.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </SelectField>
            {children.length > 0 && (
              <SelectField label="Subcategory (optional)" value={childId} onChange={(e) => setChildId(e.target.value)}>
                <option value="">Any</option>
                {children.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </SelectField>
            )}
          </div>
          {blocked && (
            <Alert kind="error">
              This kind of item cannot be listed on Lost &amp; Found. If you found one, please contact the local police or authorities.
            </Alert>
          )}
          {category?.is_high_risk && (
            <Alert kind="info">
              For identity documents, cards and cash: do not post photos or numbers. Return documents and cards to the issuing
              authority, a police station or a staffed lost-property office.
            </Alert>
          )}
          <TextAreaField label="Description" hint={`${publicHint} Do not include ID numbers, addresses or card numbers.`}
            error={errors.description?.message} {...register('description')} />
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              variant="secondary"
              onClick={async () => {
                const res = await aiApi.suggestListing(getValues('title'), getValues('description'))
                setAiTips(res.tips)
                if (res.suggested_category) {
                  const sc = all.find((c) => c.id === res.suggested_category!.id)
                  if (sc) {
                    if (sc.parent_id) { setParentId(String(sc.parent_id)); setChildId(String(sc.id)) }
                    else { setParentId(String(sc.id)); setChildId('') }
                  }
                }
              }}
            >
              AI suggest category &amp; tips
            </Button>
            {'webkitSpeechRecognition' in window && (
              <Button
                type="button"
                variant="secondary"
                onClick={() => {
                  const SR = (window as unknown as { webkitSpeechRecognition: new () => { lang: string; onresult: (e: { results: { [i: number]: { [j: number]: { transcript: string } } } }) => void; start: () => void } }).webkitSpeechRecognition
                  const rec = new SR()
                  rec.lang = user?.preferred_language || 'en-US'
                  rec.onresult = (ev) => {
                    const text = ev.results[0][0].transcript
                    setValue('description', `${getValues('description')} ${text}`.trim())
                  }
                  rec.start()
                }}
              >
                Voice input
              </Button>
            )}
          </div>
          {aiTips.length > 0 && (
            <Alert kind="info">
              <ul className="list-disc pl-4 text-xs space-y-1">
                {aiTips.map((tip) => <li key={tip}>{tip}</li>)}
              </ul>
            </Alert>
          )}
        </div>
      </Panel>

      <Panel title="2. When and where?">
        <div className="space-y-4">
          <TextField label={found ? 'When did you find it?' : 'When did you lose it?'} type="datetime-local" max={nowLocalInput()}
            hint="Your best estimate is fine." error={errors.event_at?.message} {...register('event_at')} />
          <div className="grid gap-4 sm:grid-cols-2">
            <TextField label="City" error={errors.city?.message} {...register('city')} />
            <SelectField label="Country (optional)" {...register('country_code')}>
              <option value="">Any / not specified</option>
              {COUNTRIES.map((c) => <option key={c.code} value={c.code}>{c.name}</option>)}
            </SelectField>
            <TextField label="State or region (optional)" {...register('region')} />
            <TextField label="Area or neighbourhood (optional)" hint="Approximate only. Never your home address." {...register('approximate_location')} />
          </div>
          <TextField label="Venue or landmark (optional)" hint={publicHint} {...register('venue')} />
          <div className="flex flex-wrap items-center gap-3 rounded-lg bg-[#F8FAFC] p-3 text-xs dark:bg-[#080F1C]">
            <Button
              type="button"
              variant="secondary"
              onClick={() => {
                setLocMsg('')
                if (!navigator.geolocation) {
                  setLocMsg('Browser location is not supported; enter your city manually.')
                  return
                }
                navigator.geolocation.getCurrentPosition(
                  async (pos) => {
                    const la = Number(pos.coords.latitude.toFixed(2))
                    const lo = Number(pos.coords.longitude.toFixed(2))
                    setLat(la)
                    setLng(lo)
                    try {
                      const r = await fetch(`https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${la}&lon=${lo}`)
                      if (r.ok) {
                        const d = await r.json() as { address?: { city?: string; town?: string; village?: string; country_code?: string } }
                        const c = d.address?.city || d.address?.town || d.address?.village
                        if (c && !getValues('city')) setValue('city', c)
                        if (d.address?.country_code && !getValues('country_code')) {
                          setValue('country_code', d.address.country_code.toUpperCase())
                        }
                      }
                    } catch { /* optional reverse geocode */ }
                  },
                  () => setLocMsg('Location access was denied or unavailable. Enter your city manually.'),
                )
              }}
            >
              Use approximate map location
            </Button>
            {lat != null && lng != null && (
              <span className="text-slate-600 dark:text-[#94A3B8]">Approximate coordinates set ({lat}, {lng})</span>
            )}
            {locMsg && <span className="text-amber-700 dark:text-amber-300">{locMsg}</span>}
          </div>
          {(orgs.data?.length ?? 0) > 0 && (
            <SelectField label="Organization workspace (optional)" value={orgId} onChange={(e) => setOrgId(e.target.value)}>
              <option value="">Personal report</option>
              {orgs.data!.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
            </SelectField>
          )}
          <TextField label="Optional reward note (no payments handled on site)" value={rewardNote} maxLength={200}
            onChange={(e) => setRewardNote(e.target.value)} placeholder="e.g. Small thank-you reward offered" />
        </div>
      </Panel>

      <Panel title="3. Photos">
        {photosBlocked ? (
          <p className="text-sm text-slate-600">Photos are turned off for this category to protect sensitive documents.</p>
        ) : (
          <div className="space-y-3">
            <p className="text-sm text-slate-600">Up to {MAX_IMAGES} photos (JPEG, PNG or WebP, max 5 MB). Location data in photos is removed. Cover ID numbers, addresses and card numbers.</p>
            <ul className="flex flex-wrap gap-3">
              {existingImages.map((img) => (
                <li key={img.id} className="relative">
                  <img src={mediaUrl(img.thumb_url)} alt="Uploaded photo" className="size-24 rounded-lg object-cover" />
                  <button type="button" onClick={() => void removeExisting(img.id)} aria-label="Remove this photo"
                    className="absolute -right-2 -top-2 grid size-6 place-items-center rounded-full bg-slate-900 text-xs text-white">×</button>
                </li>
              ))}
              {previews.map((src, i) => (
                <li key={src} className="relative">
                  <img src={src} alt={`New photo ${i + 1}`} className="size-24 rounded-lg object-cover" />
                  <button type="button" onClick={() => setFiles((f) => f.filter((_, j) => j !== i))} aria-label="Remove this photo"
                    className="absolute -right-2 -top-2 grid size-6 place-items-center rounded-full bg-slate-900 text-xs text-white">×</button>
                </li>
              ))}
            </ul>
            {existingImages.length + files.length < MAX_IMAGES && (
              <input type="file" accept="image/jpeg,image/png,image/webp" multiple aria-label="Add photos"
                onChange={(e) => { pick(e.target.files); e.target.value = '' }} className="block text-sm" />
            )}
          </div>
        )}
      </Panel>

      <Panel title="Optional: extra details & verification questions" tone="info">
        <details className="space-y-4">
          <summary className="cursor-pointer text-sm font-semibold text-slate-800">
            Add private verification details, questions, venue, or reward (optional)
          </summary>
          <div className="mt-4 space-y-4">
            <p className="text-sm text-slate-700">
              <strong>Never shown publicly.</strong> {found
                ? 'Optional: keep unique details private or add questions if you want claimants to answer them before chatting.'
                : 'Only you can see this. Keep unique details here instead of in the public description.'}
            </p>
            <TextAreaField label={found ? 'Unique details you noticed (optional)' : 'Unique identifying details (optional)'}
              hint="For example: engraving, serial number ending, what is inside." error={errors.private_details?.message}
              {...register('private_details')} />
            {found && (
              <fieldset className="space-y-3" disabled={locked}>
                <legend className="text-sm font-medium">Verification questions (optional, 1 to 3)</legend>
                <TextField label="Question 1 (optional)" {...register('q1')} />
                <TextField label="Question 2 (optional)" {...register('q2')} />
                <TextField label="Question 3 (optional)" {...register('q3')} />
                {locked && <p className="text-sm text-amber-800">Questions are locked while a claim is open.</p>}
              </fieldset>
            )}
          </div>
        </details>
      </Panel>

      <div className="flex flex-wrap gap-3">
        {isDraft ? (
          <>
            <Button loading={busy} disabled={blocked} onClick={handleSubmit((v) => save(v, true))}>Publish report</Button>
            <Button variant="secondary" loading={busy} disabled={blocked} onClick={handleSubmit((v) => save(v, false))}>Save as draft</Button>
          </>
        ) : (
          <Button loading={busy} disabled={blocked} onClick={handleSubmit((v) => save(v, false))}>Save changes</Button>
        )}
        <Link to={item ? `/items/${item.id}` : '/'} className="inline-flex items-center rounded-lg px-4 py-2.5 text-sm font-semibold ring-1 ring-slate-300">Cancel</Link>
      </div>
    </form>
  )
}
