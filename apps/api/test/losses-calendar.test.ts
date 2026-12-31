import request from 'supertest'
import { beforeEach, describe, expect, it } from 'vitest'
import type { CalendarResult, ReportSummary, StageSummary, TenderDetail } from '@tdm/shared'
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
  today,
  workbook,
} from './tender-helpers'

const ACME = hostOf('acme')

let adminToken: string
let stages: Record<string, StageSummary>
let ids: Record<string, string>

const call = (method: 'get' | 'post' | 'put', path: string, token = adminToken) =>
  request(app)[method](`/api${path}`).set('Host', ACME).set(bearer(token))

async function setup(rows = ['PWD/1', 'PWD/2', 'PWD/3']) {
  await resetDb()
  await createOwner()
  adminToken = (await setupClient(await loginOwner(), await createPlan(), 'acme')).adminToken
  await allowAnyMove('acme')
  await importFile(
    ACME,
    adminToken,
    await workbook({
      S: rows.map((ref, i) => t247Row(ref, { Deadline: indian(inDays(5 + i)) })),
    }),
  )
  ids = Object.fromEntries(
    (await listAll(ACME, adminToken)).items.map((t) => [t.referenceNo, t.id]),
  )
  stages = await stagesOf(ACME, adminToken)
}

describe('why bids were lost', () => {
  beforeEach(() => setup())

  it('asks for the reason when a tender is lost, and keeps the winner and prices', async () => {
    const lost = stages.lost!.id
    const noReason = await call('post', `/tenders/${ids['PWD/1']}/move`).send({
      stageId: lost,
      comment: 'L2 by a small margin',
    })
    expect(noReason.status).toBe(400)
    expect(noReason.body.error.details).toEqual([
      { field: 'lossReason', message: 'Choose why the bid was lost' },
    ])

    const moved = await call('post', `/tenders/${ids['PWD/1']}/move`).send({
      stageId: lost,
      comment: 'L2 by a small margin',
      lossReason: 'price',
      winnerName: 'Sharma Traders',
      winningAmount: 900000,
      ourBidAmount: 990000,
    })
    expect(moved.status).toBe(200)
    expect(moved.body).toMatchObject({
      lossReason: 'price',
      winnerName: 'Sharma Traders',
      winningAmount: 900000,
      ourBidAmount: 990000,
    })

    // The winner is often published later: it can be changed on the tender.
    const later = await call('put', `/tenders/${ids['PWD/1']}/loss`).send({
      lossReason: 'technical',
      winnerName: '  Gupta Systems ',
      winningAmount: null,
    })
    expect(later.status).toBe(200)
    expect(later.body as TenderDetail).toMatchObject({
      lossReason: 'technical',
      winnerName: 'Gupta Systems',
      winningAmount: null,
      ourBidAmount: null,
    })

    // Only on a lost tender.
    const notLost = await call('put', `/tenders/${ids['PWD/2']}/loss`).send({ lossReason: 'price' })
    expect(notLost.status).toBe(400)
    expect(notLost.body.error.code).toBe('NOT_LOST')

    expect((await call('get', '/tenders/competitors')).body).toEqual(['Gupta Systems'])

    const history = await call('get', '/history?q=PWD%2F1')
    const entry = history.body.items.find((i: { text: string }) => i.text.includes('was lost'))
    expect(entry).toMatchObject({
      text: 'updated why PWD/1 was lost',
      note: 'Technically not qualified · Won by Gupta Systems',
      link: `/tenders/${ids['PWD/1']}`,
    })
  })

  it('needs one reason for a bulk move to lost and saves it on each tender', async () => {
    const body = {
      action: 'move',
      ids: [ids['PWD/1'], ids['PWD/2']],
      stageId: stages.lost!.id,
      comment: 'Results out',
    }
    expect((await call('post', '/tenders/bulk').send(body)).status).toBe(400)
    const res = await call('post', '/tenders/bulk').send({ ...body, lossReason: 'cancelled' })
    expect(res.body).toEqual({ updated: 2, unchanged: 0 })
    const detail = await call('get', `/tenders/${ids['PWD/2']}`)
    expect(detail.body).toMatchObject({ lossReason: 'cancelled', winnerName: null })
  })

  it('shows the reasons and the companies that win against us in the report', async () => {
    const lose = (ref: string, extra: object) =>
      call('post', `/tenders/${ids[ref]}/move`).send({
        stageId: stages.lost!.id,
        comment: 'Lost',
        ...extra,
      })
    await lose('PWD/1', {
      lossReason: 'price',
      winnerName: 'Sharma Traders',
      winningAmount: 100000,
      ourBidAmount: 110000,
    })
    await lose('PWD/2', {
      lossReason: 'price',
      winnerName: 'SHARMA TRADERS',
      winningAmount: 200000,
      ourBidAmount: 220000,
    })
    await lose('PWD/3', { lossReason: 'documents' })

    const range = `from=${inDays(-30)}&to=${today()}`
    const summary = (await call('get', `/reports/summary?${range}`)).body as ReportSummary
    expect(summary.losses.total).toBe(3)
    expect(summary.losses.byReason.map((r) => [r.reason, r.count])).toEqual([
      ['price', 2],
      ['documents', 1],
    ])
    expect(summary.losses.competitors).toEqual([
      { name: 'Sharma Traders', wins: 2, value: 300000, priceGap: expect.closeTo(0.1, 5) },
    ])
    expect(summary.losses.winnerUnknown).toBe(1)

    // A reopened tender is no longer counted as lost.
    await call('post', `/tenders/${ids['PWD/3']}/move`).send({ stageId: stages.submitted!.id })
    const after = (await call('get', `/reports/summary?${range}`)).body as ReportSummary
    expect(after.losses.total).toBe(2)
  })
})

