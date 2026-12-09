// Dates are stored in UTC by the backend; we show them in the user's chosen time zone (PRD 7.8).
export function formatDateTime(iso: string, timeZone = 'UTC'): string {
  try {
    return new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short', timeZone }).format(new Date(iso))
  } catch {
    return new Date(iso).toLocaleString()
  }
}
export function formatDate(iso: string, timeZone = 'UTC'): string {
  try {
    return new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeZone }).format(new Date(iso))
  } catch {
    return new Date(iso).toLocaleDateString()
  }
}
// <input type="datetime-local"> works in the browser's own time zone.
export function toLocalInput(iso: string): string {
  const d = new Date(iso)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
}
export function nowLocalInput(): string {
  return toLocalInput(new Date().toISOString())
}
