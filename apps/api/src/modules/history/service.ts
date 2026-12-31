import { and, eq, inArray, sql, type SQL } from 'drizzle-orm'
import {
  HISTORY_CATEGORIES,
  TICKET_STATUS_LABELS,
  type HistoryCategory,
  type HistoryEntry,
  type HistoryList,
  type HistoryQuery,
  type TicketStatus,
} from '@tdm/shared'
import { db } from '../../db/client'
import { users } from '../../db/schema'
import { tzOffsetMinutes } from '../../lib/dates'
import type { TenantAuth } from '../../types/express'

/**
 * The workspace's history for admins: the audit log, every tender stage
 * move and every service ticket update, merged into one list, newest first,
 * each told as a plain sentence ("moved GEM/2026/B/1 to Won").
 */

interface Row {
  src: 'audit' | 'stage' | 'ticket'
  id: string
  created_at: Date
  actor_type: 'user' | 'platform' | 'system' | 'customer'
  actor_id: string | null
  action: string
  entity: string | null
  entity_id: string | null
  details: Record<string, unknown> | null
  tender_id: string | null
  ticket_id: string | null
  note: string | null
  ticket_status: TicketStatus | null
  category: HistoryCategory
  actor_name: string | null
  tender_ref: string | null
  ticket_number: number | null
  from_label: string | null
  to_label: string | null
  target_name: string | null
  stage_label: string | null
}

/** Internal entries a client does not need to see. */
const HIDDEN_ACTIONS = ['organization.migrated']

/** Which list filter an audit action belongs to (by its prefix). */
const CATEGORY_SQL = sql`CASE
  WHEN a.action LIKE 'tender.%' OR a.action LIKE 'tenders.%' OR a.action LIKE 'import\\_profile.%' THEN 'tenders'
  WHEN a.action LIKE 'installation.%' THEN 'installation'
  WHEN a.action LIKE 'auth.%' OR a.action LIKE 'user.%' THEN 'users'
  WHEN a.action LIKE 'billing.%' THEN 'billing'
  WHEN a.action LIKE 'file.%' THEN 'files'
  ELSE 'settings' END`

/** The tender an audit entry is about, if any (for the link and for searching). */
const AUDIT_TENDER_SQL = sql`CASE
  WHEN a.entity = 'tender' THEN a.entity_id
  WHEN a.entity = 'installation_report' THEN
    (SELECT r.tender_id FROM installation_reports r WHERE r.id = a.entity_id)
  WHEN a.entity = 'installation_consignee' THEN
    (SELECT r.tender_id FROM installation_consignees c
       JOIN installation_reports r ON r.id = c.report_id WHERE c.id = a.entity_id)
  END`

/** Midnight at the start of a calendar day in the workspace's time zone, as a UTC moment. */
function startOfDay(day: string, timeZone: string): Date {
  const midnightUtc = new Date(`${day}T00:00:00Z`)
  return new Date(midnightUtc.getTime() - tzOffsetMinutes(timeZone, midnightUtc) * 60_000)
}

