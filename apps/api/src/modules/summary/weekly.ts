import { and, asc, count, countDistinct, eq, gte, inArray, isNull, lt } from 'drizzle-orm'
import { alias } from 'drizzle-orm/mysql-core'
import {
  emailPreferencesFrom,
  isBidAgent,
  OPEN_TICKET_STATUSES,
  PERMISSIONS,
  type StageType,
} from '@tdm/shared'
import { db } from '../../db/client'
import { orgWhere } from '../../db/scope'
import {
  organizations,
  roles,
  serviceTickets,
  tenders,
  tenderStageHistory,
  users,
  workflowStages,
  type Organization,
} from '../../db/schema'
import { addDays, startOfDayIn, todayIn, weekdayAndHourIn } from '../../lib/dates'
import { button, COLORS, esc, fallbackLink, layout, note, p } from '../../lib/email-templates'
import { logger } from '../../lib/logger'
import { queueMail } from '../../lib/mailer'
import { enqueue, registerJob } from '../jobs/queue'
import { workspaceUrl } from '../users/invites'

/**
 * The Monday email for admins (people who see every tender): bids due this
 * week, last week's results, tenders nobody has picked up, open service
 * tickets and what each agent has in hand. Sent at 8 in the morning in the
 * client's own time zone; each person can turn it off.
 */

/** Local hour on Monday from which the summary goes out. */
export const SUMMARY_HOUR = 8
/** Most bids listed under "Due this week"; the rest are counted. */
const DUE_LIST_MAX = 15

/** Stage types of tenders still to be bid on. */
const BEFORE_BID: StageType[] = ['open', 'preparing', 'review']
/** Stage types of a bid someone is working on. */
const IN_HAND: StageType[] = ['preparing', 'review']

export interface WeeklySummary {
  /** Monday of this week (YYYY-MM-DD) in the client's time zone. */
  weekStart: string
  lastWeek: {
    newTenders: number
    submitted: number
    won: number
    lost: number
    missedDeadline: number
  }
  dueThisWeek: {
    total: number
    items: {
      id: string
      referenceNo: string
      title: string
      deadline: string
      stage: string
      agent: string | null
    }[]
  }
  /** Tenders in an open stage with nobody assigned, deadline not passed. */
  notPickedUp: number
  tickets: { open: number; olderThanWeek: number }
  agents: { name: string; inHand: number; submittedLastWeek: number }[]
}

const toStage = alias(workflowStages, 'to_stage')

