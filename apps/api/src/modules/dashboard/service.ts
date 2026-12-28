import { and, count, desc, eq, gte, isNotNull, sql } from 'drizzle-orm'
import {
  PERMISSIONS,
  type AgentBadge,
  type AgentDashboard,
  type AgentMonth,
  type DashAgent,
  type DashDeadline,
  type DashStage,
  type EngineerDashboard,
  type OverviewDashboard,
} from '@tdm/shared'
import { db } from '../../db/client'
import { orgWhere } from '../../db/scope'
import { importRuns, roles, serviceTickets, tenders, users, workflowStages } from '../../db/schema'
import { addDays } from '../../lib/dates'
import type { TenantAuth } from '../../types/express'
import {
  averageDaysToBid,
  countAdded,
  dueWithin,
  isAwaiting,
  isLost,
  isMissed,
  isOpen,
  isWon,
  loadFacts,
  makeClock,
  missedSince,
  monthOf,
  refOf,
  summarise,
  upcomingOf,
  weekCount,
  type Clock,
  type TenderFact,
} from './facts'
import {
  assetsSummary,
  engineersSummary,
  loadUnits,
  ticketsSummary,
  warrantyCounts,
} from './support'

const stageOf = (s: { id: string; label: string; color: DashStage['color'] }): DashStage => ({
  id: s.id,
  label: s.label,
  color: s.color,
})
const deadlineOf = (t: TenderFact): DashDeadline => ({
  ...refOf(t),
  deadline: t.deadline,
  stage: stageOf(t.stage),
})

/** People who prepare bids: they move their own tenders but don't see every tender. */
async function activeAgents(orgId: string) {
  const people = await db
    .select({ id: users.id, name: users.name, permissions: roles.permissions })
    .from(users)
    .innerJoin(roles, eq(roles.id, users.roleId))
    .where(orgWhere(users, orgId, eq(users.status, 'active')))
  return people.filter(
    (p) =>
      p.permissions.includes(PERMISSIONS.TENDER_MOVE_STAGE) &&
      !p.permissions.includes(PERMISSIONS.TENDER_VIEW_ALL),
  )
}

/**
 * Agents with tenders assigned this financial year. Badges: Best agent (most
 * wins), Fastest (fewest days to bid, 3 or more bids), Needs support (missed
 * 2 or more, and more than they won).
 */
function agentsTable(fyAssigned: TenderFact[], names: Map<string, string>): DashAgent[] {
  const groups = new Map<string, TenderFact[]>()
  for (const t of fyAssigned) groups.set(t.agentId!, [...(groups.get(t.agentId!) ?? []), t])
  const list = [...groups.entries()].map(([id, items]) => {
    const bid = averageDaysToBid(items)
    return {
      row: {
        id,
        name: names.get(id) ?? items[0]!.agentName ?? 'Former user',
        assigned: items.length,
        open: items.filter(isOpen).length,
        submitted: items.filter((t) => isAwaiting(t) || isWon(t) || isLost(t)).length,
        won: items.filter(isWon).length,
        awaiting: items.filter(isAwaiting).length,
        lost: items.filter(isLost).length,
        missed: items.filter(isMissed).length,
        daysToBid: bid.days,
        badge: null as AgentBadge | null,
      },
      bids: bid.bids,
    }
  })
  const best = list
    .filter((r) => r.row.won > 0)
    .sort((a, b) => b.row.won - a.row.won || a.row.lost - b.row.lost)[0]
  if (best) best.row.badge = 'best'
  const fastest = list
    .filter((r) => r.bids >= 3 && r.row.daysToBid !== null && !r.row.badge)
    .sort((a, b) => a.row.daysToBid! - b.row.daysToBid!)[0]
  if (fastest) fastest.row.badge = 'fastest'
  for (const { row } of list) {
    if (!row.badge && row.missed >= 2 && row.missed > row.won) row.badge = 'support'
  }
  return list
    .map((r) => r.row)
    .sort((a, b) => b.won - a.won || b.assigned - a.assigned || a.name.localeCompare(b.name))
}

async function lastUpload(orgId: string) {
  const [run] = await db
    .select({
      fileName: importRuns.fileName,
      at: importRuns.createdAt,
      created: importRuns.created,
      updated: importRuns.updated,
    })
    .from(importRuns)
    .where(orgWhere(importRuns, orgId, eq(importRuns.status, 'completed')))
    .orderBy(desc(importRuns.createdAt))
    .limit(1)
  return run
    ? {
        at: run.at.toISOString(),
        fileName: run.fileName,
        created: run.created,
        updated: run.updated,
      }
    : { at: null, fileName: null, created: 0, updated: 0 }
}

