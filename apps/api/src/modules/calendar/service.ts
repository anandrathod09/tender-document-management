import { and, asc, count, eq, gte, inArray, isNotNull, isNull, lte, or, sql } from 'drizzle-orm'
import { alias } from 'drizzle-orm/mysql-core'
import {
  CALENDAR_MAX_DAYS,
  CALENDAR_MAX_EVENTS,
  canSeeInstallation,
  PERMISSIONS,
  type CalendarEvent,
  type CalendarKind,
  type CalendarQuery,
  type CalendarResult,
} from '@tdm/shared'
import { db } from '../../db/client'
import { orgWhere } from '../../db/scope'
import {
  installationConsignees,
  installationReports,
  installedAssets,
  tenders,
  users,
  workflowStages,
} from '../../db/schema'
import { badRequest } from '../../lib/errors'
import type { TenantAuth } from '../../types/express'
import { warrantyEnd } from '../installation/assets'
import { ownConsigneesOnly } from '../installation/service'
import { visibilityScope } from '../tenders/service'

/** The kinds of entries this person may see. */
export function calendarKinds(auth: TenantAuth): CalendarKind[] {
  const p = auth.permissions
  const seesTenders = p.has(PERMISSIONS.TENDER_VIEW_ALL) || p.has(PERMISSIONS.TENDER_VIEW_ASSIGNED)
  if (!seesTenders) return []
  const kinds: CalendarKind[] = ['deadline']
  // New tenders have nobody assigned, so only people who see every tender see them.
  if (p.has(PERMISSIONS.TENDER_VIEW_ALL)) kinds.push('new_deadline')
  if (canSeeInstallation(p)) kinds.push('visit')
  if (p.has(PERMISSIONS.ASSET_VIEW)) kinds.push('warranty')
  return kinds
}

const asDay = (v: unknown) => String(v).slice(0, 10)

/**
 * Dated work in a period, for the calendar: bid deadlines, engineer visits and
 * warranty ends, each limited to what the person may see elsewhere.
 */