export async function buildWeeklySummary(
  orgId: string,
  timezone: string,
  weekStart: string,
): Promise<WeeklySummary> {
  const from = startOfDayIn(addDays(weekStart, -7), timezone)
  const to = startOfDayIn(weekStart, timezone)
  const weekEnd = addDays(weekStart, 6)

  // Last week's moves: each tender counted once per kind of result.
  const moves = await db
    .select({
      type: toStage.type,
      systemRole: toStage.systemRole,
      agentId: tenders.assignedAgentId,
      tenderId: tenderStageHistory.tenderId,
    })
    .from(tenderStageHistory)
    .innerJoin(toStage, eq(toStage.id, tenderStageHistory.toStageId))
    .innerJoin(tenders, eq(tenders.id, tenderStageHistory.tenderId))
    .where(
      orgWhere(
        tenderStageHistory,
        orgId,
        gte(tenderStageHistory.createdAt, from),
        lt(tenderStageHistory.createdAt, to),
      ),
    )
  const distinct = (pick: (m: (typeof moves)[number]) => boolean) =>
    new Set(moves.filter(pick).map((m) => m.tenderId)).size
  const submittedBy = new Map<string, Set<string>>()
  for (const m of moves) {
    if (m.type !== 'submitted' || !m.agentId) continue
    const set = submittedBy.get(m.agentId) ?? new Set()
    set.add(m.tenderId)
    submittedBy.set(m.agentId, set)
  }

  const [newTenders] = await db
    .select({ n: count() })
    .from(tenders)
    .where(orgWhere(tenders, orgId, gte(tenders.createdAt, from), lt(tenders.createdAt, to)))

  const agent = alias(users, 'agent')
  const due = await db
    .select({
      id: tenders.id,
      referenceNo: tenders.referenceNo,
      title: tenders.title,
      deadline: tenders.deadline,
      stage: workflowStages.label,
      agent: agent.name,
    })
    .from(tenders)
    .innerJoin(workflowStages, eq(workflowStages.id, tenders.stageId))
    .leftJoin(agent, eq(agent.id, tenders.assignedAgentId))
    .where(
      orgWhere(
        tenders,
        orgId,
        inArray(workflowStages.type, BEFORE_BID),
        gte(tenders.deadline, weekStart),
        lt(tenders.deadline, addDays(weekEnd, 1)),
      ),
    )
    .orderBy(asc(tenders.deadline), asc(tenders.referenceNo))

  const [notPickedUp] = await db
    .select({ n: count() })
    .from(tenders)
    .innerJoin(workflowStages, eq(workflowStages.id, tenders.stageId))
    .where(
      orgWhere(
        tenders,
        orgId,
        eq(workflowStages.type, 'open'),
        isNull(tenders.assignedAgentId),
        gte(tenders.deadline, weekStart),
      ),
    )

  const weekAgo = new Date(to.getTime() - 7 * 86_400_000)
  const [tickets] = await db
    .select({ n: count() })
    .from(serviceTickets)
    .where(
      orgWhere(serviceTickets, orgId, inArray(serviceTickets.status, [...OPEN_TICKET_STATUSES])),
    )
  const [oldTickets] = await db
    .select({ n: count() })
    .from(serviceTickets)
    .where(
      orgWhere(
        serviceTickets,
        orgId,
        inArray(serviceTickets.status, [...OPEN_TICKET_STATUSES]),
        lt(serviceTickets.createdAt, weekAgo),
      ),
    )

  // What each agent has in hand now, next to what they sent last week.
  const inHand = await db
    .select({ agentId: tenders.assignedAgentId, n: countDistinct(tenders.id) })
    .from(tenders)
    .innerJoin(workflowStages, eq(workflowStages.id, tenders.stageId))
    .where(orgWhere(tenders, orgId, inArray(workflowStages.type, IN_HAND)))
    .groupBy(tenders.assignedAgentId)
  const inHandBy = new Map(inHand.map((r) => [r.agentId, r.n]))
  const people = await db
    .select({ id: users.id, name: users.name, permissions: roles.permissions })
    .from(users)
    .innerJoin(roles, eq(roles.id, users.roleId))
    .where(orgWhere(users, orgId, eq(users.status, 'active')))
    .orderBy(users.name)
  const agents = people
    .filter((u) => isBidAgent(u.permissions))
    .map((u) => ({
      name: u.name,
      inHand: inHandBy.get(u.id) ?? 0,
      submittedLastWeek: submittedBy.get(u.id)?.size ?? 0,
    }))
    .filter((a) => a.inHand || a.submittedLastWeek)
    .sort((a, b) => b.inHand - a.inHand || a.name.localeCompare(b.name))

  return {
    weekStart,
    lastWeek: {
      newTenders: newTenders?.n ?? 0,
      submitted: distinct((m) => m.type === 'submitted'),
      won: distinct((m) => m.type === 'won'),
      lost: distinct((m) => m.type === 'lost'),
      missedDeadline: distinct((m) => m.systemRole === 'missed_deadline'),
    },
    dueThisWeek: { total: due.length, items: due.slice(0, DUE_LIST_MAX) },
    notPickedUp: notPickedUp?.n ?? 0,
    tickets: { open: tickets?.n ?? 0, olderThanWeek: oldTickets?.n ?? 0 },
    agents,
  }
}

/** Nothing happened and nothing is coming up: no email. */
export function isEmpty(s: WeeklySummary): boolean {
  return (
    Object.values(s.lastWeek).every((n) => n === 0) &&
    s.dueThisWeek.total === 0 &&
    s.notPickedUp === 0 &&
    s.tickets.open === 0
  )
}

const day = (ymd: string, withYear = false) =>
  new Date(`${ymd}T00:00:00Z`).toLocaleDateString('en-GB', {
    weekday: withYear ? undefined : 'short',
    day: 'numeric',
    month: 'short',
    year: withYear ? 'numeric' : undefined,
    timeZone: 'UTC',
  })

const plural = (n: number, one: string, many = `${one}s`) =>
  `${n.toLocaleString('en-IN')} ${n === 1 ? one : many}`

const cell = 'padding:8px 10px;border-bottom:1px solid #eeeeee;font-size:14px;color:#333333;'
const headCell =
  'padding:8px 10px;border-bottom:2px solid #dddddd;font-size:12px;color:#666666;text-align:left;font-weight:bold;'