function unionSql(orgId: string, q: HistoryQuery, timeZone: string): SQL {
  const from = q.from ? startOfDay(q.from, timeZone) : null
  const to = q.to ? new Date(startOfDay(q.to, timeZone).getTime() + 86_400_000) : null
  const range = (col: SQL) =>
    sql.join(
      [from ? sql` AND ${col} >= ${from}` : sql``, to ? sql` AND ${col} < ${to}` : sql``],
      sql``,
    )
  const by = (col: SQL) => (q.userId ? sql` AND ${col} = ${q.userId}` : sql``)
  const only = (cat: HistoryCategory) => !q.category || q.category === cat

  const parts: SQL[] = [
    sql`SELECT 'audit' AS src, a.id, a.created_at, a.actor_type, a.actor_id, a.action,
        a.entity, a.entity_id, a.details, ${AUDIT_TENDER_SQL} AS tender_id, NULL AS ticket_id,
        NULL AS note, NULL AS ticket_status, NULL AS from_stage_id, NULL AS to_stage_id,
        ${CATEGORY_SQL} AS category
      FROM audit_log a
      WHERE a.organization_id = ${orgId}
        AND a.action NOT IN (${sql.join(
          HIDDEN_ACTIONS.map((x) => sql`${x}`),
          sql`, `,
        )})${range(sql`a.created_at`)}${by(sql`a.actor_id`)}`,
  ]
  if (only('tenders')) {
    parts.push(sql`SELECT 'stage', h.id, h.created_at,
        CASE WHEN h.changed_by IS NULL THEN 'system' ELSE 'user' END, h.changed_by, 'tender.moved',
        'tender', h.tender_id, NULL, h.tender_id, NULL, h.comment, NULL,
        h.from_stage_id, h.to_stage_id, 'tenders'
      FROM tender_stage_history h
      WHERE h.organization_id = ${orgId}${range(sql`h.created_at`)}${by(sql`h.changed_by`)}`)
  }
  if (only('tickets')) {
    parts.push(sql`SELECT 'ticket', u.id, u.created_at,
        CASE WHEN u.user_id IS NULL THEN 'customer' ELSE 'user' END, u.user_id, 'ticket.updated',
        'ticket', u.ticket_id, NULL, NULL, u.ticket_id, u.note, u.status, NULL, NULL, 'tickets'
      FROM ticket_updates u
      WHERE u.organization_id = ${orgId}${range(sql`u.created_at`)}${by(sql`u.user_id`)}`)
  }
  return sql.join(parts, sql` UNION ALL `)
}

/** The merged list with names joined in, filtered by category and search words. */
function feedSql(orgId: string, q: HistoryQuery, timeZone: string, select: SQL): SQL {
  const words = q.q ? `%${q.q.replace(/[\\%_]/g, (c) => `\\${c}`)}%` : null
  const ticketNo = q.q?.match(/^(?:tkt-?)?0*(\d+)$/i)?.[1]
  return sql`SELECT ${select}
    FROM (${unionSql(orgId, q, timeZone)}) h
    LEFT JOIN users u ON u.id = h.actor_id AND h.actor_type IN ('user', 'customer')
    LEFT JOIN platform_users pu ON pu.id = h.actor_id AND h.actor_type = 'platform'
    LEFT JOIN tenders t ON t.id = h.tender_id AND t.organization_id = ${orgId}
    LEFT JOIN service_tickets k ON k.id = h.ticket_id AND k.organization_id = ${orgId}
    LEFT JOIN workflow_stages fs ON fs.id = h.from_stage_id
    LEFT JOIN workflow_stages ts ON ts.id = h.to_stage_id
    LEFT JOIN users eu ON h.entity = 'user' AND eu.id = h.entity_id AND eu.organization_id = ${orgId}
    LEFT JOIN workflow_stages es ON h.entity = 'workflow_stage' AND es.id = h.entity_id
      AND es.organization_id = ${orgId}
    WHERE 1 = 1
      ${q.category ? sql`AND h.category = ${q.category}` : sql``}
      ${
        words
          ? sql`AND (t.reference_no LIKE ${words} OR t.title LIKE ${words} OR h.note LIKE ${words}
              OR CAST(h.details AS CHAR) LIKE ${words} OR eu.name LIKE ${words}
              ${ticketNo ? sql`OR k.number = ${Number(ticketNo)}` : sql``})`
          : sql``
      }`
}

const COLUMNS = sql`h.src, h.id, h.created_at, h.actor_type, h.actor_id, h.action, h.entity,
  h.entity_id, h.details, h.tender_id, h.ticket_id, h.note, h.ticket_status, h.category,
  COALESCE(u.name, pu.name) AS actor_name, t.reference_no AS tender_ref, k.number AS ticket_number,
  fs.label AS from_label, ts.label AS to_label, eu.name AS target_name, es.label AS stage_label`

