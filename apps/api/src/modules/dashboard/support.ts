import { count, desc, eq, inArray, isNull, type SQL } from 'drizzle-orm'
import {
  OPEN_TICKET_STATUSES,
  isEngineerRole,
  type DashAssets,
  type DashEngineer,
  type DashTicket,
  type DashTickets,
  type TicketStatus,
  type WarrantyCounts,
} from '@tdm/shared'
import { db } from '../../db/client'
import { orgWhere } from '../../db/scope'
import {
  installationConsignees,
  installationReports,
  installedAssets,
  roles,
  serviceTickets,
  tenders,
  users,
} from '../../db/schema'
import { warrantyEnd, warrantyStatusOf } from '../installation/assets'
import { ticketNo } from '../tickets/service'
import type { Clock } from './facts'

const SOLVED: readonly TicketStatus[] = ['resolved', 'closed']
const DAY = 86_400_000

/** "Pune, Maharashtra" -> "Pune" */
const cityOf = (location: string | null) => location?.split(',')[0]?.trim() || 'Other'

/** Installed units with their warranty, optionally only one engineer's. */
export async function loadUnits(orgId: string, engineerId?: string) {
  return db
    .select({
      consigneeId: installedAssets.consigneeId,
      engineerId: installationConsignees.engineerId,
      installStatus: installedAssets.installStatus,
      installedOn: installedAssets.installedOn,
      location: tenders.location,
      warrantyEnd,
    })
    .from(installedAssets)
    .innerJoin(installationConsignees, eq(installationConsignees.id, installedAssets.consigneeId))
    .innerJoin(installationReports, eq(installationReports.id, installationConsignees.reportId))
    .innerJoin(tenders, eq(tenders.id, installedAssets.tenderId))
    .where(
      orgWhere(
        installedAssets,
        orgId,
        engineerId ? eq(installationConsignees.engineerId, engineerId) : undefined,
      ),
    )
}
type Unit = Awaited<ReturnType<typeof loadUnits>>[number]

export function warrantyCounts(units: Unit[], c: Clock): WarrantyCounts {
  const w: WarrantyCounts = { active: 0, ending90: 0, ending30: 0, expired: 0, noDate: 0 }
  for (const u of units) {
    const end = u.warrantyEnd ? String(u.warrantyEnd).slice(0, 10) : null
    const { status } = warrantyStatusOf(end, c.today)
    if (status === 'active') w.active++
    else if (status === 'expiring_90') w.ending90++
    else if (status === 'expiring_30') {
      w.ending90++
      w.ending30++
    } else if (status === 'expired') w.expired++
    else w.noDate++
  }
  return w
}

export function assetsSummary(units: Unit[], c: Clock): DashAssets {
  const cities = new Map<string, number>()
  for (const u of units) {
    const city = cityOf(u.location)
    cities.set(city, (cities.get(city) ?? 0) + 1)
  }
  return {
    itemsListed: units.length,
    itemsInstalled: units.filter((u) => u.installStatus === 'installed').length,
    places: new Set(units.map((u) => u.consigneeId)).size,
    cities: [...cities.keys()].filter((k) => k !== 'Other').length,
    warranty: warrantyCounts(units, c),
    byCity: [...cities.entries()]
      .map(([city, n]) => ({ city, count: n }))
      .sort(
        (a, b) =>
          Number(a.city === 'Other') - Number(b.city === 'Other') ||
          b.count - a.count ||
          a.city.localeCompare(b.city),
      )
      .slice(0, 6),
  }
}