function table(headings: string[], rows: string[][], align: ('left' | 'right')[]): string {
  const th = headings
    .map((h, i) => `<th style="${headCell}text-align:${align[i]};">${esc(h)}</th>`)
    .join('')
  const trs = rows
    .map(
      (r) =>
        `<tr>${r.map((c, i) => `<td style="${cell}text-align:${align[i]};">${c}</td>`).join('')}</tr>`,
    )
    .join('')
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:8px 0 22px 0;background:#ffffff;border-radius:4px;border-collapse:collapse;">
  <tr>${th}</tr>${trs}
</table>`
}

const sectionTitle = (text: string) =>
  `<h3 style="margin:8px 0 6px 0;font-size:16px;color:${COLORS.blue};">${esc(text)}</h3>`

function tiles(items: [string, number, string][]): string {
  const tds = items
    .map(
      ([label, n, color]) =>
        `<td width="${Math.floor(100 / items.length)}%" style="padding:4px;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td style="background:#ffffff;border-radius:6px;border-top:3px solid ${color};padding:12px 6px;text-align:center;">
    <p style="margin:0;font-size:24px;font-weight:bold;color:#222222;">${n.toLocaleString('en-IN')}</p>
    <p style="margin:4px 0 0 0;font-size:12px;line-height:1.3;color:#666666;">${esc(label)}</p>
  </td></tr></table>
</td>`,
    )
    .join('')
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:4px 0 20px 0;"><tr>${tds}</tr></table>`
}

export function weeklySummaryEmail(
  s: WeeklySummary,
  org: Pick<Organization, 'name' | 'slug'>,
  userName: string,
): { subject: string; text: string; html: string } {
  const base = workspaceUrl(org.slug)
  const lastMonday = addDays(s.weekStart, -7)
  const lastSunday = addDays(s.weekStart, -1)
  const lastRange = `${day(lastMonday)} to ${day(lastSunday)}`
  const thisRange = `${day(s.weekStart)} to ${day(addDays(s.weekStart, 6))}`
  const lw = s.lastWeek
  const dueMore = s.dueThisWeek.total - s.dueThisWeek.items.length
  const settingsUrl = `${base}/account/notifications`

  const subject = `Weekly summary: ${plural(s.dueThisWeek.total, 'bid')} due this week, ${lw.won} won last week`

  const html = layout({
    heading: 'Weekly summary',
    subheading: `${org.name} · week of ${day(s.weekStart, true)}`,
    color: COLORS.blue,
    preheader: `${plural(s.dueThisWeek.total, 'bid')} due this week · last week ${lw.submitted} sent, ${lw.won} won, ${lw.lost} lost`,
    body: [
      `<h2 style="margin:0 0 14px 0;font-size:18px;color:${COLORS.blue};">Good morning, ${esc(userName)}</h2>`,
      p('Here is where your tenders stand this week.'),
      sectionTitle(`Last week (${lastRange})`),
      tiles([
        ['New tenders', lw.newTenders, '#6B7280'],
        ['Bids sent', lw.submitted, COLORS.blue],
        ['Won', lw.won, COLORS.green],
        ['Lost', lw.lost, COLORS.red],
        ['Missed deadline', lw.missedDeadline, COLORS.amber],
      ]),
      sectionTitle(`Due this week (${thisRange})`),
      s.dueThisWeek.total
        ? table(
            ['Deadline', 'Tender', 'Agent'],
            s.dueThisWeek.items.map((t) => [
              esc(day(t.deadline)),
              `<a href="${esc(`${base}/tenders/${t.id}`)}" style="color:${COLORS.blue};font-weight:bold;text-decoration:none;">${esc(t.referenceNo)}</a><br><span style="font-size:12px;color:#666666;">${esc(t.title.slice(0, 80))} · ${esc(t.stage)}</span>`,
              t.agent ? esc(t.agent) : '<span style="color:#DC2626;">Nobody</span>',
            ]),
            ['left', 'left', 'left'],
          ) + (dueMore > 0 ? p(`And ${dueMore} more.`) : '')
        : p('No bids are due this week.'),
      s.notPickedUp
        ? note(
            'Not picked up:',
            `${plural(s.notPickedUp, 'tender')} ${s.notPickedUp === 1 ? 'has' : 'have'} nobody assigned yet. Assign ${s.notPickedUp === 1 ? 'it' : 'them'} before the deadline passes.`,
          )
        : '',
      s.agents.length ? sectionTitle('Agents') : '',
      s.agents.length
        ? table(
            ['Agent', 'Bids in hand', 'Sent last week'],
            s.agents.map((a) => [esc(a.name), String(a.inHand), String(a.submittedLastWeek)]),
            ['left', 'right', 'right'],
          )
        : '',
      s.tickets.open
        ? p(
            `Service tickets: ${plural(s.tickets.open, 'open ticket')}${s.tickets.olderThanWeek ? `, ${s.tickets.olderThanWeek} of them open for more than a week` : ''}.`,
          )
        : '',
      button(`${base}/`, 'Open the Dashboard', COLORS.blue),
      fallbackLink(`${base}/`),
      `<p style="margin:0;font-size:12px;line-height:1.5;color:#666666;">You get this email every Monday because you see all tenders. <a href="${esc(settingsUrl)}" style="color:#4F46E5;">Turn it off</a>.</p>`,
    ].join(''),
  })

  const text = [
    `Good morning ${userName},`,
    '',
    `Weekly summary for ${org.name}, week of ${day(s.weekStart, true)}.`,
    '',
    `Last week (${lastRange}): ${lw.newTenders} new tenders, ${lw.submitted} bids sent, ${lw.won} won, ${lw.lost} lost, ${lw.missedDeadline} missed the deadline.`,
    '',
    `Due this week (${thisRange}): ${s.dueThisWeek.total}`,
    ...s.dueThisWeek.items.map(
      (t) => `- ${day(t.deadline)}: ${t.referenceNo} (${t.stage}), ${t.agent ?? 'nobody assigned'}`,
    ),
    ...(dueMore > 0 ? [`And ${dueMore} more.`] : []),
    ...(s.notPickedUp
      ? ['', `Not picked up: ${plural(s.notPickedUp, 'tender')} with nobody assigned.`]
      : []),
    ...(s.agents.length
      ? [
          '',
          'Agents (bids in hand / sent last week):',
          ...s.agents.map((a) => `- ${a.name}: ${a.inHand} / ${a.submittedLastWeek}`),
        ]
      : []),
    ...(s.tickets.open
      ? [
          '',
          `Service tickets: ${s.tickets.open} open, ${s.tickets.olderThanWeek} older than a week.`,
        ]
      : []),
    '',
    `Open the dashboard: ${base}/`,
    '',
    `You get this email every Monday because you see all tenders. Turn it off: ${settingsUrl}`,
  ].join('\n')

  return { subject, text, html }
}

