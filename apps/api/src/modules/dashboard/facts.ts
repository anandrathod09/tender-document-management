import { and, eq, gte, inArray, isNotNull, notInArray, or, sql, type SQL } from 'drizzle-orm'
import { alias } from 'drizzle-orm/mysql-core'
import type {
  DashLookAt,
  DashMoney,
  DashPerformance,
  DashTenderRef,
  DashWinRates,
  MonthlyRow,
  StageColor,
  StageSystemRole,
  StageType,
  WeekCount,
  WinRate,
} from '@tdm/shared'
import { db } from '../../db/client'
import { orgWhere } from '../../db/scope'
import { tenders, tenderStageHistory, users, workflowStages } from '../../db/schema'
import { addDays, monthsBetween, todayIn, tzOffsetMinutes } from '../../lib/dates'

const DAY = 86_400_000
const LAKH = 100_000

/** Today, this week (from Monday) and the Indian financial year, in the client's time zone. */
export interface Clock {
  now: Date
  /** YYYY-MM-DD */
  today: string
  offset: number
  weekStart: Date
  lastWeekStart: Date
  fyStart: Date
  /** YYYY-MM-DD */
  fyStartIso: string
  /** Every YYYY-MM of the financial year up to this month. */
  fyMonths: string[]
}

export function makeClock(timeZone: string, now = new Date()): Clock {
  const today = todayIn(timeZone, now)
  const offset = tzOffsetMinutes(timeZone, now)
  const startOf = (day: string) => new Date(Date.parse(`${day}T00:00:00Z`) - offset * 60_000)
  const sinceMonday = (new Date(`${today}T00:00:00Z`).getUTCDay() + 6) % 7
  const monday = addDays(today, -sinceMonday)
  const [y, m] = today.split('-').map(Number) as [number, number]
  const fyStartIso = `${m >= 4 ? y : y - 1}-04-01`
  return {
    now,
    today,
    offset,
    weekStart: startOf(monday),
    lastWeekStart: startOf(addDays(monday, -7)),
    fyStart: startOf(fyStartIso),
    fyStartIso,
    fyMonths: monthsBetween(fyStartIso, today),
  }
}

/** YYYY-MM of a moment, in the client's time zone. */
export const monthOf = (d: Date, c: Clock) =>
  new Date(d.getTime() + c.offset * 60_000).toISOString().slice(0, 7)

export function weekCount(dates: (Date | null)[], c: Clock): WeekCount {
  let thisWeek = 0
  let lastWeek = 0
  for (const d of dates) {
    if (!d) continue
    if (d >= c.weekStart) thisWeek++
    else if (d >= c.lastWeekStart) lastWeek++
  }
  return { thisWeek, lastWeek }
}

export const daysBetween = (from: string, to: string) =>
  Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY)

/** Bid still being prepared or reviewed. */
export const OPEN_TYPES: readonly StageType[] = ['preparing', 'review']
const BID_SENT_TYPES: readonly StageType[] = ['submitted', 'won', 'lost', 'execution', 'closed']
const WON_TYPES: readonly StageType[] = ['won', 'execution', 'closed']

/** One tender with what the dashboards need, and when it reached each result. */
export interface TenderFact {
  id: string
  title: string
  referenceNo: string
  organisation: string | null
  sheetType: 'gem' | 'non_gem'
  estimatedCost: number
  emd: number
  documentFee: number
  deadline: string
  awardAmount: number | null
  agentId: string | null
  agentName: string | null
  assignedAt: Date | null
  stage: {
    id: string
    key: string
    label: string
    color: StageColor
    type: StageType
    systemRole: StageSystemRole | null
  }
  submittedAt: Date | null
  wonAt: Date | null
  lostAt: Date | null
  /** When the deadline was missed (or the tender was put in that stage). */
  missedAt: Date | null
}

export const isOpen = (t: TenderFact) => OPEN_TYPES.includes(t.stage.type)
export const isAwaiting = (t: TenderFact) => t.stage.type === 'submitted'
export const isWon = (t: TenderFact) => WON_TYPES.includes(t.stage.type)
export const isLost = (t: TenderFact) => t.stage.type === 'lost'
export const isMissed = (t: TenderFact) => t.stage.systemRole === 'missed_deadline'