/** Ticket counts and the latest few (open ones first); optionally only one person's. */
export async function ticketsSummary(
  orgId: string,
  c: Clock,
  assignedTo?: string,
  latest = 3,
): Promise<DashTickets> {
  const mine = assignedTo ? eq(serviceTickets.assignedTo, assignedTo) : undefined
  const byStatus = await db
    .select({
      status: serviceTickets.status,
      noEngineer: isNull(serviceTickets.assignedTo),
      n: count(),
    })
    .from(serviceTickets)
    .where(orgWhere(serviceTickets, orgId, mine))
    .groupBy(serviceTickets.status, isNull(serviceTickets.assignedTo))
  let open = 0
  let noEngineer = 0
  let solved = 0
  for (const r of byStatus) {
    if (OPEN_TICKET_STATUSES.includes(r.status)) {
      open += r.n
      if (Number(r.noEngineer)) noEngineer += r.n
    } else if (SOLVED.includes(r.status)) solved += r.n
  }

  const pick = (where?: SQL) =>
    db
      .select({
        id: serviceTickets.id,
        number: serviceTickets.number,
        title: serviceTickets.title,
        customer: serviceTickets.customerName,
        status: serviceTickets.status,
        engineer: users.name,
        createdAt: serviceTickets.createdAt,
      })
      .from(serviceTickets)
      .leftJoin(users, eq(users.id, serviceTickets.assignedTo))
      .where(orgWhere(serviceTickets, orgId, mine, where))
      .orderBy(desc(serviceTickets.createdAt))
      .limit(latest)
  const rows = open
    ? await pick(inArray(serviceTickets.status, [...OPEN_TICKET_STATUSES]))
    : await pick()
  const toTicket = (r: (typeof rows)[number]): DashTicket => ({
    id: r.id,
    ticketNo: ticketNo(r.number),
    title: r.title,
    customer: r.customer,
    status: r.status,
    engineer: r.engineer,
    daysOpen: Math.max(0, Math.floor((c.now.getTime() - r.createdAt.getTime()) / DAY)),
  })
  return { open, noEngineer, solved, latest: rows.map(toTicket) }
}

/**
 * Every active engineer, and anyone else who has sites or tickets, with their
 * installation and support work. Best: most units installed. Needs support:
 * more sites pending than done (2 or more), or 3 or more open tickets.
 */
export async function engineersSummary(orgId: string, units: Unit[]): Promise<DashEngineer[]> {
  const people = await db
    .select({ id: users.id, name: users.name, permissions: roles.permissions })
    .from(users)
    .innerJoin(roles, eq(roles.id, users.roleId))
    .where(orgWhere(users, orgId, eq(users.status, 'active')))
  const names = new Map(people.map((p) => [p.id, p.name]))

  const rows = new Map<string, DashEngineer>()
  const row = (id: string) =>
    rows.get(id) ??
    rows
      .set(id, {
        id,
        name: names.get(id) ?? 'Former user',
        sitesDone: 0,
        sitesTotal: 0,
        itemsInstalled: 0,
        itemsTotal: 0,
        ticketsSolved: 0,
        ticketsOpen: 0,
        badge: null,
      })
      .get(id)!
  for (const p of people) if (isEngineerRole(p.permissions)) row(p.id)

  const sites = await db
    .select({
      engineerId: installationConsignees.engineerId,
      status: installationConsignees.status,
      n: count(),
    })
    .from(installationConsignees)
    .where(orgWhere(installationConsignees, orgId))
    .groupBy(installationConsignees.engineerId, installationConsignees.status)
  for (const s of sites) {
    if (!s.engineerId) continue
    const r = row(s.engineerId)
    r.sitesTotal += s.n
    if (s.status === 'completed') r.sitesDone += s.n
  }
  for (const u of units) {
    if (!u.engineerId) continue
    const r = row(u.engineerId)
    r.itemsTotal++
    if (u.installStatus === 'installed') r.itemsInstalled++
  }
  const tickets = await db
    .select({ assignedTo: serviceTickets.assignedTo, status: serviceTickets.status, n: count() })
    .from(serviceTickets)
    .where(orgWhere(serviceTickets, orgId))
    .groupBy(serviceTickets.assignedTo, serviceTickets.status)
  for (const t of tickets) {
    // Tickets go to admins too; only people already listed as engineers count here.
    const r = t.assignedTo ? rows.get(t.assignedTo) : undefined
    if (!r) continue
    if (SOLVED.includes(t.status)) r.ticketsSolved += t.n
    else if (OPEN_TICKET_STATUSES.includes(t.status)) r.ticketsOpen += t.n
  }

  const list = [...rows.values()]
  const best = list
    .filter((r) => r.itemsInstalled > 0)
    .sort((a, b) => b.itemsInstalled - a.itemsInstalled)[0]
  if (best) best.badge = 'best'
  for (const r of list) {
    const pending = r.sitesTotal - r.sitesDone
    if (!r.badge && ((pending >= 2 && pending > r.sitesDone) || r.ticketsOpen >= 3)) {
      r.badge = 'support'
    }
  }
  return list.sort(
    (a, b) =>
      b.itemsInstalled - a.itemsInstalled ||
      b.sitesDone - a.sitesDone ||
      a.name.localeCompare(b.name),
  )
}
