import { z } from 'zod'

/**
 * The workspace's history for admins: who did what and when. Built from
 * the audit log, tender stage moves and service ticket updates.
 */
export const HISTORY_CATEGORIES = [
  'tenders',
  'installation',
  'tickets',
  'users',
  'settings',
  'billing',
  'files',
] as const
export type HistoryCategory = (typeof HISTORY_CATEGORIES)[number]

export const HISTORY_CATEGORY_LABELS: Record<HistoryCategory, string> = {
  tenders: 'Tenders',
  installation: 'Installation',
  tickets: 'Service tickets',
  users: 'Users and sign-ins',
  settings: 'Settings',
  billing: 'Billing',
  files: 'Files',
}

export interface HistoryEntry {
  id: string
  at: string
  category: HistoryCategory
  /** e.g. "tender.moved", "user.invited". */
  action: string
  /** Who did it: a user, our support team, the system, or a customer (support page). */
  actor: { kind: 'user' | 'support' | 'system' | 'customer'; id: string | null; name: string }
  /** What happened, in a plain sentence without the actor, e.g. "moved GEM/2026/B/1 to Won". */
  text: string
  /** A comment or note given with it. */
  note: string | null
  /** Where to see the thing it was about, e.g. /tenders/<id>. */
  link: string | null
}

export interface HistoryList {
  items: HistoryEntry[]
  total: number
  page: number
  pageSize: number
}

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD')

export const historyQuerySchema = z.object({
  category: z.enum(HISTORY_CATEGORIES).optional(),
  userId: z.string().max(36).optional(),
  /** Calendar days in the workspace's time zone, both included. */
  from: day.optional(),
  to: day.optional(),
  /** Tender reference or title, ticket number, or any word in the details. */
  q: z.string().trim().max(100).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
})
export type HistoryQuery = z.infer<typeof historyQuerySchema>
