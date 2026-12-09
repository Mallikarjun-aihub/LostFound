import { ar } from './ar'
import { en, type MessageKey } from './en'
import { es } from './es'
import { fr } from './fr'

const dictionaries: Record<string, Record<MessageKey, string>> = { en, es, fr, ar }

export const LANGUAGES = [
  { code: 'en', label: 'English' },
  { code: 'es', label: 'Español' },
  { code: 'fr', label: 'Français' },
  { code: 'ar', label: 'العربية (RTL)' },
] as const

export function isRtl(lang: string): boolean {
  return lang === 'ar' || lang.startsWith('ar-') || lang === 'he'
}

export function t(key: MessageKey, lang = 'en'): string {
  const base = lang.split('-')[0]
  return (dictionaries[lang] ?? dictionaries[base] ?? en)[key] ?? en[key]
}

export type { MessageKey }
