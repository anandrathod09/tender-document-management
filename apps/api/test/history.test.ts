import request from 'supertest'
import { beforeEach, describe, expect, it } from 'vitest'
import type { HistoryEntry, HistoryList, StageSummary } from '@tdm/shared'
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
import { addUser, importFile, listAll, stagesOf, t247Row, today, workbook } from './tender-helpers'

const ACME = hostOf('acme')
const OTHER = hostOf('other')

describe('history page', () => {
  let adminToken: string
  let otherToken: string
  let ids: Record<string, string>
  let stages: Record<string, StageSummary>
  let agent: { id: string; token: string }

  const history = async (query: Record<string, string | number> = {}, token = adminToken) =>
    request(app).get('/api/history').query(query).set('Host', ACME).set(bearer(token))
  const items = async (query: Record<string, string | number> = {}) =>
    ((await history(query)).body as HistoryList).items
  const line = (e: HistoryEntry) => `${e.actor.name} ${e.text}`

  beforeEach(async () => {
    await resetDb()
    await createOwner()
    const owner = await loginOwner()
    const planId = await createPlan()
    adminToken = (await setupClient(owner, planId, 'acme')).adminToken
    otherToken = (await setupClient(owner, planId, 'other')).adminToken
    await allowAnyMove('acme')
    await importFile(
      ACME,
      adminToken,
      await workbook({ S: [t247Row('PWD/NSK/7'), t247Row('ZP/PUNE/3')] }),
    )
    ids = Object.fromEntries(
      (await listAll(ACME, adminToken)).items.map((t) => [t.referenceNo, t.id]),
    )
    stages = await stagesOf(ACME, adminToken)
    agent = await addUser(ACME, adminToken, 'agent', 'ravi@acme.test')

    const send = (path: string, body: object) =>
      request(app).post(path).set('Host', ACME).set(bearer(adminToken)).send(body)
    expect(
      (await send(`/api/tenders/${ids['PWD/NSK/7']}/assign`, { agentId: agent.id })).status,
    ).toBe(200)
    expect(
      (
        await send(`/api/tenders/${ids['PWD/NSK/7']}/move`, {
          stageId: stages.won!.id,
          awardAmount: 100000,
          awardNumber: 'PO-1',
          comment: 'Lowest bid',
        })
      ).status,
    ).toBe(200)
    expect(
      (await send('/api/tickets', { title: 'Screen flickers', description: 'Since Monday' }))
        .status,
    ).toBe(201)

    // Something in another workspace that must never show up here.
    await addUser(OTHER, otherToken, 'agent', 'secret@other.test')
  })

  it('tells who did what in plain sentences, newest first', async () => {
    const res = await history()
    expect(res.status).toBe(200)
    const list = res.body as HistoryList
    const lines = list.items.map(line)
    const admin = list.items.find((e) => e.action === 'tender.assigned')!.actor.name

    expect(lines).toContain(`${admin} assigned PWD/NSK/7 to ravi`)
    expect(lines).toContain(`${admin} created TKT-0001`)
    expect(lines).toContain(`${admin} invited ravi`)
    expect(lines).toContain('ravi accepted the invitation and joined')
    expect(lines.some((l) => l.startsWith(`${admin} imported “tenders.xlsx”: 2 new tenders`))).toBe(
      true,
    )

    const moved = list.items.find((e) => e.action === 'tender.moved' && e.text.includes('to Won'))!
    expect(moved).toMatchObject({ note: 'Lowest bid', link: `/tenders/${ids['PWD/NSK/7']}` })

    // Newest first.
    const times = list.items.map((e) => e.at)
    expect([...times].sort().reverse()).toEqual(times)
    // Nothing from the other workspace.
    expect(JSON.stringify(list)).not.toContain('secret@other.test')
  })

  it('filters by kind, person, day and search words, with paging', async () => {
    const tickets = await items({ category: 'tickets' })
    expect(tickets.map((e) => e.text)).toEqual(['created TKT-0001'])
    expect(tickets[0]!.link).toMatch(/^\/tickets\//)

    const users = await items({ category: 'users' })
    expect(users.length).toBeGreaterThan(0)
    expect(users.every((e) => e.category === 'users')).toBe(true)

    const byAgent = await items({ userId: agent.id })
    expect(byAgent.length).toBeGreaterThan(0)
    expect(byAgent.every((e) => e.actor.id === agent.id)).toBe(true)

    const found = await items({ q: 'pwd/nsk' })
    expect(found.length).toBeGreaterThanOrEqual(2)
    expect(found.every((e) => e.text.includes('PWD/NSK/7'))).toBe(true)
    expect((await items({ q: 'tkt-1' })).map((e) => e.text)).toEqual(['created TKT-0001'])

    expect(await items({ from: '2000-01-01', to: '2000-01-02' })).toEqual([])
    expect((await items({ from: today(), to: today() })).length).toBeGreaterThan(0)

    const page1 = (await history({ pageSize: 2 })).body as HistoryList
    const page2 = (await history({ pageSize: 2, page: 2 })).body as HistoryList
    expect(page1.items).toHaveLength(2)
    expect(page1.total).toBeGreaterThan(4)
    expect(page2.items[0]!.id).not.toBe(page1.items[0]!.id)
  })

  it('is only for people who manage settings', async () => {
    expect((await history({}, agent.token)).status).toBe(403)
    expect((await history({ from: 'yesterday' })).status).toBe(400)
  })
})
