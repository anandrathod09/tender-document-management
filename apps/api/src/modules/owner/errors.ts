import { count, desc, eq, isNotNull, isNull } from 'drizzle-orm'
import type {
  ErrorReportDetail,
  ErrorReportItem,
  ErrorReportList,
  ErrorReportQuery,
} from '@tdm/shared'
import { db } from '../../db/client'
import { errorReports, organizations } from '../../db/schema'
import { notFound } from '../../lib/errors'

/** Server errors for the owner panel's Errors page. */

const columns = {
  id: errorReports.id,
  source: errorReports.source,
  where: errorReports.whereLabel,
  name: errorReports.name,
  message: errorReports.message,
  count: errorReports.count,
  version: errorReports.version,
  firstSeenAt: errorReports.firstSeenAt,
  lastSeenAt: errorReports.lastSeenAt,
  resolvedAt: errorReports.resolvedAt,
  orgId: organizations.id,
  orgName: organizations.name,
  orgSlug: organizations.slug,
}

interface Row {
  id: string
  source: ErrorReportItem['source']
  where: string
  name: string
  message: string
  count: number
  version: string
  firstSeenAt: Date
  lastSeenAt: Date
  resolvedAt: Date | null
  orgId: string | null
  orgName: string | null
  orgSlug: string | null
}

const toItem = (r: Row): ErrorReportItem => ({
  id: r.id,
  source: r.source,
  where: r.where,
  name: r.name,
  message: r.message,
  count: r.count,
  version: r.version,
  firstSeenAt: r.firstSeenAt.toISOString(),
  lastSeenAt: r.lastSeenAt.toISOString(),
  resolvedAt: r.resolvedAt?.toISOString() ?? null,
  organization: r.orgId ? { id: r.orgId, name: r.orgName!, slug: r.orgSlug! } : null,
})

export async function listErrorReports(query: ErrorReportQuery): Promise<ErrorReportList> {
  const where =
    query.status === 'open' ? isNull(errorReports.resolvedAt) : isNotNull(errorReports.resolvedAt)
  const [rows, totals, opens] = await Promise.all([
    db
      .select(columns)
      .from(errorReports)
      .leftJoin(organizations, eq(organizations.id, errorReports.organizationId))
      .where(where)
      .orderBy(desc(errorReports.lastSeenAt))
      .limit(query.pageSize)
      .offset((query.page - 1) * query.pageSize),
    db.select({ total: count() }).from(errorReports).where(where),
    db.select({ open: count() }).from(errorReports).where(isNull(errorReports.resolvedAt)),
  ])
  return {
    items: (rows as Row[]).map(toItem),
    total: Number(totals[0]?.total ?? 0),
    page: query.page,
    pageSize: query.pageSize,
    openCount: Number(opens[0]?.open ?? 0),
  }
}

export async function getErrorReport(id: string): Promise<ErrorReportDetail> {
  const [row] = await db
    .select({ ...columns, stack: errorReports.stack, context: errorReports.context })
    .from(errorReports)
    .leftJoin(organizations, eq(organizations.id, errorReports.organizationId))
    .where(eq(errorReports.id, id))
  if (!row) throw notFound('NOT_FOUND', 'Error not found')
  return { ...toItem(row as Row), stack: row.stack, context: row.context ?? {} }
}

/**
 * Marks an error fixed (it leaves the open list), or opens it again. A
 * fixed error that happens again opens itself and sends a fresh email.
 */
export async function setErrorResolved(id: string, resolved: boolean): Promise<ErrorReportDetail> {
  const [result] = await db
    .update(errorReports)
    .set(resolved ? { resolvedAt: new Date(), alertedAt: null } : { resolvedAt: null })
    .where(eq(errorReports.id, id))
  if (result.affectedRows !== 1) throw notFound('NOT_FOUND', 'Error not found')
  return getErrorReport(id)
}