/** Builds the summary for one client and emails each admin who wants it. Returns how many were sent. */
export async function sendWeeklySummary(orgId: string, weekStart: string): Promise<number> {
  const [org] = await db.select().from(organizations).where(eq(organizations.id, orgId))
  if (!org || !['trial', 'active'].includes(org.status)) return 0
  const summary = await buildWeeklySummary(org.id, org.timezone, weekStart)
  if (isEmpty(summary)) return 0

  const people = await db
    .select({
      name: users.name,
      email: users.email,
      prefs: users.emailPrefs,
      permissions: roles.permissions,
    })
    .from(users)
    .innerJoin(roles, eq(roles.id, users.roleId))
    .where(orgWhere(users, org.id, eq(users.status, 'active')))
  let sent = 0
  for (const u of people) {
    if (!u.permissions.includes(PERMISSIONS.TENDER_VIEW_ALL)) continue
    if (!emailPreferencesFrom(u.prefs).weekly_summary) continue
    const mail = weeklySummaryEmail(summary, org, u.name)
    await queueMail(db, { to: u.email, fromName: org.name, ...mail }, org.id)
    sent++
  }
  return sent
}

/**
 * Queues this week's summary for every client whose Monday morning has come.
 * Runs every hour; the queue key makes sure each client gets one per week.
 */
export async function queueWeeklySummaries(now = new Date()): Promise<number> {
  const orgs = await db
    .select({ id: organizations.id, timezone: organizations.timezone })
    .from(organizations)
    .where(and(inArray(organizations.status, ['trial', 'active'])))
  let queued = 0
  for (const org of orgs) {
    const { weekday, hour } = weekdayAndHourIn(org.timezone, now)
    if (weekday !== 1 || hour < SUMMARY_HOUR) continue
    const weekStart = todayIn(org.timezone, now)
    await enqueue(
      db,
      'summary.weekly.send',
      { orgId: org.id, weekStart },
      { dedupeKey: `summary.weekly.send:${org.id}:${weekStart}`, maxAttempts: 3 },
    )
    queued++
  }
  return queued
}

registerJob('summary.weekly', async () => {
  await queueWeeklySummaries()
})

registerJob('summary.weekly.send', async (payload) => {
  // A failure is retried, and reported on the Server errors page after the last try.
  const { orgId, weekStart } = payload as { orgId: string; weekStart: string }
  const sent = await sendWeeklySummary(orgId, weekStart)
  if (sent) logger.info({ orgId, weekStart, sent }, 'Weekly summary sent')
})