export const refOf = (t: TenderFact): DashTenderRef => ({
  id: t.id,
  title: t.title,
  referenceNo: t.referenceNo,
  agent: t.agentName,
  organisation: t.organisation,
})

/** The award amount when entered, otherwise the estimated cost. */
export const wonValueOf = (t: TenderFact) =>
  t.awardAmount && t.awardAmount > 0
    ? { value: t.awardAmount, estimated: false }
    : { value: t.estimatedCost, estimated: true }

/**
 * Every tender someone worked on: assigned to an agent, or past the open
 * stages. Freshly uploaded tenders (New, Watchlist, Rejected) are counted
 * separately, as there can be thousands of them.
 */
export async function loadFacts(orgId: string, scope: SQL | undefined, c: Clock) {
  const agent = alias(users, 'agent')
  const worked = or(
    isNotNull(tenders.assignedAgentId),
    notInArray(workflowStages.type, ['open', 'dropped']),
  )
  const rows = await db
    .select({
      id: tenders.id,
      title: tenders.title,
      referenceNo: tenders.referenceNo,
      organisation: tenders.buyerOrganization,
      sheetType: tenders.sheetType,
      estimatedCost: tenders.estimatedCost,
      emd: tenders.emd,
      documentFee: tenders.documentFee,
      deadline: tenders.deadline,
      awardAmount: tenders.awardAmount,
      agentId: tenders.assignedAgentId,
      agentName: agent.name,
      assignedAt: tenders.assignedAt,
      stageChangedAt: tenders.stageChangedAt,
      deadlineMissedAt: tenders.deadlineMissedAt,
      stage: {
        id: workflowStages.id,
        key: workflowStages.key,
        label: workflowStages.label,
        color: workflowStages.color,
        type: workflowStages.type,
        systemRole: workflowStages.systemRole,
      },
    })
    .from(tenders)
    .innerJoin(workflowStages, eq(workflowStages.id, tenders.stageId))
    .leftJoin(agent, eq(agent.id, tenders.assignedAgentId))
    .where(orgWhere(tenders, orgId, scope, worked))

  // When each tender entered a result stage. A year before the financial year
  // is enough to tell a bid sent last year from one sent this year.
  const toStage = alias(workflowStages, 'to_stage')
  const moves = rows.length
    ? await db
        .select({
          tenderId: tenderStageHistory.tenderId,
          at: tenderStageHistory.createdAt,
          type: toStage.type,
        })
        .from(tenderStageHistory)
        .innerJoin(toStage, eq(toStage.id, tenderStageHistory.toStageId))
        .innerJoin(tenders, eq(tenders.id, tenderStageHistory.tenderId))
        .innerJoin(workflowStages, eq(workflowStages.id, tenders.stageId))
        .where(
          and(
            orgWhere(tenderStageHistory, orgId),
            scope,
            worked,
            inArray(toStage.type, [...BID_SENT_TYPES]),
            gte(tenderStageHistory.createdAt, new Date(c.fyStart.getTime() - 366 * DAY)),
          ),
        )
    : []
  const times = new Map<string, { sent?: Date; won?: Date; lost?: Date }>()
  for (const m of moves) {
    const t = times.get(m.tenderId) ?? times.set(m.tenderId, {}).get(m.tenderId)!
    if (!t.sent || m.at < t.sent) t.sent = m.at
    if (WON_TYPES.includes(m.type) && (!t.won || m.at < t.won)) t.won = m.at
    if (m.type === 'lost' && (!t.lost || m.at > t.lost)) t.lost = m.at
  }

  return rows.map((r): TenderFact => {
    const t = times.get(r.id) ?? {}
    const type = r.stage.type
    return {
      ...r,
      submittedAt: BID_SENT_TYPES.includes(type) ? (t.sent ?? null) : null,
      wonAt: WON_TYPES.includes(type) ? (t.won ?? null) : null,
      lostAt: type === 'lost' ? (t.lost ?? null) : null,
      missedAt:
        r.stage.systemRole === 'missed_deadline' ? (r.deadlineMissedAt ?? r.stageChangedAt) : null,
    }
  })
}