export async function listHistory(auth: TenantAuth, q: HistoryQuery): Promise<HistoryList> {
  const orgId = auth.org.id
  const tz = auth.org.timezone
  const [rowsResult, countResult] = await Promise.all([
    db.execute(
      sql`${feedSql(orgId, q, tz, COLUMNS)} ORDER BY h.created_at DESC, h.id DESC
        LIMIT ${q.pageSize} OFFSET ${(q.page - 1) * q.pageSize}`,
    ),
    db.execute(feedSql(orgId, q, tz, sql`COUNT(*) AS n`)),
  ])
  const rows = rowsResult[0] as unknown as Row[]
  const total = Number((countResult[0] as unknown as { n: number }[])[0]?.n ?? 0)

  // Names of people mentioned in the details (the agent a tender went to, and so on).
  const mentioned = new Set<string>()
  for (const r of rows) {
    for (const key of ['agentId', 'previousAgentId']) {
      const v = r.details?.[key]
      if (typeof v === 'string') mentioned.add(v)
    }
  }
  const names = new Map<string, string>()
  if (mentioned.size) {
    const found = await db
      .select({ id: users.id, name: users.name })
      .from(users)
      .where(and(eq(users.organizationId, orgId), inArray(users.id, [...mentioned])))
    for (const u of found) names.set(u.id, u.name)
  }

  return { items: rows.map((r) => toEntry(r, names)), total, page: q.page, pageSize: q.pageSize }
}

const plural = (n: number, one: string, many = `${one}s`) =>
  `${n.toLocaleString('en-IN')} ${n === 1 ? one : many}`
const quoted = (v: unknown) => (typeof v === 'string' && v ? `“${v}”` : '')
const titleCase = (s: string) => s.charAt(0).toUpperCase() + s.slice(1).replace(/_/g, ' ')
const num = (v: unknown) => (typeof v === 'number' ? v : Number(v) || 0)

function actorOf(r: Row): HistoryEntry['actor'] {
  if (r.actor_type === 'system') return { kind: 'system', id: null, name: 'System' }
  if (r.actor_type === 'customer') return { kind: 'customer', id: null, name: 'A customer' }
  if (r.actor_type === 'platform') return { kind: 'support', id: null, name: 'Support team' }
  return { kind: 'user', id: r.actor_id, name: r.actor_name ?? 'A removed user' }
}