/** For admins and viewers: the whole workspace. */
export async function getOverview(auth: TenantAuth): Promise<OverviewDashboard> {
  const orgId = auth.org.id
  const c = makeClock(auth.org.timezone)
  const [facts, added, agents, upload] = await Promise.all([
    loadFacts(orgId, undefined, c),
    countAdded(orgId, undefined, c),
    activeAgents(orgId),
    lastUpload(orgId),
  ])
  const r = summarise(facts, c, added.byMonth)

  // Every tender per stage, including the freshly uploaded ones.
  const [stageRows, perStage] = await Promise.all([
    db
      .select({
        id: workflowStages.id,
        key: workflowStages.key,
        label: workflowStages.label,
        color: workflowStages.color,
        type: workflowStages.type,
        systemRole: workflowStages.systemRole,
        isVisible: workflowStages.isVisible,
      })
      .from(workflowStages)
      .where(orgWhere(workflowStages, orgId))
      .orderBy(workflowStages.sortOrder),
    db
      .select({
        stageId: tenders.stageId,
        n: count(),
        ahead: sql<string>`SUM(${tenders.deadline} >= ${c.today})`,
        thisWeek: sql<string>`SUM(${tenders.deadline} BETWEEN ${c.today} AND ${addDays(c.today, 7)})`,
      })
      .from(tenders)
      .where(orgWhere(tenders, orgId))
      .groupBy(tenders.stageId),
  ])
  const counted = new Map(perStage.map((p) => [p.stageId, p]))
  const stages = stageRows.map((s) => {
    const p = counted.get(s.id)
    return { ...s, n: p?.n ?? 0, ahead: Number(p?.ahead ?? 0), thisWeek: Number(p?.thisWeek ?? 0) }
  })
  const visible = stages.filter((s) => s.isVisible)
  const withCount = (s: (typeof stages)[number]) => ({ ...stageOf(s), count: Number(s.n) })
  const byKey = (key: string) => visible.find((s) => s.key === key)
  const underQuery = byKey('under-query')
  const watchlist = byKey('watchlist')

  const names = new Map(agents.map((a) => [a.id, a.name]))
  const capacity = new Map(agents.map((a) => [a.id, { id: a.id, name: a.name, open: 0 }]))
  for (const t of r.open) {
    const row = t.agentId ? capacity.get(t.agentId) : undefined
    if (row) row.open++
  }

  const canAssets = auth.permissions.has(PERMISSIONS.ASSET_VIEW)
  const canTickets = auth.permissions.has(PERMISSIONS.TICKET_MANAGE)
  const units = await loadUnits(orgId)
  const tickets = canTickets ? await ticketsSummary(orgId, c) : null

  return {
    generatedAt: c.now.toISOString(),
    fyStart: c.fyStartIso,
    week: {
      submitted: weekCount(
        facts.map((t) => t.submittedAt),
        c,
      ),
      won: weekCount(
        facts.map((t) => t.wonAt),
        c,
      ),
      added: added.week,
    },
    upload,
    attention: {
      due3: dueWithin(r.open, c, 3),
      missedThisWeek: missedSince(facts, c, 7),
      reviews: visible.filter((s) => s.type === 'review').map(withCount),
      unassigned: stages
        .filter((s) => s.systemRole === 'intake')
        .reduce((n, s) => n + Number(s.ahead), 0),
      underQuery: underQuery ? withCount(underQuery) : null,
      wonNoEngineer: facts.filter((t) => t.stage.type === 'won').length,
      ticketsNoEngineer: tickets ? tickets.noEngineer : null,
      watchlist: watchlist
        ? { ...withCount(watchlist), closingThisWeek: Number(watchlist.thisWeek) }
        : null,
    },
    nextDeadlines: upcomingOf(r.open, c, 5).map(deadlineOf),
    agents: agentsTable(r.fyAssigned, names),
    capacity: [...capacity.values()].sort(
      (a, b) => a.open - b.open || a.name.localeCompare(b.name),
    ),
    engineers: await engineersSummary(orgId, units),
    support: { assets: canAssets ? assetsSummary(units, c) : null, tickets },
    performance: r.performance,
    winRates: r.winRates,
    lookAt: r.lookAt,
    money: r.money,
  }
}

function agentMonth(facts: TenderFact[], month: string, c: Clock): AgentMonth {
  const inMonth = (d: Date | null) => !!d && monthOf(d, c) === month
  return {
    month,
    submitted: facts.filter((t) => inMonth(t.submittedAt)).length,
    won: facts.filter((t) => inMonth(t.wonAt)).length,
    missed: facts.filter((t) => inMonth(t.missedAt)).length,
  }
}

