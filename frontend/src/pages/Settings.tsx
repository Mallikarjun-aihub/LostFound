import { zodResolver } from '@hookform/resolvers/zod'
import { useEffect, useState } from 'react'
import { useForm } from 'react-hook-form'
import { useNavigate } from 'react-router-dom'
import { z } from 'zod'
import { api, ApiError, discoveryApi, mediaUrl } from '../api'
import { useAuth } from '../auth/AuthContext'
import { Alert, Button, TextField } from '../components/ui'
import { LANGUAGES } from '../i18n'

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="rounded-2xl border border-[#E2E8F0] bg-white p-6 shadow-xs dark:border-[#263449] dark:bg-[#111C2E]">
      <h2 className="text-lg font-semibold">{title}</h2>
      <div className="mt-4">{children}</div>
    </section>
  )
}

const profileSchema = z.object({
  display_name: z.string().trim().min(2, 'Enter at least 2 characters').max(80),
  preferred_timezone: z.string().min(1),
  preferred_language: z.string().min(2),
})
type ProfileForm = z.infer<typeof profileSchema>

function ProfileSection() {
  const { user, setUser } = useAuth()
  const [status, setStatus] = useState<{ kind: 'success' | 'error'; text: string } | null>(null)
  const [avatarBusy, setAvatarBusy] = useState(false)
  const zones = Array.from(new Set(['UTC', user!.preferred_timezone, ...Intl.supportedValuesOf('timeZone')])).sort()
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<ProfileForm>({
    resolver: zodResolver(profileSchema),
    defaultValues: {
      display_name: user!.display_name,
      preferred_timezone: user!.preferred_timezone,
      preferred_language: user!.preferred_language || 'en',
    },
  })

  async function onSubmit(values: ProfileForm) {
    setStatus(null)
    try {
      setUser(await api.updateMe(values))
      setStatus({ kind: 'success', text: 'Profile saved.' })
    } catch (e) {
      setStatus({ kind: 'error', text: e instanceof ApiError ? e.message : 'Something went wrong.' })
    }
  }

  async function onAvatarChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    if (!file) return
    setAvatarBusy(true)
    setStatus(null)
    try {
      setUser(await api.uploadAvatar(file))
      setStatus({ kind: 'success', text: 'Profile photo updated.' })
    } catch (ex) {
      setStatus({ kind: 'error', text: ex instanceof ApiError ? ex.message : 'Upload failed.' })
    } finally {
      setAvatarBusy(false)
    }
  }

  return (
    <Section title="Profile">
      <div className="mb-5 flex flex-wrap items-center gap-4">
        {user!.avatar_storage_key ? (
          <img
            src={mediaUrl(`/media/avatar/${user!.avatar_storage_key}_t.jpg`)}
            alt={user!.display_name}
            className="size-16 rounded-full object-cover ring-1 ring-slate-200"
          />
        ) : (
          <div className="flex size-16 items-center justify-center rounded-full bg-brand-100 text-lg font-bold text-brand-700">
            {user!.display_name.slice(0, 1).toUpperCase()}
          </div>
        )}
        <div className="flex flex-wrap gap-2">
          <label className="cursor-pointer rounded-lg bg-slate-100 px-3 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-200 dark:bg-[#080F1C] dark:text-[#F1F5F9] dark:ring-1 dark:ring-[#263449]">
            {avatarBusy ? 'Uploading…' : 'Upload photo'}
            <input type="file" accept="image/jpeg,image/png,image/webp" className="hidden" onChange={onAvatarChange} />
          </label>
          {user!.avatar_storage_key && (
            <Button
              type="button"
              variant="secondary"
              onClick={async () => { setUser(await api.deleteAvatar()) }}
            >
              Remove photo
            </Button>
          )}
        </div>
      </div>

      <form onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-4">
        {status && <Alert kind={status.kind}>{status.text}</Alert>}
        <TextField label="Name" error={errors.display_name?.message} {...register('display_name')} />
        <TextField label="Email" value={user!.email} readOnly hint="Email cannot be changed yet." />
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor="lang" className="block text-sm font-medium text-[#0F172A] dark:text-[#F1F5F9]">
              Language
            </label>
            <select
              id="lang"
              className="mt-1 block w-full rounded-lg border border-[#E2E8F0] bg-white px-3 py-2.5 text-sm shadow-xs dark:border-[#263449] dark:bg-[#080F1C] dark:text-[#F1F5F9]"
              {...register('preferred_language')}
            >
              {LANGUAGES.map((l) => (
                <option key={l.code} value={l.code}>{l.label}</option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="tz" className="block text-sm font-medium text-[#0F172A] dark:text-[#F1F5F9]">
              Time zone
            </label>
            <select
              id="tz"
              className="mt-1 block w-full rounded-lg border border-[#E2E8F0] bg-white px-3 py-2.5 text-sm shadow-xs dark:border-[#263449] dark:bg-[#080F1C] dark:text-[#F1F5F9]"
              {...register('preferred_timezone')}
            >
              {zones.map((z) => (
                <option key={z} value={z}>{z}</option>
              ))}
            </select>
          </div>
        </div>
        <Button type="submit" loading={isSubmitting}>
          Save changes
        </Button>
      </form>
    </Section>
  )
}

function NotificationPrefsSection() {
  const { user, setUser } = useAuth()
  const [prefs, setPrefs] = useState<Record<string, boolean>>({
    email_matches: user?.notification_preferences?.email_matches ?? true,
    email_messages: user?.notification_preferences?.email_messages ?? true,
  })
  const [saved, setSaved] = useState(false)

  async function save() {
    setSaved(false)
    const updated = await api.updateMe({ notification_preferences: prefs })
    setUser(updated)
    setSaved(true)
  }

  return (
    <Section title="Notification preferences">
      <div className="space-y-3 text-sm">
        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            className="size-4"
            checked={prefs.email_matches !== false}
            onChange={(e) => setPrefs((p) => ({ ...p, email_matches: e.target.checked }))}
          />
          Email me when potential matches are found
        </label>
        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            className="size-4"
            checked={prefs.email_messages !== false}
            onChange={(e) => setPrefs((p) => ({ ...p, email_messages: e.target.checked }))}
          />
          Email me when I receive new messages
        </label>
        <p className="text-xs text-slate-500 dark:text-[#94A3B8]">Security-critical and claim-decision emails remain enabled.</p>
        {saved && <Alert kind="success">Notification preferences saved.</Alert>}
        <div className="flex items-center gap-3">
          <Button type="button" variant="secondary" onClick={save}>Save preferences</Button>
        </div>
      </div>
    </Section>
  )
}

function BlockedUsersSection() {
  const [blocks, setBlocks] = useState<{ user_id: string; display_name: string }[]>([])

  useEffect(() => {
    discoveryApi.blocks().then(setBlocks).catch(() => {})
  }, [])

  if (blocks.length === 0) return null
  return (
    <Section title="Blocked users">
      <ul className="divide-y divide-slate-200">
        {blocks.map((b) => (
          <li key={b.user_id} className="flex items-center justify-between py-2 text-sm">
            <span>{b.display_name}</span>
            <Button
              variant="secondary"
              onClick={async () => {
                await discoveryApi.unblock(b.user_id)
                setBlocks((prev) => prev.filter((x) => x.user_id !== b.user_id))
              }}
            >
              Unblock
            </Button>
          </li>
        ))}
      </ul>
    </Section>
  )
}

const passwordSchema = z
  .object({
    current: z.string().min(1, 'Enter your current password'),
    password: z.string().min(6, 'Use at least 6 characters').max(128),
    confirm: z.string(),
  })
  .refine((v) => v.password === v.confirm, { path: ['confirm'], message: 'Passwords do not match' })
type PasswordForm = z.infer<typeof passwordSchema>

function PasswordSection() {
  const { setUser } = useAuth()
  const navigate = useNavigate()
  const [serverError, setServerError] = useState('')
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<PasswordForm>({ resolver: zodResolver(passwordSchema) })

  async function onSubmit(values: PasswordForm) {
    setServerError('')
    try {
      await api.changePassword(values.current, values.password)
      setUser(null)
      navigate('/login', { replace: true })
    } catch (e) {
      setServerError(e instanceof ApiError ? e.message : 'Something went wrong.')
    }
  }

  return (
    <Section title="Change password">
      <form onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-4">
        {serverError && <Alert kind="error">{serverError}</Alert>}
        <TextField label="Current password" type="password" autoComplete="current-password" error={errors.current?.message} {...register('current')} />
        <TextField label="New password" type="password" autoComplete="new-password" hint="At least 6 characters. You will be signed out on all devices." error={errors.password?.message} {...register('password')} />
        <TextField label="Repeat new password" type="password" autoComplete="new-password" error={errors.confirm?.message} {...register('confirm')} />
        <Button type="submit" loading={isSubmitting}>
          Change password
        </Button>
      </form>
    </Section>
  )
}

function DeactivateSection() {
  const { user, setUser } = useAuth()
  const navigate = useNavigate()
  const [open, setOpen] = useState(false)
  const [permanent, setPermanent] = useState(false)
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  async function confirm() {
    setBusy(true)
    setError('')
    try {
      await api.deactivate(password || null, permanent)
      setUser(null)
      navigate('/', { replace: true })
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Something went wrong.')
      setBusy(false)
    }
  }

  return (
    <Section title="Deactivate or delete account">
      <p className="text-sm text-slate-600">
        Deactivating signs you out and disables your account. Permanent deletion anonymizes your personal profile data immediately.
      </p>
      {!open ? (
        <Button variant="danger" className="mt-4" onClick={() => setOpen(true)}>
          Deactivate or delete account
        </Button>
      ) : (
        <div className="mt-4 space-y-4">
          {error && <Alert kind="error">{error}</Alert>}
          <label className="flex items-center gap-2 text-sm text-rose-800">
            <input type="checkbox" className="size-4" checked={permanent} onChange={(e) => setPermanent(e.target.checked)} />
            Permanently anonymize &amp; delete my personal profile data
          </label>
          {!user?.oauth_provider && (
            <TextField label="Confirm with your password" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />
          )}
          <div className="flex gap-2">
            <Button variant="danger" loading={busy} disabled={!user?.oauth_provider && !password} onClick={() => void confirm()}>
              {permanent ? 'Permanently delete' : 'Yes, deactivate'}
            </Button>
            <Button variant="secondary" onClick={() => setOpen(false)}>
              Cancel
            </Button>
          </div>
        </div>
      )}
    </Section>
  )
}

export default function Settings() {
  const { user } = useAuth()
  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <h1 className="text-2xl font-bold tracking-tight">Account settings</h1>
      <ProfileSection />
      <NotificationPrefsSection />
      <BlockedUsersSection />
      {!user?.oauth_provider && <PasswordSection />}
      <DeactivateSection />
    </div>
  )
}