/** The sentence, without the person at the start. */
function sentence(r: Row, names: Map<string, string>): { text: string; note: string | null } {
  const d = r.details ?? {}
  const tender = r.tender_ref ?? 'a tender'
  const person = r.target_name ?? (typeof d.email === 'string' ? d.email : 'a user')
  const ticket = r.ticket_number ? `TKT-${String(r.ticket_number).padStart(4, '0')}` : 'a ticket'
  const plain = (text: string) => ({ text, note: null })

  switch (r.action) {
    case 'tender.moved':
      return {
        text:
          r.from_label && r.from_label !== r.to_label
            ? `moved ${tender} from ${r.from_label} to ${r.to_label}`
            : `moved ${tender} to ${r.to_label ?? 'another stage'}`,
        note: r.note,
      }
    case 'tender.assigned': {
      const agent = names.get(String(d.agentId)) ?? 'an agent'
      return { text: `assigned ${tender} to ${agent}`, note: (d.note as string) || null }
    }
    case 'tender.unassigned':
      return { text: `removed the agent from ${tender}`, note: (d.note as string) || null }
    case 'tender.note_added':
      return { text: `added a note on ${tender}`, note: (d.note as string) || null }
    case 'tender.note_edited':
      return { text: `changed a note on ${tender}`, note: (d.note as string) || null }
    case 'tender.note_deleted':
      return { text: `deleted a note on ${tender}`, note: (d.note as string) || null }
    case 'tender.loss_updated': {
      const winner = typeof d.winnerName === 'string' && d.winnerName ? d.winnerName : null
      const price =
        d.winningAmount == null ? '' : ` at ₹${num(d.winningAmount).toLocaleString('en-IN')}`
      return {
        text: `updated why ${tender} was lost`,
        note:
          [d.reasonLabel as string | undefined, winner && `Won by ${winner}${price}`]
            .filter(Boolean)
            .join(' · ') || null,
      }
    }
    case 'tenders.imported': {
      const bits = [
        num(d.created) && `${plural(num(d.created), 'new tender')}`,
        num(d.updated) && `${num(d.updated).toLocaleString('en-IN')} updated`,
        num(d.restored) && `${num(d.restored).toLocaleString('en-IN')} restored`,
        num(d.skipped) && `${num(d.skipped).toLocaleString('en-IN')} skipped`,
      ].filter(Boolean)
      return plain(
        `imported ${quoted(d.fileName) || 'an Excel file'}${bits.length ? `: ${bits.join(', ')}` : ''}`,
      )
    }
    case 'tenders.deadline_sweep': {
      const bits = [
        num(d.missedDeadline) &&
          `moved ${plural(num(d.missedDeadline), 'tender')} past the deadline to Missed deadline`,
        num(d.deleted) && `removed ${plural(num(d.deleted), 'old tender')}`,
      ].filter(Boolean)
      return plain(bits.length ? bits.join(', ') : 'checked the tender deadlines')
    }
    case 'import_profile.created':
      return plain(`added the Excel layout ${quoted(d.name)}`)
    case 'import_profile.updated':
      return plain(`changed the Excel layout ${quoted(d.name)}`)
    case 'import_profile.deleted':
      return plain(`deleted the Excel layout ${quoted(d.name)}`)

    case 'installation.saved':
      return plain(
        `saved the installation report of ${tender} (${plural(num(d.consignees), 'consignee')}, ${plural(num(d.units), 'unit')})`,
      )
    case 'installation.consignee_updated':
      return plain(`updated the consignee ${quoted(d.consignee)} on ${tender}`)

    case 'ticket.updated':
      if (r.ticket_status === 'new') {
        return {
          text:
            r.actor_type === 'customer'
              ? `raised ${ticket} on the support page`
              : `created ${ticket}`,
          note: null,
        }
      }
      if (r.ticket_status) {
        return {
          text: `set ${ticket} to ${TICKET_STATUS_LABELS[r.ticket_status]}`,
          note: r.note,
        }
      }
      if (r.note === 'Reassigned') return plain(`reassigned ${ticket}`)
      return { text: `added a note to ${ticket}`, note: r.note }

    case 'auth.login':
      return plain(d.twoFactor ? 'signed in with two-step login' : 'signed in')
    case 'auth.password_reset':
      return plain('reset their password')
    case 'auth.refresh_reuse_detected':
      return plain('was signed out everywhere: an old sign-in was used again')
    case 'auth.two_factor_enabled':
      return plain('turned on two-step login')
    case 'auth.two_factor_disabled':
      return plain('turned off two-step login')
    case 'auth.two_factor_codes_renewed':
      return plain('made new backup codes for two-step login')
    case 'user.invited':
      return plain(`invited ${person}`)
    case 'user.invite_resent':
      return plain(`sent a new invitation to ${person}`)
    case 'user.invite_accepted':
      return plain('accepted the invitation and joined')
    case 'user.two_factor_reset':
      return plain(`reset two-step login for ${person}`)
    case 'user.updated': {
      const bits: string[] = []
      if (d.toEmail) bits.push(`email to ${String(d.toEmail)}`)
      if (d.toRole) bits.push(`role to ${titleCase(String(d.toRole))}`)
      if (d.toStatus)
        bits.push(d.toStatus === 'disabled' ? 'turned off their access' : 'turned on their access')
      const who = r.target_name ?? (typeof d.name === 'string' ? d.name : 'a user')
      return plain(
        bits.length ? `changed ${who}: ${bits.join(', ')}` : `changed the details of ${who}`,
      )
    }

    case 'company.created':
      return plain(`added the bidding company ${quoted(d.name)}`)
    case 'company.updated':
      return plain(`changed the bidding company ${quoted(d.name)}`)
    case 'company.logo_changed':
      return plain('changed a bidding company’s logo')
    case 'company.signature_changed':
      return plain('changed a bidding company’s signature')
    case 'letter.created':
      return plain(`added the letter template ${quoted(d.title)}`)
    case 'letter.updated':
      return plain(`changed the letter template ${quoted(d.title)}`)
    case 'letter.deleted':
      return plain(`deleted the letter template ${quoted(d.title)}`)
    case 'workflow.stage_created':
      return plain(`added the stage ${quoted(d.label)}`)
    case 'workflow.stage_updated':
      return plain(`changed the stage ${quoted(r.stage_label ?? d.label ?? d.key)}`)
    case 'workflow.stage_deleted':
      return plain(`deleted the stage ${quoted(d.label)}`)
    case 'workflow.stages_reordered':
      return plain('changed the order of the stages')
    case 'workflow.reset':
      return plain('reset stages to the standard settings')
    case 'workspace.settings_updated':
      return plain('changed the workspace settings')
    case 'settings.mail_updated':
      return plain(
        d.ownMailbox
          ? `set emails to go from the company's own mailbox${d.fromEmail ? ` (${String(d.fromEmail)})` : ''}`
          : `set emails to go through the shared sender${d.replyTo ? `, with replies to ${String(d.replyTo)}` : ''}`,
      )
    case 'organization.created':
      return plain('set up this workspace')
    case 'organization.updated':
      return plain('changed the workspace details')
    case 'organization.suspended':
      return plain('paused this workspace')
    case 'organization.reactivated':
      return plain('turned this workspace back on')

    case 'billing.details_updated':
      return plain('changed the billing details')
    case 'billing.paid':
      return plain(
        `recorded a payment of ₹${num(d.total).toLocaleString('en-IN')}${d.plan ? ` for the ${String(d.plan)} plan` : ''}`,
      )
    case 'billing.suspended':
      return plain('paused the workspace because the plan ended without payment')

    case 'file.deleted':
      return plain(`deleted the file ${quoted(d.title) || ''}`.trim())
  }
  return plain(r.action.replace(/[._]/g, ' '))
}

