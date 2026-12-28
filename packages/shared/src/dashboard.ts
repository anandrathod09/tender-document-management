import type { MonthlyRow, TicketStatus } from './aftersales'
import type { StageColor } from './workflow'

/**
 * The role dashboards. Each is one call that returns every number on the
 * page. "This year" means the Indian financial year (April to March), and
 * days, weeks (from Monday) and months follow the client's time zone.
 */

export interface WeekCount {
  thisWeek: number
  lastWeek: number
}

export interface DashTenderRef {
  id: string
  title: string
  referenceNo: string
  agent: string | null
  organisation: string | null
}

export interface DashStage {
  id: string
  label: string
  color: StageColor
}

/** A tender whose bid is still being prepared, with its deadline. */
export interface DashDeadline extends DashTenderRef {
  deadline: string
  stage: DashStage
}

export type AgentBadge = 'best' | 'fastest' | 'support'
export type EngineerBadge = 'best' | 'support'

/** An agent's tenders assigned this financial year, by where they are now. */
export interface DashAgent {
  id: string
  name: string
  assigned: number
  /** Bid still being prepared or reviewed. */
  open: number
  /** Bid sent: waiting for the result, won or lost. */
  submitted: number
  won: number
  awaiting: number
  lost: number
  /** Deadline passed before the bid was sent. */
  missed: number
  /** Average days from assignment to the bid being sent. */
  daysToBid: number | null
  badge: AgentBadge | null
}

export interface DashEngineer {
  id: string
  name: string
  sitesDone: number
  sitesTotal: number
  itemsInstalled: number
  itemsTotal: number
  ticketsSolved: number
  ticketsOpen: number
  badge: EngineerBadge | null
}

export interface WarrantyCounts {
  /** More than 90 days left. */
  active: number
  /** 90 days or less left (includes ending30). */
  ending90: number
  ending30: number
  expired: number
  noDate: number
}

export interface DashAssets {
  itemsListed: number
  itemsInstalled: number
  places: number
  cities: number
  warranty: WarrantyCounts
  byCity: { city: string; count: number }[]
}

export interface DashTicket {
  id: string
  ticketNo: string
  title: string
  customer: string | null
  status: TicketStatus
  engineer: string | null
  /** Whole days since it was raised. */
  daysOpen: number
}

export interface DashTickets {
  open: number
  noEngineer: number
  solved: number
  latest: DashTicket[]
}

export interface WinRate {
  label: string
  won: number
  decided: number
}

export interface DashPerformance {
  assigned: number
  agentCount: number
  submitted: number
  /** Of the bids sent this year, those still waiting for the result. */
  awaiting: number
  won: number
  lost: number
  notBidded: number
  winRate: number | null
  /** Every month of the financial year so far. */
  monthly: MonthlyRow[]
}

export interface DashWinRates {
  /** GeM and non-GeM. */
  byType: WinRate[]
  /** Under ₹10 L, ₹10 L to ₹50 L, over ₹50 L (by estimated cost). */
  bySize: WinRate[]
  /** Decided tenders with no estimated cost, so not in bySize. */
  noAmount: number
  /** The 5 buyers with the most decided tenders. */
  byOrganisation: WinRate[]
}

export interface DashLookAt {
  biggestWin: (DashTenderRef & { amount: number }) | null
  biggestMissed: (DashTenderRef & { amount: number }) | null
  /** The bid being prepared the longest since it was assigned. */
  openLongest: (DashTenderRef & { days: number }) | null
}

/** Amounts use the award amount when entered, otherwise the estimated cost. */
export interface DashMoney {
  wonTotal: number
  wonCount: number
  /** Won tenders with no award amount entered (estimated cost used). */
  wonEstimated: number
  lostValue: number
  lostCount: number
  notBiddedValue: number
  notBiddedCount: number
  awaitingValue: number
  awaitingCount: number
  openValue: number
  openCount: number
  emdAwaiting: number
  emdLost: number
  docFeesSubmitted: number
}

/** For admins and viewers: the whole workspace. */
export interface OverviewDashboard {
  generatedAt: string
  /** YYYY-MM-DD */
  fyStart: string
  week: { submitted: WeekCount; won: WeekCount; added: WeekCount }
  upload: { at: string | null; fileName: string | null; created: number; updated: number }
  attention: {
    /** Bid not sent, deadline within 3 days (today included). */
    due3: number
    /** Moved to the missed-deadline stage in the last 7 days. */
    missedThisWeek: number
    /** One entry per review stage. */
    reviews: (DashStage & { count: number })[]
    /** In the intake stage (New) with the deadline still ahead. */
    unassigned: number
    /** Null when the workspace has no "Under query" stage. */
    underQuery: (DashStage & { count: number }) | null
    /** Won, still waiting for the installation to be set up. */
    wonNoEngineer: number
    /** Null when the person cannot manage tickets. */
    ticketsNoEngineer: number | null
    /** Null when the workspace has no Watchlist stage. */
    watchlist: (DashStage & { count: number; closingThisWeek: number }) | null
  }
  nextDeadlines: DashDeadline[]
  agents: DashAgent[]
  /** Bids each active agent is preparing now, fewest first. */
  capacity: { id: string; name: string; open: number }[]
  engineers: DashEngineer[]
  /** Null parts are hidden: the person cannot see assets or tickets. */
  support: { assets: DashAssets | null; tickets: DashTickets | null }
  performance: DashPerformance
  winRates: DashWinRates
  lookAt: DashLookAt
  money: DashMoney
}

export interface AgentMonth {
  /** YYYY-MM */
  month: string
  submitted: number
  won: number
  missed: number
}

/** For agents: only the tenders assigned to them. */
export interface AgentDashboard {
  generatedAt: string
  fyStart: string
  week: { submitted: WeekCount; won: WeekCount; given: WeekCount }
  attention: {
    due3: number
    missedThisWeek: number
    /** Bids being prepared, by stage (Assigned, In progress, Ready to bid…). */
    preparing: (DashStage & { count: number })[]
    /** Waiting for the admin's review. */
    inReview: number
    /** Bids sent, waiting for the result. */
    awaiting: number
    underQuery: number
  }
  openTenders: (DashDeadline & { amount: number })[]
  /** Place among the agents by tenders won this financial year. */
  rank: {
    won: number
    place: number
    of: number
    badge: AgentBadge | null
    daysToBid: number | null
  }
  months: { current: AgentMonth; previous: AgentMonth }
  performance: DashPerformance & { open: number }
  winRates: DashWinRates
  lookAt: DashLookAt
  money: DashMoney
  /** Lost or deadline missed this financial year, biggest first. */
  missedList: (DashTenderRef & { kind: 'lost' | 'missed'; amount: number })[]
}

/** For engineers: their own sites, units and tickets. */
export interface EngineerDashboard {
  generatedAt: string
  week: { installed: WeekCount; solved: WeekCount }
  sites: { total: number; done: number }
  items: { total: number; installed: number }
  /** Null when the person has no tickets permission. */
  tickets: DashTickets | null
  warranty: WarrantyCounts
  /** Place among the engineers by units installed (all time). */
  rank: { installed: number; place: number; of: number }
}
