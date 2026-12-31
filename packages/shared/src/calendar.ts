import { z } from 'zod'
import type { StageColor } from './workflow'

/**
 * What the calendar shows:
 * - deadline: bid deadlines of tenders being prepared or in review
 * - new_deadline: deadlines of new tenders nobody has picked up yet (many, so off by default)
 * - visit: the date an engineer's installation visit is fixed for a consignee
 * - warranty: the day warranties of installed units end (one entry per tender and day)
 */
export const CALENDAR_KINDS = ['deadline', 'new_deadline', 'visit', 'warranty'] as const
export type CalendarKind = (typeof CALENDAR_KINDS)[number]

export const CALENDAR_KIND_LABELS: Record<CalendarKind, string> = {
  deadline: 'Bid deadlines',
  new_deadline: 'New tenders',
  visit: 'Engineer visits',
  warranty: 'Warranties ending',
}

/** The longest period one request may cover (a month view with the days around it fits). */
export const CALENDAR_MAX_DAYS = 100
/** Most entries in one answer; the rest are left out and `truncated` is set. */
export const CALENDAR_MAX_EVENTS = 2000

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use a date like 2026-12-31')

export const calendarQuerySchema = z.object({
  from: day,
  to: day,
  /** Comma-separated kinds; when left out, all the user may see except new tenders. */
  kinds: z
    .string()
    .optional()
    .transform((v) => (v ? v.split(',').filter(Boolean) : undefined))
    .pipe(z.array(z.enum(CALENDAR_KINDS)).optional()),
})
export type CalendarQuery = z.output<typeof calendarQuerySchema>

export interface CalendarEvent {
  /** Unique within one answer. */
  id: string
  kind: CalendarKind
  /** YYYY-MM-DD, in the client's time zone. */
  date: string
  /** Tender reference number. */
  title: string
  /** Buyer, consignee or item, to tell entries apart. */
  subtitle: string | null
  link: string
  stage: { label: string; color: StageColor } | null
  /** The agent (deadlines) or engineer (visits). */
  person: string | null
  /** Units whose warranty ends that day. */
  count: number | null
}

export interface CalendarResult {
  from: string
  to: string
  events: CalendarEvent[]
  truncated: boolean
  /** The kinds this user may see. */
  kinds: CalendarKind[]
}