function linkOf(r: Row): string | null {
  if (r.tender_id && r.tender_ref) {
    return r.action.startsWith('tender.note_') && r.action !== 'tender.note_deleted'
      ? `/tenders/${r.tender_id}#notes`
      : `/tenders/${r.tender_id}`
  }
  if (r.ticket_id && r.ticket_number) return `/tickets/${r.ticket_id}`
  if (r.entity === 'user' && r.target_name && !r.action.startsWith('auth.')) return '/users'
  if (r.entity === 'bidding_company') return '/settings/companies'
  if (r.entity === 'letter_template' && r.action !== 'letter.deleted') return '/settings/letters'
  if (r.entity === 'workflow_stage') return '/settings/stages'
  if (r.action === 'settings.mail_updated') return '/settings/general#email'
  if (r.action.startsWith('billing.')) return '/billing'
  return null
}

function toEntry(r: Row, names: Map<string, string>): HistoryEntry {
  const { text, note } = sentence(r, names)
  return {
    id: `${r.src}:${r.id}`,
    at: new Date(r.created_at).toISOString(),
    category: HISTORY_CATEGORIES.includes(r.category) ? r.category : 'settings',
    action: r.action,
    actor: actorOf(r),
    text,
    note,
    link: linkOf(r),
  }
}