/** Tenders added per month of the financial year, and this week and last. */
export async function countAdded(orgId: string, scope: SQL | undefined, c: Clock) {
  const month = sql<string>`DATE_FORMAT(DATE_ADD(${tenders.createdAt}, INTERVAL ${c.offset} MINUTE), '%Y-%m')`
  const since = c.lastWeekStart < c.fyStart ? c.lastWeekStart : c.fyStart
  const rows = await db
    .select({
      month,
      thisWeek: sql<string>`SUM(${tenders.createdAt} >= ${c.weekStart})`,
      lastWeek: sql<string>`SUM(${tenders.createdAt} >= ${c.lastWeekStart} AND ${tenders.createdAt} < ${c.weekStart})`,
      n: sql<string>`COUNT(*)`,
    })
    .from(tenders)
    .where(orgWhere(tenders, orgId, scope, gte(tenders.createdAt, since)))
    .groupBy(month)
  const byMonth = new Map<string, number>()
  const week: WeekCount = { thisWeek: 0, lastWeek: 0 }
  for (const r of rows) {
    byMonth.set(r.month, Number(r.n))
    week.thisWeek += Number(r.thisWeek ?? 0)
    week.lastWeek += Number(r.lastWeek ?? 0)
  }
  return { byMonth, week }
}

export interface Summary {
  open: TenderFact[]
  fyAssigned: TenderFact[]
  fySubmitted: TenderFact[]
  fyWon: TenderFact[]
  fyLost: TenderFact[]
  fyMissed: TenderFact[]
  performance: DashPerformance
  winRates: DashWinRates
  lookAt: DashLookAt
  money: DashMoney
}

