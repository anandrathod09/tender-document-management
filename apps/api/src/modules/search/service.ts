import {
  assetListQuerySchema,
  PERMISSIONS,
  SEARCH_LIMIT,
  type Permission,
  ticketListQuerySchema,
  tenderListQuerySchema,
  type SearchAsset,
  type SearchResults,
  type SearchTender,
  type SearchTicket,
} from '@tdm/shared'
import type { TenantAuth } from '../../types/express'
import { allAssets, countAssets } from '../installation/assets'
import { listTenders } from '../tenders/service'
import { listTickets } from '../tickets/service'

/**
 * The header search. Each kind uses the same search and the same rules about
 * who sees what as its own list page, so a result here is always one the
 * person can open.
 */
export async function search(auth: TenantAuth, q: string): Promise<SearchResults> {
  const can = (p: Permission) => auth.permissions.has(p)
  const [tenders, assets, tickets] = await Promise.all([
    can(PERMISSIONS.TENDER_VIEW_ALL) || can(PERMISSIONS.TENDER_VIEW_ASSIGNED)
      ? searchTenders(auth, q)
      : null,
    can(PERMISSIONS.ASSET_VIEW) ? searchAssets(auth, q) : null,
    can(PERMISSIONS.TICKET_MANAGE) || can(PERMISSIONS.TICKET_OWN) ? searchTickets(auth, q) : null,
  ])
  return { q, tenders, assets, tickets }
}

const norm = (s: string | null | undefined) => (s ?? '').trim().toLowerCase()

/** Exact reference or T247 ID first, then ones that start with what was typed. */
function rank(q: string, keys: (string | null)[]): number {
  const t = norm(q)
  if (keys.some((k) => norm(k) === t)) return 0
  if (keys.some((k) => norm(k).startsWith(t))) return 1
  return 2
}

async function searchTenders(auth: TenantAuth, q: string) {
  // Latest deadline first: the tenders being worked on now come before old ones.
  const page = await listTenders(
    auth,
    tenderListQuerySchema.parse({ q, sort: '-deadline', pageSize: SEARCH_LIMIT * 4 }),
  )
  const items = page.items
    .map((t, i) => ({ t, i, r: rank(q, [t.referenceNo, t.sourceTenderId]) }))
    .sort((a, b) => a.r - b.r || a.i - b.i)
    .slice(0, SEARCH_LIMIT)
    .map(({ t }): SearchTender => ({
      id: t.id,
      referenceNo: t.referenceNo,
      sourceTenderId: t.sourceTenderId,
      title: t.title,
      buyerOrganization: t.buyerOrganization,
      deadline: t.deadline,
      stage: { label: t.stage.label, color: t.stage.color },
    }))
  return { items, total: page.total }
}

async function searchAssets(auth: TenantAuth, q: string) {
  const query = assetListQuerySchema.parse({ q })
  const [rows, total] = await Promise.all([
    allAssets(auth, query, SEARCH_LIMIT * 4),
    countAssets(auth, query),
  ])
  const t = norm(q)
  const items = rows
    .map((a, i) => {
      const serials = [a.serialNumber, a.monitorSerial, a.cpuSerial]
      return { a, i, r: rank(q, serials), serial: serials.find((s) => norm(s).includes(t)) }
    })
    .sort((x, y) => x.r - y.r || x.i - y.i)
    .slice(0, SEARCH_LIMIT)
    .map(({ a, serial }): SearchAsset => ({
      id: a.id,
      itemName: a.itemName,
      serial: serial ?? a.serialNumber ?? a.monitorSerial ?? a.cpuSerial,
      tender: { id: a.tender.id, referenceNo: a.tender.referenceNo },
      consigneeId: a.consignee.id,
      consigneeName: a.consignee.name,
      warrantyStatus: a.warrantyStatus,
    }))
  return { items, total }
}

async function searchTickets(auth: TenantAuth, q: string) {
  const page = await listTickets(auth, ticketListQuerySchema.parse({ q, pageSize: SEARCH_LIMIT }))
  return {
    items: page.items.map((t): SearchTicket => ({
      id: t.id,
      number: t.number,
      title: t.title,
      status: t.status,
      customerName: t.customerName,
    })),
    total: page.total,
  }
}
