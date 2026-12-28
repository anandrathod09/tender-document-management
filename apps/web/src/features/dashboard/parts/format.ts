import { formatINRShort } from '@/utils/tenders'

/** ₹0 instead of a dash: on the dashboards zero is an answer. */
export const money = (n: number) => (n > 0 ? formatINRShort(n) : '₹0')

export const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`

/** Average days, or "less than a day" below 1. */
export const daysText = (d: number) => (d < 1 ? 'less than a day' : plural(d, 'day'))

export const percent = (n: number | null) => (n === null ? '—' : `${Math.round(n * 100)}%`)

const dayFmt = new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', timeZone: 'UTC' })
const longFmt = new Intl.DateTimeFormat('en-IN', {
  day: 'numeric',
  month: 'long',
  year: 'numeric',
  timeZone: 'UTC',
})
const monthFmt = new Intl.DateTimeFormat('en-IN', { month: 'long', timeZone: 'UTC' })

/** "1 April 2026" */
export const longDate = (iso: string) => longFmt.format(new Date(`${iso.slice(0, 10)}T00:00:00Z`))
/** "April" from YYYY-MM */
export const monthName = (m: string) => monthFmt.format(new Date(`${m}-01T00:00:00Z`))

/** Deadline pill: Today / Tomorrow / 28 Dec, red within a day, amber within 3. */
export function dueLabel(deadline: string, today: string) {
  const days = Math.round(
    (Date.parse(`${deadline}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86_400_000,
  )
  if (days <= 0) return { text: 'Today', tone: 'red' as const }
  if (days === 1) return { text: 'Tomorrow', tone: 'red' as const }
  return {
    text: dayFmt.format(new Date(`${deadline}T00:00:00Z`)),
    tone: days <= 3 ? ('amber' as const) : ('blue' as const),
  }
}

export const PILL = {
  red: 'bg-red-50 text-red-700 dark:bg-red-500/15 dark:text-red-400',
  amber: 'bg-amber-50 text-amber-700 dark:bg-amber-500/15 dark:text-amber-400',
  blue: 'bg-blue-50 text-blue-700 dark:bg-blue-500/15 dark:text-blue-400',
  green: 'bg-green-50 text-green-700 dark:bg-green-500/15 dark:text-green-400',
  gray: 'bg-gray-100 text-gray-700 dark:bg-white/5 dark:text-gray-300',
} as const

/** Today in the browser's time zone, YYYY-MM-DD. */
export const localToday = () => new Date().toLocaleDateString('en-CA')

export function greeting(now = new Date()) {
  const h = now.getHours()
  return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening'
}
export const firstName = (name: string | undefined) => name?.trim().split(/\s+/)[0] || 'there'