export async function getCalendar(auth: TenantAuth, q: CalendarQuery): Promise<CalendarResult> {
  if (q.from > q.to) throw badRequest('VALIDATION_ERROR', 'The start date is after the end date')
  const days = (Date.parse(q.to) - Date.parse(q.from)) / 86_400_000
  if (days > CALENDAR_MAX_DAYS)
    throw badRequest('VALIDATION_ERROR', `Choose a period of at most ${CALENDAR_MAX_DAYS} days`)

  const allowed = calendarKinds(auth)
  // New tenders can be hundreds a day, so they are shown only when asked for.
  const wanted = new Set(
    (q.kinds ?? allowed.filter((k) => k !== 'new_deadline')).filter((k) => allowed.includes(k)),
  )
  const orgId = auth.org.id
  const limit = CALENDAR_MAX_EVENTS + 1
  const events: CalendarEvent[] = []

  if (wanted.has('deadline') || wanted.has('new_deadline')) {
    const agent = alias(users, 'agent')
    // Bids being worked on, and tenders someone picked up (a watchlist); new ones only if asked.
    const working = and(
      or(
        inArray(workflowStages.type, ['preparing', 'review']),
        and(eq(workflowStages.type, 'open'), isNotNull(tenders.assignedAgentId)),
      ),
    )
    const fresh = and(eq(workflowStages.type, 'open'), isNull(tenders.assignedAgentId))
    const rows = await db
      .select({
        id: tenders.id,
        referenceNo: tenders.referenceNo,
        buyer: tenders.buyerOrganization,
        deadline: tenders.deadline,
        agentId: tenders.assignedAgentId,
        agentName: agent.name,
        stageType: workflowStages.type,
        stageLabel: workflowStages.label,
        stageColor: workflowStages.color,
      })
      .from(tenders)
      .innerJoin(workflowStages, eq(workflowStages.id, tenders.stageId))
      .leftJoin(agent, eq(agent.id, tenders.assignedAgentId))
      .where(
        orgWhere(
          tenders,
          orgId,
          visibilityScope(auth),
          gte(tenders.deadline, q.from),
          lte(tenders.deadline, q.to),
          wanted.has('deadline') && wanted.has('new_deadline')
            ? or(working, fresh)
            : wanted.has('deadline')
              ? working
              : fresh,
        ),
      )
      .orderBy(asc(tenders.deadline), asc(tenders.referenceNo))
      .limit(limit)
    for (const r of rows) {
      const isNew = r.stageType === 'open' && !r.agentId
      events.push({
        id: `t:${r.id}`,
        kind: isNew ? 'new_deadline' : 'deadline',
        date: asDay(r.deadline),
        title: r.referenceNo,
        subtitle: r.buyer,
        link: `/tenders/${r.id}`,
        stage: { label: r.stageLabel, color: r.stageColor },
        person: r.agentName ?? null,
        count: null,
      })
    }
  }

  if (wanted.has('visit')) {
    const engineer = alias(users, 'engineer')
    const rows = await db
      .select({
        id: installationConsignees.id,
        date: installationConsignees.callAlignedDate,
        consignee: installationConsignees.name,
        tenderId: tenders.id,
        referenceNo: tenders.referenceNo,
        engineerName: engineer.name,
      })
      .from(installationConsignees)
      .innerJoin(installationReports, eq(installationReports.id, installationConsignees.reportId))
      .innerJoin(tenders, eq(tenders.id, installationReports.tenderId))
      .leftJoin(engineer, eq(engineer.id, installationConsignees.engineerId))
      .where(
        and(
          orgWhere(installationConsignees, orgId),
          visibilityScope(auth),
          ownConsigneesOnly(auth) ? eq(installationConsignees.engineerId, auth.user.id) : undefined,
          gte(installationConsignees.callAlignedDate, q.from),
          lte(installationConsignees.callAlignedDate, q.to),
        ),
      )
      .orderBy(asc(installationConsignees.callAlignedDate))
      .limit(limit)
    for (const r of rows) {
      events.push({
        id: `v:${r.id}`,
        kind: 'visit',
        date: asDay(r.date),
        title: r.referenceNo,
        subtitle: r.consignee,
        link: `/tenders/${r.tenderId}/installation`,
        stage: null,
        person: r.engineerName ?? null,
        count: null,
      })
    }
  }

  if (wanted.has('warranty')) {
    const end = sql<string>`(${warrantyEnd})`
    const rows = await db
      .select({
        tenderId: tenders.id,
        referenceNo: tenders.referenceNo,
        customer: installationReports.customerName,
        end,
        units: count(),
      })
      .from(installedAssets)
      .innerJoin(installationConsignees, eq(installationConsignees.id, installedAssets.consigneeId))
      .innerJoin(installationReports, eq(installationReports.id, installationConsignees.reportId))
      .innerJoin(tenders, eq(tenders.id, installedAssets.tenderId))
      .where(
        and(
          orgWhere(installedAssets, orgId),
          visibilityScope(auth),
          ownConsigneesOnly(auth) ? eq(installationConsignees.engineerId, auth.user.id) : undefined,
          sql`${end} BETWEEN ${q.from} AND ${q.to}`,
        ),
      )
      .groupBy(tenders.id, tenders.referenceNo, installationReports.customerName, end)
      .orderBy(asc(end))
      .limit(limit)
    for (const r of rows) {
      const date = asDay(r.end)
      events.push({
        id: `w:${r.tenderId}:${date}`,
        kind: 'warranty',
        date,
        title: r.referenceNo,
        subtitle: r.customer,
        link: `/assets?q=${encodeURIComponent(r.referenceNo)}`,
        stage: null,
        person: null,
        count: r.units,
      })
    }
  }

  events.sort((a, b) => a.date.localeCompare(b.date) || a.title.localeCompare(b.title))
  return {
    from: q.from,
    to: q.to,
    events: events.slice(0, CALENDAR_MAX_EVENTS),
    truncated: events.length > CALENDAR_MAX_EVENTS,
    kinds: allowed,
  }
}
