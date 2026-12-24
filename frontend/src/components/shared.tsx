import { useId, useState, type ComponentProps, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { ApiError, mediaUrl, reports, type ItemSummary } from '../api'
import { useAuth } from '../auth/AuthContext'
import { countryName } from '../countries'
import { formatDate } from '../format'
import { t, type MessageKey } from '../i18n'
import { Alert, Button } from './ui'

export function StatusBadge({ status }: { status: string }) {
  const styles: Record<string, string> = {
    open: 'bg-emerald-100 text-emerald-900',
    claim_pending: 'bg-amber-100 text-amber-900',
    returned: 'bg-sky-100 text-sky-900',
    draft: 'bg-slate-200 text-slate-800',
    closed: 'bg-slate-200 text-slate-800',
    expired: 'bg-slate-200 text-slate-800',
    hidden: 'bg-red-100 text-red-900',
    removed: 'bg-red-100 text-red-900',
  }
  // The label is always text, so status is never shown by colour alone.
  return (
    <span className={`inline-block rounded-full px-2.5 py-0.5 text-xs font-semibold ${styles[status] ?? 'bg-slate-200'}`}>
      {t(`status.${status}` as MessageKey)}
    </span>
  )
}

export function TypeBadge({ type }: { type: string }) {
  const lost = type === 'LOST'
  return (
    <span
      className={`inline-block rounded-full px-2.5 py-0.5 text-xs font-bold uppercase tracking-wide ${
        lost ? 'bg-rose-100 text-rose-900' : 'bg-teal-100 text-teal-900'
      }`}
    >
      {t(`type.${type}` as MessageKey)}
    </span>
  )
}

export function ItemCard({ item, timeZone }: { item: ItemSummary; timeZone: string }) {
  return (
    <Link
      to={`/items/${item.id}`}
      className="group flex flex-col overflow-hidden rounded-xl border border-[#E2E8F0] bg-white shadow-xs transition-all duration-200 hover:-translate-y-0.5 hover:border-[#0F766E]/50 hover:shadow-md dark:border-[#263449] dark:bg-[#111C2E] dark:hover:border-[#2DD4BF]/50"
    >
      <div className="relative aspect-[4/3] overflow-hidden bg-[#F8FAFC] dark:bg-[#080F1C]">
        {item.thumb_url ? (
          <img src={mediaUrl(item.thumb_url)} alt="" loading="lazy" className="h-full w-full object-cover transition duration-300 group-hover:scale-105" />
        ) : (
          <div className="flex h-full flex-col items-center justify-center gap-1.5 text-[#94A3B8]">
            <svg className="size-8" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M2.25 15.75l5.159-5.159a2.25 2.25 0 013.182 0l5.159 5.159m-1.5-1.5l1.409-1.409a2.25 2.25 0 013.182 0l2.909 2.909M3.75 19.5h16.5a1.5 1.5 0 001.5-1.5V6a1.5 1.5 0 00-1.5-1.5H3.75A1.5 1.5 0 002.25 6v12a1.5 1.5 0 001.5 1.5z" />
            </svg>
            <span className="text-xs font-medium">No photo</span>
          </div>
        )}
      </div>
      <div className="flex flex-1 flex-col gap-2 p-4">
        <div className="flex flex-wrap items-center gap-2">
          <TypeBadge type={item.report_type} />
          {item.status !== 'open' && <StatusBadge status={item.status} />}
        </div>
        <h3 className="font-semibold leading-snug text-[#0F172A] group-hover:text-[#0F766E] dark:text-[#F1F5F9] dark:group-hover:text-[#2DD4BF]">{item.title}</h3>
        <p className="text-sm text-[#64748B] dark:text-[#94A3B8]">
          {[item.city, countryName(item.country_code)].filter(Boolean).join(', ')}
        </p>
        <p className="mt-auto border-t border-[#E2E8F0] pt-2.5 font-mono text-[11px] text-[#64748B] dark:border-[#263449] dark:text-[#94A3B8]">
          {item.report_type === 'LOST' ? 'Lost' : 'Found'} {formatDate(item.event_at, timeZone)} · {item.category_name}
        </p>
      </div>
    </Link>
  )
}

export function Pagination({ page, total, pageSize, onChange }: { page: number; total: number; pageSize: number; onChange: (p: number) => void }) {
  const pages = Math.max(1, Math.ceil(total / pageSize))
  if (pages <= 1) return null
  return (
    <nav aria-label="Pagination" className="mt-6 flex items-center justify-center gap-3">
      <Button variant="secondary" disabled={page <= 1} onClick={() => onChange(page - 1)}>
        {t('common.previous')}
      </Button>
      <span className="text-sm text-slate-600">
        Page {page} of {pages}
      </span>
      <Button variant="secondary" disabled={page >= pages} onClick={() => onChange(page + 1)}>
        {t('common.next')}
      </Button>
    </nav>
  )
}

export function Spinner() {
  return (
    <p role="status" className="py-10 text-center text-slate-600">
      {t('common.loading')}
    </p>
  )
}

export function EmptyState({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="rounded-xl border border-dashed border-[#E2E8F0] bg-white p-10 text-center dark:border-[#263449] dark:bg-[#111C2E]">
      <p className="font-semibold text-[#0F172A] dark:text-[#F1F5F9]">{title}</p>
      {children && <div className="mt-2 text-sm text-[#64748B] dark:text-[#94A3B8]">{children}</div>}
    </div>
  )
}

export function SelectField({ label, children, className = '', ...props }: ComponentProps<'select'> & { label: string }) {
  const id = useId()
  return (
    <div className={className}>
      <label htmlFor={id} className="block text-sm font-medium text-[#0F172A] dark:text-[#F1F5F9]">
        {label}
      </label>
      <select id={id} {...props} className="mt-1 block w-full rounded-lg border border-[#E2E8F0] bg-white px-3 py-2.5 text-sm text-[#0F172A] shadow-xs dark:border-[#263449] dark:bg-[#080F1C] dark:text-[#F1F5F9]">
        {children}
      </select>
    </div>
  )
}

export function TextAreaField({
  label, error, hint, className = '', ...props
}: ComponentProps<'textarea'> & { label: string; error?: string; hint?: string }) {
  const id = useId()
  return (
    <div className={className}>
      <label htmlFor={id} className="block text-sm font-medium text-[#0F172A] dark:text-[#F1F5F9]">
        {label}
      </label>
      <textarea
        id={id}
        rows={4}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${id}-e` : hint ? `${id}-h` : undefined}
        {...props}
        className={`mt-1 block w-full rounded-lg border bg-white px-3 py-2.5 text-sm text-[#0F172A] shadow-xs dark:bg-[#080F1C] dark:text-[#F1F5F9] ${error ? 'border-red-500' : 'border-[#E2E8F0] dark:border-[#263449]'}`}
      />
      {error ? (
        <p id={`${id}-e`} className="mt-1 text-sm text-red-700 dark:text-red-400">{error}</p>
      ) : hint ? (
        <p id={`${id}-h`} className="mt-1 text-sm text-[#64748B] dark:text-[#94A3B8]">{hint}</p>
      ) : null}
    </div>
  )
}

export function Panel({ title, children, tone = 'plain' }: { title?: string; children: ReactNode; tone?: 'plain' | 'warn' | 'info' }) {
  const tones = {
    plain: 'bg-white ring-[#E2E8F0] dark:bg-[#111C2E] dark:ring-[#263449]',
    warn: 'bg-amber-50 ring-amber-200 dark:bg-amber-950/40 dark:ring-amber-800/60',
    info: 'bg-[#CCFBF1]/50 ring-[#99F6E4] dark:bg-[#123C3B]/60 dark:ring-[#2DD4BF]/30',
  }
  return (
    <section className={`rounded-2xl p-5 shadow-xs ring-1 ${tones[tone]}`}>
      {title && <h2 className="mb-3 text-lg font-semibold text-[#0F172A] dark:text-[#F1F5F9]">{title}</h2>}
      {children}
    </section>
  )
}

// A button that asks "are you sure?" first (PRD UX: confirm before deleting or closing).
export function ConfirmButton({
  label, confirmLabel, message, onConfirm, variant = 'secondary',
}: { label: string; confirmLabel?: string; message: string; onConfirm: () => Promise<void> | void; variant?: 'secondary' | 'danger' }) {
  const [asking, setAsking] = useState(false)
  const [busy, setBusy] = useState(false)
  if (!asking) {
    return <Button variant={variant} onClick={() => setAsking(true)}>{label}</Button>
  }
  return (
    <div role="alertdialog" aria-label={message} className="rounded-lg bg-slate-50 p-3 ring-1 ring-slate-200">
      <p className="text-sm">{message}</p>
      <div className="mt-2 flex gap-2">
        <Button
          variant={variant === 'danger' ? 'danger' : 'primary'}
          loading={busy}
          onClick={async () => {
            setBusy(true)
            try {
              await onConfirm()
            } finally {
              setBusy(false)
              setAsking(false)
            }
          }}
        >
          {confirmLabel ?? label}
        </Button>
        <Button variant="secondary" onClick={() => setAsking(false)}>{t('common.cancel')}</Button>
      </div>
    </div>
  )
}

const REASONS: [string, string][] = [
  ['scam', 'Scam or fraud'], ['spam', 'Spam'], ['sensitive_data', 'Shows sensitive personal data'],
  ['prohibited_item', 'Prohibited or dangerous item'], ['inappropriate', 'Inappropriate content'],
  ['harassment', 'Harassment'], ['other', 'Something else'],
]

export function ReportButton({ targetType, targetId }: { targetType: string; targetId: string }) {
  const { user } = useAuth()
  const [open, setOpen] = useState(false)
  const [reason, setReason] = useState('scam')
  const [details, setDetails] = useState('')
  const [state, setState] = useState<{ kind: 'success' | 'error'; text: string } | null>(null)
  const [busy, setBusy] = useState(false)
  if (!user) return null

  async function submit() {
    setBusy(true)
    try {
      setState({ kind: 'success', text: (await reports.flag(targetType, targetId, reason, details)).message })
    } catch (e) {
      setState({ kind: 'error', text: e instanceof ApiError ? e.message : 'Something went wrong.' })
    } finally {
      setBusy(false)
    }
  }

  if (!open) {
    return <button onClick={() => setOpen(true)} className="text-sm text-slate-600 underline">Report a problem</button>
  }
  return (
    <div className="mt-2 space-y-3 rounded-lg bg-slate-50 p-4 ring-1 ring-slate-200">
      {state && <Alert kind={state.kind}>{state.text}</Alert>}
      {state?.kind !== 'success' && (
        <>
          <SelectField label="What is wrong?" value={reason} onChange={(e) => setReason(e.target.value)}>
            {REASONS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </SelectField>
          <TextAreaField label="Details (optional)" value={details} maxLength={1000} onChange={(e) => setDetails(e.target.value)} />
          <div className="flex gap-2">
            <Button loading={busy} onClick={() => void submit()}>Send report</Button>
            <Button variant="secondary" onClick={() => setOpen(false)}>{t('common.cancel')}</Button>
          </div>
        </>
      )}
    </div>
  )
}
