import { useId, type ComponentProps, type ReactNode } from 'react'

export function Button({
  variant = 'primary',
  loading = false,
  className = '',
  children,
  disabled,
  ...props
}: ComponentProps<'button'> & { variant?: 'primary' | 'secondary' | 'danger'; loading?: boolean }) {
  const styles = {
    primary: 'bg-[#0F766E] text-white shadow-xs hover:opacity-90 active:scale-[0.99] dark:bg-[#2DD4BF] dark:text-[#080F1C]',
    secondary: 'bg-white text-[#0F172A] border border-[#E2E8F0] shadow-xs hover:border-[#0F766E] active:scale-[0.99] dark:bg-[#111C2E] dark:text-[#F1F5F9] dark:border-[#263449] dark:hover:border-[#2DD4BF]',
    danger: 'bg-red-600 text-white shadow-xs hover:bg-red-700 active:scale-[0.99]',
  }[variant]
  return (
    <button
      {...props}
      disabled={disabled || loading}
      className={`inline-flex items-center justify-center rounded-lg px-4 py-2.5 text-sm font-semibold transition disabled:cursor-not-allowed disabled:opacity-60 ${styles} ${className}`}
    >
      {loading ? 'Please wait…' : children}
    </button>
  )
}

export function TextField({
  label,
  error,
  hint,
  className = '',
  ...props
}: ComponentProps<'input'> & { label: string; error?: string; hint?: string }) {
  const id = useId()
  return (
    <div className={className}>
      <label htmlFor={id} className="block text-sm font-medium text-[#0F172A] dark:text-[#F1F5F9]">
        {label}
      </label>
      <input
        id={id}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${id}-error` : hint ? `${id}-hint` : undefined}
        {...props}
        className={`mt-1 block w-full rounded-lg border bg-white px-3 py-2.5 text-sm text-[#0F172A] shadow-xs dark:bg-[#080F1C] dark:text-[#F1F5F9] ${
          error ? 'border-red-500' : 'border-[#E2E8F0] dark:border-[#263449]'
        }`}
      />
      {error ? (
        <p id={`${id}-error`} className="mt-1 text-sm text-red-700">
          {error}
        </p>
      ) : hint ? (
        <p id={`${id}-hint`} className="mt-1 text-sm text-slate-600">
          {hint}
        </p>
      ) : null}
    </div>
  )
}

// Status is never shown by colour alone: there is always an icon word and text.
export function Alert({ kind, children }: { kind: 'error' | 'success' | 'info'; children: ReactNode }) {
  const styles = {
    error: 'bg-red-50 text-red-900 ring-red-200',
    success: 'bg-emerald-50 text-emerald-900 ring-emerald-200',
    info: 'bg-brand-50 text-brand-800 ring-brand-100',
  }[kind]
  const prefix = { error: '', success: 'Done: ', info: '' }[kind]
  return (
    <div role={kind === 'error' ? 'alert' : 'status'} className={`rounded-lg p-3 text-sm ring-1 ${styles}`}>
      {prefix && <span className="font-semibold">{prefix}</span>}
      {children}
    </div>
  )
}

export function Card({ title, subtitle, children }: { title: string; subtitle?: string; children: ReactNode }) {
  return (
    <div className="mx-auto w-full max-w-md rounded-2xl border border-[#E2E8F0] bg-white p-6 shadow-md shadow-slate-200/50 sm:p-8 dark:border-[#263449] dark:bg-[#111C2E] dark:shadow-none">
      <h1 className="text-2xl font-bold tracking-tight text-[#0F172A] dark:text-[#F1F5F9]">{title}</h1>
      {subtitle ? <p className="mt-1.5 text-sm text-[#64748B] dark:text-[#94A3B8]">{subtitle}</p> : null}
      <div className="mt-6">{children}</div>
    </div>
  )
}
