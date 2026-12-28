import { z } from 'zod'
import type { TicketStatus, WarrantyStatus } from './aftersales'
import type { StageColor } from './workflow'

/** The search box in the header: tenders, installed units and service tickets at once. */
export const SEARCH_MIN = 2
export const searchQuerySchema = z.object({
  q: z.string().trim().min(SEARCH_MIN, `Type at least ${SEARCH_MIN} characters`).max(100),
})

/** At most this many of each kind are listed; the rest are counted. */
export const SEARCH_LIMIT = 5

export interface SearchTender {
  id: string
  referenceNo: string
  sourceTenderId: string | null
  title: string
  buyerOrganization: string | null
  deadline: string
  stage: { label: string; color: StageColor }
}

export interface SearchAsset {
  id: string
  itemName: string
  /** The serial number that matched, or the unit's main one. */
  serial: string | null
  tender: { id: string; referenceNo: string }
  consigneeId: string
  consigneeName: string
  warrantyStatus: WarrantyStatus
}

export interface SearchTicket {
  id: string
  number: number
  title: string
  status: TicketStatus
  customerName: string | null
}

export interface SearchGroup<T> {
  items: T[]
  /** All matches, including the ones not listed. */
  total: number
}

/** Groups the person may not see are left out (null), not just empty. */
export interface SearchResults {
  q: string
  tenders: SearchGroup<SearchTender> | null
  assets: SearchGroup<SearchAsset> | null
  tickets: SearchGroup<SearchTicket> | null
}
