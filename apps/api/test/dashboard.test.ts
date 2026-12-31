import request from 'supertest'
import { beforeEach, describe, expect, it } from 'vitest'
import type {
  AgentDashboard,
  EngineerDashboard,
  OverviewDashboard,
  StageSummary,
} from '@tdm/shared'
import { makeClock } from '../src/modules/dashboard/facts'
import {
  allowAnyMove,
  app,
  bearer,
  createOwner,
  createPlan,
  hostOf,
  loginOwner,
  resetDb,
  setupClient,
} from './helpers'
import {
  addUser,
  importFile,
  inDays,
  indian,
  listAll,
  stagesOf,
  t247Row,
  workbook,
} from './tender-helpers'

const ACME = hostOf('acme')

describe('role dashboards', () => {
  let adminToken: string
  let agentA: { id: string; token: string }
  let agentB: { id: string; token: string }
  let engineer: { id: string; token: string }
  let viewer: { id: string; token: string }
  let ids: Record<string, string>
  let stages: Record<string, StageSummary>

  const get = <T>(path: string, token: string) =>
    request(app)
      .get(`/api/dashboard/${path}`)
      .set('Host', ACME)
      .set(bearer(token)) as unknown as Promise<{
      status: number
      body: T
    }>
  const post = (path: string, body: object) =>
    request(app).post(`/api/tenders/${path}`).set('Host', ACME).set(bearer(adminToken)).send(body)
  const move = (ref: string, key: string, extra: object = {}) =>
    post(`${ids[ref]}/move`, { stageId: stages[key]!.id, comment: 'Done', ...extra })

  beforeEach(async () => {
    await resetDb()
    await createOwner()
    const client = await setupClient(await loginOwner(), await createPlan(), 'acme')
    adminToken = client.adminToken
    await allowAnyMove('acme')
    agentA = await addUser(ACME, adminToken, 'agent', 'a@acme.test')
    agentB = await addUser(ACME, adminToken, 'agent', 'b@acme.test')
    engineer = await addUser(ACME, adminToken, 'engineer', 'eng@acme.test')
    viewer = await addUser(ACME, adminToken, 'viewer', 'view@acme.test')

    await importFile(
      ACME,
      adminToken,
      await workbook({
        S: [
          t247Row('PWD/1', { Organization: 'Collector Office' }),
          t247Row('PWD/2', { 'ESTIMATED COST': '60,00,000' }),
          t247Row('PWD/3', { Deadline: indian(inDays(2)) }),
          t247Row('PWD/4'),
          t247Row('PWD/5'),
        ],
      }),
    )
    ids = Object.fromEntries(
      (await listAll(ACME, adminToken)).items.map((t) => [t.referenceNo, t.id]),
    )
    stages = await stagesOf(ACME, adminToken)

    for (const ref of ['PWD/1', 'PWD/2', 'PWD/3']) {
      expect((await post(`${ids[ref]}/assign`, { agentId: agentA.id })).status).toBe(200)
    }
    await post(`${ids['PWD/4']}/assign`, { agentId: agentB.id })

    expect((await move('PWD/1', 'submitted')).status).toBe(200)
    expect((await move('PWD/1', 'won', { awardAmount: 50000, awardNumber: 'PO-1' })).status).toBe(
      200,
    )
    await move('PWD/2', 'submitted')
    expect((await move('PWD/2', 'lost', { lossReason: 'price' })).status).toBe(200)
    await move('PWD/4', 'submitted')
  })

  it('gives admins and viewers the whole workspace', async () => {
    const res = await get<OverviewDashboard>('overview', adminToken)
    expect(res.status).toBe(200)
    const d = res.body

    expect(d.performance).toMatchObject({
      assigned: 4,
      agentCount: 2,
      submitted: 3,
      awaiting: 1,
      won: 1,
      lost: 1,
      notBidded: 0,
      winRate: 0.5,
    })
    expect(d.week.submitted.thisWeek).toBe(3)
    expect(d.week.won.thisWeek).toBe(1)
    expect(d.week.added.thisWeek).toBe(5)
    expect(d.performance.monthly.at(-1)).toMatchObject({ submitted: 3, won: 1, lost: 1, added: 5 })

    expect(d.attention).toMatchObject({
      due3: 1,
      unassigned: 1,
      wonNoEngineer: 1,
      ticketsNoEngineer: 0,
      missedThisWeek: 0,
    })
    expect(d.attention.reviews.map((r) => r.count)).toEqual([0, 0])
    expect(d.attention.watchlist).toMatchObject({ count: 0 })
    expect(d.nextDeadlines.map((t) => t.referenceNo)).toEqual(['PWD/3'])

    const a = d.agents.find((x) => x.id === agentA.id)!
    expect(a).toMatchObject({ assigned: 3, open: 1, submitted: 2, won: 1, lost: 1, badge: 'best' })
    expect(d.agents.find((x) => x.id === agentB.id)).toMatchObject({ assigned: 1, awaiting: 1 })
    // Fewest open bids first: who can take the next tender.
    expect(d.capacity.map((x) => [x.name, x.open])).toEqual([
      ['b', 0],
      ['a', 1],
    ])
    expect(d.engineers.map((e) => e.name)).toEqual(['eng'])

    expect(d.money).toMatchObject({
      wonTotal: 50000,
      wonCount: 1,
      lostValue: 6000000,
      awaitingCount: 1,
      awaitingValue: 1500000,
      openCount: 1,
    })
    expect(d.lookAt.biggestWin).toMatchObject({ referenceNo: 'PWD/1', amount: 50000 })
    expect(d.lookAt.biggestMissed).toMatchObject({ referenceNo: 'PWD/2' })
    expect(d.winRates.byOrganisation[0]).toMatchObject({ decided: 1 })
    expect(d.winRates.bySize.map((r) => r.decided)).toEqual([0, 1, 1])
    expect(d.support.tickets).toMatchObject({ open: 0 })
    expect(d.support.assets).toMatchObject({ itemsListed: 0 })

    const seen = await get<OverviewDashboard>('overview', viewer.token)
    expect(seen.status).toBe(200)
    // Viewers cannot handle tickets, so that part is left out.
    expect(seen.body.support.tickets).toBeNull()
    expect((await get('overview', agentA.token)).status).toBe(403)
    expect((await get('overview', engineer.token)).status).toBe(403)
  })

  it('gives agents only their own tenders, and their place among the agents', async () => {
    const a = (await get<AgentDashboard>('agent', agentA.token)).body
    expect(a.performance).toMatchObject({ assigned: 3, submitted: 2, won: 1, lost: 1, open: 1 })
    expect(a.rank).toMatchObject({ won: 1, place: 1, of: 2, badge: 'best' })
    expect(a.openTenders.map((t) => t.referenceNo)).toEqual(['PWD/3'])
    expect(a.attention).toMatchObject({ due3: 1, awaiting: 0 })
    expect(a.attention.preparing.map((s) => [s.label, s.count])).toEqual([['Assigned', 1]])
    expect(a.missedList).toEqual([expect.objectContaining({ referenceNo: 'PWD/2', kind: 'lost' })])
    expect(a.months.current).toMatchObject({ submitted: 2, won: 1 })
    expect(a.money.wonTotal).toBe(50000)

    const b = (await get<AgentDashboard>('agent', agentB.token)).body
    expect(b.performance).toMatchObject({ assigned: 1, awaiting: 1, won: 0 })
    expect(b.rank).toMatchObject({ place: 2, of: 2, badge: null })
    expect(b.attention.awaiting).toBe(1)
    expect((await get('agent', engineer.token)).status).toBe(403)
  })

  it('gives engineers their own work', async () => {
    const res = await get<EngineerDashboard>('engineer', engineer.token)
    expect(res.status).toBe(200)
    expect(res.body).toMatchObject({
      sites: { total: 0, done: 0 },
      items: { total: 0, installed: 0 },
      tickets: { open: 0, solved: 0, latest: [] },
      rank: { installed: 0, place: 1, of: 1 },
    })
    expect((await get('engineer', agentA.token)).status).toBe(403)
  })
})

describe('dashboard clock', () => {
  it('starts the week on Monday and the financial year in April, in the client time zone', () => {
    // Sunday 4 January 2026, 20:00 UTC is Monday 5 January 01:30 in India.
    const c = makeClock('Asia/Kolkata', new Date('2026-01-04T20:00:00Z'))
    expect(c.today).toBe('2026-01-05')
    expect(c.weekStart.toISOString()).toBe('2026-01-04T18:30:00.000Z')
    expect(c.lastWeekStart.toISOString()).toBe('2025-12-28T18:30:00.000Z')
    expect(c.fyStartIso).toBe('2025-04-01')
    expect(c.fyMonths).toHaveLength(10)
    expect(makeClock('Asia/Kolkata', new Date('2026-04-01T00:00:00Z')).fyStartIso).toBe(
      '2026-04-01',
    )
  })
})