/** Results for a set of tenders: the whole workspace, or one agent's. */
export function summarise(facts: TenderFact[], c: Clock, added: Map<string, number>): Summary {
  const inFy = (d: Date | null) => !!d && d >= c.fyStart
  const open = facts.filter(isOpen)
  const fyAssigned = facts.filter((t) => t.agentId && inFy(t.assignedAt))
  const fySubmitted = facts.filter((t) => inFy(t.submittedAt))
  const fyWon = facts.filter((t) => inFy(t.wonAt))
  const fyLost = facts.filter((t) => inFy(t.lostAt))
  const fyMissed = facts.filter((t) => inFy(t.missedAt))
  const awaitingNow = facts.filter(isAwaiting)

  const months = new Map<string, MonthlyRow>(
    c.fyMonths.map((m) => [
      m,
      { month: m, added: added.get(m) ?? 0, submitted: 0, won: 0, lost: 0, wonValue: 0 },
    ]),
  )
  const bump = (d: Date | null, fn: (r: MonthlyRow) => void) => {
    const r = d && months.get(monthOf(d, c))
    if (r) fn(r)
  }
  fySubmitted.forEach((t) => bump(t.submittedAt, (r) => r.submitted++))
  fyLost.forEach((t) => bump(t.lostAt, (r) => r.lost++))
  let wonEstimated = 0
  fyWon.forEach((t) =>
    bump(t.wonAt, (r) => {
      const { value, estimated } = wonValueOf(t)
      r.won++
      r.wonValue += value
      if (estimated && value > 0) wonEstimated++
    }),
  )

  // Win rates: tenders decided this financial year.
  const decided = [
    ...fyWon.map((t) => ({ t, won: true })),
    ...fyLost.map((t) => ({ t, won: false })),
  ]
  const rate = (label: string, items: { won: boolean }[]): WinRate => ({
    label,
    won: items.filter((i) => i.won).length,
    decided: items.length,
  })
  const sizeOf = (t: TenderFact) =>
    t.estimatedCost <= 0
      ? null
      : t.estimatedCost < 10 * LAKH
        ? 'small'
        : t.estimatedCost <= 50 * LAKH
          ? 'medium'
          : 'large'
  const orgs = new Map<string, { won: boolean }[]>()
  for (const d of decided) {
    const name = d.t.organisation?.trim() || 'Unknown'
    orgs.set(name, [...(orgs.get(name) ?? []), d])
  }

  const maxBy = <T>(items: T[], value: (x: T) => number) =>
    items.reduce<{ item: T; v: number } | null>((best, x) => {
      const v = value(x)
      return v > 0 && (!best || v > best.v) ? { item: x, v } : best
    }, null)
  const biggestWin = maxBy(fyWon, (t) => wonValueOf(t).value)
  const biggestMissed = maxBy([...fyLost, ...fyMissed], (t) => t.estimatedCost)
  const oldestOpen = open
    .filter((t) => t.assignedAt)
    .sort((a, b) => a.assignedAt!.getTime() - b.assignedAt!.getTime())[0]

  const sum = (items: TenderFact[], value: (t: TenderFact) => number) =>
    items.reduce((n, t) => n + value(t), 0)

  return {
    open,
    fyAssigned,
    fySubmitted,
    fyWon,
    fyLost,
    fyMissed,
    performance: {
      assigned: fyAssigned.length,
      agentCount: new Set(fyAssigned.map((t) => t.agentId)).size,
      submitted: fySubmitted.length,
      awaiting: fySubmitted.filter(isAwaiting).length,
      won: fyWon.length,
      lost: fyLost.length,
      notBidded: fyMissed.length,
      winRate: decided.length ? fyWon.length / decided.length : null,
      monthly: [...months.values()],
    },
    winRates: {
      byType: [
        rate(
          'GeM',
          decided.filter((d) => d.t.sheetType === 'gem'),
        ),
        rate(
          'Non-GeM',
          decided.filter((d) => d.t.sheetType !== 'gem'),
        ),
      ],
      bySize: [
        rate(
          'Under ₹10 L',
          decided.filter((d) => sizeOf(d.t) === 'small'),
        ),
        rate(
          '₹10 L to ₹50 L',
          decided.filter((d) => sizeOf(d.t) === 'medium'),
        ),
        rate(
          'Over ₹50 L',
          decided.filter((d) => sizeOf(d.t) === 'large'),
        ),
      ],
      noAmount: decided.filter((d) => sizeOf(d.t) === null).length,
      byOrganisation: [...orgs.entries()]
        .map(([label, items]) => rate(label, items))
        .sort((a, b) => b.decided - a.decided || b.won - a.won || a.label.localeCompare(b.label))
        .slice(0, 5),
    },
    lookAt: {
      biggestWin: biggestWin ? { ...refOf(biggestWin.item), amount: biggestWin.v } : null,
      biggestMissed: biggestMissed
        ? { ...refOf(biggestMissed.item), amount: biggestMissed.v }
        : null,
      openLongest: oldestOpen
        ? {
            ...refOf(oldestOpen),
            days: Math.floor((c.now.getTime() - oldestOpen.assignedAt!.getTime()) / DAY),
          }
        : null,
    },
    money: {
      wonTotal: sum(fyWon, (t) => wonValueOf(t).value),
      wonCount: fyWon.length,
      wonEstimated,
      lostValue: sum(fyLost, (t) => t.estimatedCost),
      lostCount: fyLost.length,
      notBiddedValue: sum(fyMissed, (t) => t.estimatedCost),
      notBiddedCount: fyMissed.length,
      awaitingValue: sum(awaitingNow, (t) => t.estimatedCost),
      awaitingCount: awaitingNow.length,
      openValue: sum(open, (t) => t.estimatedCost),
      openCount: open.length,
      emdAwaiting: sum(awaitingNow, (t) => t.emd),
      emdLost: sum(fyLost, (t) => t.emd),
      docFeesSubmitted: sum(fySubmitted, (t) => t.documentFee),
    },
  }
}

/** Average days from assignment to the bid being sent, one decimal. */
export function averageDaysToBid(items: TenderFact[]): { days: number | null; bids: number } {
  const days = items
    .filter((t) => t.assignedAt && t.submittedAt && t.submittedAt >= t.assignedAt)
    .map((t) => (t.submittedAt!.getTime() - t.assignedAt!.getTime()) / DAY)
  if (!days.length) return { days: null, bids: 0 }
  return {
    days: Math.round((days.reduce((a, b) => a + b, 0) / days.length) * 10) / 10,
    bids: days.length,
  }
}

/** Deadlines still ahead, soonest first. */
export const upcomingOf = (open: TenderFact[], c: Clock, limit: number) =>
  open
    .filter((t) => t.deadline >= c.today)
    .sort((a, b) => a.deadline.localeCompare(b.deadline))
    .slice(0, limit)

export const dueWithin = (open: TenderFact[], c: Clock, days: number) =>
  open.filter((t) => t.deadline >= c.today && t.deadline <= addDays(c.today, days)).length

export const missedSince = (facts: TenderFact[], c: Clock, days: number) =>
  facts.filter((t) => t.missedAt && t.missedAt.getTime() >= c.now.getTime() - days * DAY).length
