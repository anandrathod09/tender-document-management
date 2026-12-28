import { eq } from 'drizzle-orm'
import request from 'supertest'
import { beforeEach, describe, expect, it } from 'vitest'
import { db } from '../src/db/client'
import { jobs, organizations } from '../src/db/schema'
import { addDays } from '../src/lib/dates'
import { testOutbox } from '../src/lib/mailer'
import {
  buildWeeklySummary,
  queueWeeklySummaries,
  sendWeeklySummary,
} from '../src/modules/summary/weekly'
import {
  allowAnyMove,
  app,
  bearer,
  createOwner,
  createPlan,
  drainJobs,
  hostOf,
  loginOwner,
  resetDb,
  setupClient,
} from './helpers'
import { addUser, importFile, listAll, stagesOf, t247Row, today, workbook } from './tender-helpers'

const ACME = hostOf('acme')

/** The Monday after today, so everything done in the test falls in "last week". */
function nextMonday(): string {
  const d = new Date(`${today()}T00:00:00Z`)
  const ahead = (8 - d.getUTCDay()) % 7 || 7
  return addDays(today(), ahead)
}
const indian = (iso: string) => iso.split('-').reverse().join('-')

describe('weekly summary email', () => {
  let adminToken: string
  let orgId: string
  let weekStart: string
  let agent: { id: string; token: string }

  const mails = async () => {
    await drainJobs()
    const out = [...testOutbox]
    testOutbox.length = 0
    return out
  }

  beforeEach(async () => {
    await resetDb()
    await createOwner()
    const client = await setupClient(await loginOwner(), await createPlan(), 'acme')
    adminToken = client.adminToken
    await allowAnyMove('acme')
    orgId = (await db.select().from(organizations).where(eq(organizations.slug, 'acme')))[0]!.id
    weekStart = nextMonday()
    agent = await addUser(ACME, adminToken, 'agent', 'agent@acme.test')
    await mails()
  })

  it('sums up last week and lists the bids due this week, for admins only', async () => {
    await importFile(
      ACME,
      adminToken,
      await workbook({
        S: [
          t247Row('PWD/1', { Deadline: indian(addDays(weekStart, 1)) }),
          t247Row('PWD/2', { Deadline: indian(addDays(weekStart, 3)) }),
          t247Row('PWD/3', { Deadline: indian(addDays(weekStart, 20)) }),
        ],
      }),
    )
    const ids = Object.fromEntries(
      (await listAll(ACME, adminToken)).items.map((t) => [t.referenceNo, t.id]),
    )
    const stages = await stagesOf(ACME, adminToken)
    const call = (path: string, body: object) =>
      request(app).post(`/api/tenders/${path}`).set('Host', ACME).set(bearer(adminToken)).send(body)
    for (const ref of ['PWD/1', 'PWD/3']) {
      expect((await call(`${ids[ref]}/assign`, { agentId: agent.id })).status).toBe(200)
    }
    const moves = [
      { stageId: stages.submitted!.id },
      { stageId: stages.won!.id, awardAmount: 100000, awardNumber: 'PO-1' },
    ]
    for (const body of moves) {
      expect((await call(`${ids['PWD/3']}/move`, body)).status).toBe(200)
    }

    const s = await buildWeeklySummary(orgId, 'Asia/Kolkata', weekStart)
    expect(s.lastWeek).toEqual({ newTenders: 3, submitted: 1, won: 1, lost: 0, missedDeadline: 0 })
    expect(s.dueThisWeek.total).toBe(2)
    expect(s.dueThisWeek.items.map((t) => [t.referenceNo, t.agent])).toEqual([
      ['PWD/1', 'agent'],
      ['PWD/2', null],
    ])
    expect(s.notPickedUp).toBe(1)
    expect(s.agents).toEqual([{ name: 'agent', inHand: 1, submittedLastWeek: 1 }])

    await mails()
    expect(await sendWeeklySummary(orgId, weekStart)).toBe(1)
    const [mail, ...rest] = await mails()
    expect(rest).toEqual([]) // the agent does not get it
    expect(mail).toMatchObject({
      to: 'admin@acme.test',
      subject: 'Weekly summary: 2 bids due this week, 1 won last week',
    })
    expect(mail!.text).toContain('PWD/1')
    expect(mail!.html).toContain('Not picked up:')

    // Turned off in My Email Notifications: no email.
    await request(app)
      .patch('/api/account/email-preferences')
      .set('Host', ACME)
      .set(bearer(adminToken))
      .send({ weekly_summary: false })
    expect(await sendWeeklySummary(orgId, weekStart)).toBe(0)
  })

  it('sends nothing when nothing happened and nothing is due', async () => {
    expect(await sendWeeklySummary(orgId, weekStart)).toBe(0)
    expect(await mails()).toEqual([])
  })

  it('is queued once, on Monday from 8 in the morning in the client time zone', async () => {
    const sendJobs = async () =>
      (await db.select().from(jobs)).filter((j) => j.type === 'summary.weekly.send')
    // 4 Jan 2027 is a Monday. 07:00 in India is 01:30 UTC.
    expect(await queueWeeklySummaries(new Date('2027-01-04T01:30:00Z'))).toBe(0)
    expect(await queueWeeklySummaries(new Date('2027-01-03T05:00:00Z'))).toBe(0) // Sunday
    await queueWeeklySummaries(new Date('2027-01-04T03:30:00Z')) // 09:00
    await queueWeeklySummaries(new Date('2027-01-04T06:30:00Z')) // 12:00, same week
    const queued = await sendJobs()
    expect(queued).toHaveLength(1)
    expect(queued[0]!.payload).toEqual({ orgId, weekStart: '2027-01-04' })
  })
})