/** For agents: only the tenders assigned to them. */
export async function getAgentDashboard(auth: TenantAuth): Promise<AgentDashboard> {
  const orgId = auth.org.id
  const c = makeClock(auth.org.timezone)
  const mine = eq(tenders.assignedAgentId, auth.user.id)
  const facts = await loadFacts(orgId, mine, c)
  const r = summarise(facts, c, new Map())

  // Place among the agents by tenders won this financial year (ties share a place).
  const agents = await activeAgents(orgId)
  const wins = await db
    .select({ agentId: tenders.assignedAgentId, n: count() })
    .from(tenders)
    .innerJoin(workflowStages, eq(workflowStages.id, tenders.stageId))
    .where(
      and(
        orgWhere(tenders, orgId),
        isNotNull(tenders.assignedAgentId),
        gte(tenders.assignedAt, c.fyStart),
        sql`${workflowStages.type} IN ('won', 'execution', 'closed')`,
      ),
    )
    .groupBy(tenders.assignedAgentId)
  const winsOf = new Map(wins.map((w) => [w.agentId!, w.n]))
  const myWins = r.fyAssigned.filter(isWon).length
  const ids = new Set([...agents.map((a) => a.id), auth.user.id])
  const place = 1 + [...ids].filter((id) => (winsOf.get(id) ?? 0) > myWins).length
  const bid = averageDaysToBid(r.fyAssigned)

  const thisMonth = c.today.slice(0, 7)
  const [py, pm] = thisMonth.split('-').map(Number) as [number, number]
  const lastMonth = pm === 1 ? `${py - 1}-12` : `${py}-${String(pm - 1).padStart(2, '0')}`

  const preparing = new Map<string, DashStage & { count: number }>()
  for (const t of r.open.filter((x) => x.stage.type === 'preparing')) {
    const s = preparing.get(t.stage.id) ?? { ...stageOf(t.stage), count: 0 }
    s.count++
    preparing.set(t.stage.id, s)
  }

  return {
    generatedAt: c.now.toISOString(),
    fyStart: c.fyStartIso,
    week: {
      submitted: weekCount(
        facts.map((t) => t.submittedAt),
        c,
      ),
      won: weekCount(
        facts.map((t) => t.wonAt),
        c,
      ),
      given: weekCount(
        facts.map((t) => t.assignedAt),
        c,
      ),
    },
    attention: {
      due3: dueWithin(r.open, c, 3),
      missedThisWeek: missedSince(facts, c, 7),
      preparing: [...preparing.values()],
      inReview: r.open.filter((t) => t.stage.type === 'review').length,
      awaiting: facts.filter(isAwaiting).length,
      underQuery: facts.filter((t) => t.stage.key === 'under-query').length,
    },
    openTenders: r.open
      .slice()
      .sort((a, b) => a.deadline.localeCompare(b.deadline))
      .slice(0, 8)
      .map((t) => ({ ...deadlineOf(t), amount: t.estimatedCost })),
    rank: {
      won: myWins,
      place,
      of: ids.size,
      badge: place === 1 && myWins > 0 ? 'best' : null,
      daysToBid: bid.days,
    },
    months: {
      current: agentMonth(facts, thisMonth, c),
      previous: agentMonth(facts, lastMonth, c),
    },
    performance: { ...r.performance, open: r.open.length },
    winRates: r.winRates,
    lookAt: r.lookAt,
    money: r.money,
    missedList: [
      ...r.fyLost.map((t) => ({ ...refOf(t), kind: 'lost' as const, amount: t.estimatedCost })),
      ...r.fyMissed.map((t) => ({ ...refOf(t), kind: 'missed' as const, amount: t.estimatedCost })),
    ]
      .sort((a, b) => b.amount - a.amount)
      .slice(0, 5),
  }
}

/** For engineers: their own sites, units and tickets. */
export async function getEngineerDashboard(auth: TenantAuth): Promise<EngineerDashboard> {
  const orgId = auth.org.id
  const c = makeClock(auth.org.timezone)
  const me = auth.user.id
  const units = await loadUnits(orgId)
  const mine = units.filter((u) => u.engineerId === me)
  const engineers = await engineersSummary(orgId, units)
  const self = engineers.find((e) => e.id === me)
  const installed = self?.itemsInstalled ?? 0

  const dayOf = (d: Date) => new Date(d.getTime() + c.offset * 60_000).toISOString().slice(0, 10)
  const thisMonday = dayOf(c.weekStart)
  const lastMonday = dayOf(c.lastWeekStart)
  const installedWeek = { thisWeek: 0, lastWeek: 0 }
  for (const u of mine) {
    if (u.installStatus !== 'installed' || !u.installedOn) continue
    const day = String(u.installedOn).slice(0, 10)
    if (day >= thisMonday) installedWeek.thisWeek++
    else if (day >= lastMonday) installedWeek.lastWeek++
  }

  const canTickets =
    auth.permissions.has(PERMISSIONS.TICKET_OWN) || auth.permissions.has(PERMISSIONS.TICKET_MANAGE)
  const solved = canTickets
    ? await db
        .select({ at: serviceTickets.resolvedAt })
        .from(serviceTickets)
        .where(
          orgWhere(
            serviceTickets,
            orgId,
            eq(serviceTickets.assignedTo, me),
            gte(serviceTickets.resolvedAt, c.lastWeekStart),
          ),
        )
    : []

  return {
    generatedAt: c.now.toISOString(),
    week: {
      installed: installedWeek,
      solved: weekCount(
        solved.map((s) => s.at),
        c,
      ),
    },
    sites: { total: self?.sitesTotal ?? 0, done: self?.sitesDone ?? 0 },
    items: {
      total: mine.length,
      installed: mine.filter((u) => u.installStatus === 'installed').length,
    },
    tickets: canTickets ? await ticketsSummary(orgId, c, me, 5) : null,
    warranty: warrantyCounts(mine, c),
    rank: {
      installed,
      place: 1 + engineers.filter((e) => e.itemsInstalled > installed).length,
      of: Math.max(1, engineers.length),
    },
  }
}