describe('calendar', () => {
  beforeEach(() => setup(['PWD/1', 'PWD/2', 'PWD/3']))

  const range = () => `from=${today()}&to=${inDays(40)}`

  it('shows bid deadlines to the people who may see the tenders', async () => {
    const agent = await addUser(ACME, adminToken, 'agent', 'agent@acme.test')
    await call('post', `/tenders/${ids['PWD/1']}/assign`).send({ agentId: agent.id })
    await call('post', `/tenders/${ids['PWD/1']}/move`).send({
      stageId: stages['in-progress']!.id,
    })

    const usual = (await call('get', `/calendar?${range()}`)).body as CalendarResult
    expect(usual.events.map((e) => e.title)).toEqual(['PWD/1']) // new tenders only when asked
    const admin = (await call('get', `/calendar?${range()}&kinds=deadline,new_deadline`))
      .body as CalendarResult
    expect(admin.kinds).toEqual(['deadline', 'new_deadline', 'visit', 'warranty'])
    expect(admin.events.map((e) => [e.title, e.kind, e.date, e.person])).toEqual([
      ['PWD/1', 'deadline', inDays(5), 'agent'],
      ['PWD/2', 'new_deadline', inDays(6), null],
      ['PWD/3', 'new_deadline', inDays(7), null],
    ])
    expect(admin.events[0]).toMatchObject({
      link: `/tenders/${ids['PWD/1']}`,
      stage: { label: 'In progress' },
    })

    const onlyBids = await call('get', `/calendar?${range()}&kinds=deadline`)
    expect(onlyBids.body.events.map((e: { title: string }) => e.title)).toEqual(['PWD/1'])

    // The agent sees only their own tender, and no new ones.
    const mine = (await call('get', `/calendar?${range()}`, agent.token)).body as CalendarResult
    expect(mine.kinds).toEqual(['deadline', 'visit'])
    expect(mine.events.map((e) => e.title)).toEqual(['PWD/1'])
  })

  it("shows an engineer's visits and the day warranties end", async () => {
    const engineer = await addUser(ACME, adminToken, 'engineer', 'eng@acme.test')
    await call('post', `/tenders/${ids['PWD/1']}/move`).send({
      stageId: stages.won!.id,
      awardAmount: 500000,
    })
    const installed = inDays(-355) // a 12-month warranty ends in 10 days (or so)
    const saved = await call('put', `/tenders/${ids['PWD/1']}/installation-report`).send({
      poNumber: 'PO-1',
      reportDate: today(),
      customerName: 'District Hospital',
      consignees: [
        {
          name: 'Stores Officer',
          engineerId: engineer.id,
          callAlignedDate: inDays(3),
          items: [
            {
              itemName: 'Desktop',
              warrantyMonths: 12,
              units: [
                { serialNumber: 'A1', installStatus: 'installed', installedOn: installed },
                { serialNumber: 'A2', installStatus: 'installed', installedOn: installed },
              ],
            },
          ],
        },
      ],
    })
    expect(saved.status).toBe(200)

    const ends = addMonths(installed, 12)
    const admin = (await call('get', `/calendar?${range()}&kinds=visit,warranty`))
      .body as CalendarResult
    expect(admin.events.map((e) => [e.kind, e.date, e.subtitle, e.person, e.count])).toEqual(
      [
        ['visit', inDays(3), 'Stores Officer', 'eng', null],
        ['warranty', ends, 'District Hospital', null, 2],
      ].sort((a, b) => String(a[1]).localeCompare(String(b[1]))),
    )

    // The engineer sees their own visit.
    const own = (await call('get', `/calendar?${range()}`, engineer.token)).body as CalendarResult
    expect(own.events.filter((e) => e.kind === 'visit').map((e) => e.title)).toEqual(['PWD/1'])
  })

  it('refuses a period that is too long', async () => {
    const res = await call('get', `/calendar?from=${today()}&to=${inDays(200)}`)
    expect(res.status).toBe(400)
  })
})

function addMonths(iso: string, months: number): string {
  const d = new Date(`${iso}T00:00:00Z`)
  d.setUTCMonth(d.getUTCMonth() + months)
  return d.toISOString().slice(0, 10)
}
