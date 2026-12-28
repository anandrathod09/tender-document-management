import request from 'supertest'
import { beforeEach, describe, expect, it } from 'vitest'
import type { SearchResults, StageSummary } from '@tdm/shared'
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
import { addUser, importFile, listAll, stagesOf, t247Row, workbook } from './tender-helpers'

const ACME = hostOf('acme')

describe('search box in the header', () => {
  let adminToken: string
  let ids: Record<string, string>
  let stages: Record<string, StageSummary>
  let agent: { id: string; token: string }
  let engineer: { id: string; token: string }

  const find = async (q: string, token = adminToken, host = ACME) => {
    const res = await request(app)
      .get('/api/search')
      .query({ q })
      .set('Host', host)
      .set(bearer(token))
    return res
  }
  const results = async (q: string, token = adminToken) =>
    (await find(q, token)).body as SearchResults

  beforeEach(async () => {
    await resetDb()
    await createOwner()
    adminToken = (await setupClient(await loginOwner(), await createPlan(), 'acme')).adminToken
    await allowAnyMove('acme')
    await importFile(
      ACME,
      adminToken,
      await workbook({
        S: [t247Row('PWD/NSK/7'), t247Row('PWD/NSK/71'), t247Row('ZP/PUNE/3')],
      }),
    )
    ids = Object.fromEntries(
      (await listAll(ACME, adminToken)).items.map((t) => [t.referenceNo, t.id]),
    )
    stages = await stagesOf(ACME, adminToken)
    agent = await addUser(ACME, adminToken, 'agent', 'agent@acme.test')
    engineer = await addUser(ACME, adminToken, 'engineer', 'eng@acme.test')
  })

  it('finds tenders, an exact reference first', async () => {
    const r = await results('pwd/nsk/7')
    expect(r.tenders!.total).toBe(2)
    expect(r.tenders!.items.map((t) => t.referenceNo)).toEqual(['PWD/NSK/7', 'PWD/NSK/71'])
    expect(r.tenders!.items[0]).toMatchObject({
      id: ids['PWD/NSK/7'],
      stage: { label: expect.any(String) },
    })
    expect((await results('zzz-nothing')).tenders).toEqual({ items: [], total: 0 })
  })

  it('finds installed units by serial number and tickets by number or title', async () => {
    const tenderId = ids['PWD/NSK/7']!
    await request(app)
      .post(`/api/tenders/${tenderId}/move`)
      .set('Host', ACME)
      .set(bearer(adminToken))
      .send({ stageId: stages.won!.id, awardAmount: 100000, awardNumber: 'PO-1' })
    const saved = await request(app)
      .put(`/api/tenders/${tenderId}/installation-report`)
      .set('Host', ACME)
      .set(bearer(adminToken))
      .send({
        customerName: 'District Hospital',
        consignees: [
          {
            name: 'Stores Officer',
            engineerId: engineer.id,
            items: [
              {
                itemName: 'Desktop computer',
                serialType: 'split',
                warrantyMonths: 36,
                units: [{ monitorSerial: 'MON-4471', cpuSerial: 'CPU-4471' }],
              },
            ],
          },
        ],
      })
    expect(saved.status).toBe(200)
    const ticket = await request(app)
      .post('/api/tickets')
      .set('Host', ACME)
      .set(bearer(adminToken))
      .send({ title: 'Screen flickers', description: 'Since Monday', assignedTo: engineer.id })
    expect(ticket.status).toBe(201)

    const byCpu = await results('cpu-4471')
    expect(byCpu.assets!.items).toEqual([
      expect.objectContaining({
        itemName: 'Desktop computer',
        serial: 'CPU-4471',
        tender: { id: tenderId, referenceNo: 'PWD/NSK/7' },
        consigneeName: 'Stores Officer',
      }),
    ])
    expect((await results('flicker')).tickets!.items.map((t) => t.title)).toEqual([
      'Screen flickers',
    ])
    expect(
      (await results(`TKT-${String(ticket.body.number).padStart(4, '0')}`)).tickets!.total,
    ).toBe(1)
    expect((await results(String(ticket.body.number).padStart(4, '0'))).tickets!.total).toBe(1)

    // The engineer finds their own unit and ticket, and the tender they work on.
    const asEngineer = await results('4471', engineer.token)
    expect(asEngineer.assets!.total).toBe(1)
    expect((await results('flicker', engineer.token)).tickets!.total).toBe(1)
    expect(
      (await results('PWD/NSK', engineer.token)).tenders!.items.map((t) => t.referenceNo),
    ).toEqual(['PWD/NSK/7'])
  })

  it('shows each person only what they may open', async () => {
    await request(app)
      .post(`/api/tenders/${ids['PWD/NSK/71']}/assign`)
      .set('Host', ACME)
      .set(bearer(adminToken))
      .send({ agentId: agent.id })
    const r = await results('PWD', agent.token)
    expect(r.tenders!.items.map((t) => t.referenceNo)).toEqual(['PWD/NSK/71'])
    expect(r.tenders!.total).toBe(1)
    // Agents do not see installed units (by default) or service tickets at all.
    expect(r.assets).toBeNull()
    expect(r.tickets).toBeNull()
  })

  it('needs two characters and stays inside the client', async () => {
    expect((await find('p')).status).toBe(400)
    const other = await setupClient(await loginOwner(), await createPlan(), 'other')
    const res = await find('PWD', other.adminToken, hostOf('other'))
    expect(res.status).toBe(200)
    expect(res.body.tenders.total).toBe(0)
  })
})
