import { z } from 'zod'

/**
 * Server errors seen on the live system, for our own team (owner panel).
 * The same error happening again bumps the count of one row instead of
 * adding a new one.
 */
export const ERROR_SOURCES = ['request', 'job', 'scheduler', 'process'] as const
export type ErrorSource = (typeof ERROR_SOURCES)[number]

export interface ErrorReportItem {
  id: string
  source: ErrorSource
  /** Plain description of where it happened, e.g. "GET /api/tenders/:id". */
  where: string
  name: string
  message: string
  count: number
  version: string
  firstSeenAt: string
  lastSeenAt: string
  resolvedAt: string | null
  organization: { id: string; name: string; slug: string } | null
}

export interface ErrorReportDetail extends ErrorReportItem {
  stack: string | null
  context: Record<string, unknown>
}

export interface ErrorReportList {
  items: ErrorReportItem[]
  total: number
  page: number
  pageSize: number
  /** Not yet marked as fixed, whatever the filter. */
  openCount: number
}

export const errorReportQuerySchema = z.object({
  status: z.enum(['open', 'resolved']).default('open'),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
})
export type ErrorReportQuery = z.infer<typeof errorReportQuerySchema>
