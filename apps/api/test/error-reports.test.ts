import express from 'express'
import request from 'supertest'
import { beforeEach, describe, expect, it } from 'vitest'
import type { ErrorReportDetail, ErrorReportList } from '@tdm/shared'
import { db } from '../src/db/client'
import { errorReports } from '../src/db/schema'
import { reportError, resetAlertLimit, routePattern } from '../src/lib/error-reports'
import { testOutbox } from '../src/lib/mailer'
import { errorHandler } from '../src/middleware/errors'
import { enqueue, registerJob } from '../src/modules/jobs/queue'
import {
  app,
  bearer,
  createOwner,
  drainJobs,
  loginOwner,
  OWNER_EMAIL,
  OWNER_HOST,
  resetDb,
} from './helpers'

registerJob('test.always_fails', async () => {
  throw new Error('Printer 42 is on fire')
})

/** A tiny app whose only route breaks, behind the real error handler. */
const broken = express()
broken.get('/api/tenders/:id', () => {
  throw new TypeError('Cannot read properties of undefined')
})
broken.use(errorHandler)

const alerts = () => testOutbox.filter((m) => m.subject.includes('Server error'))
const settle = () => new Promise((r) => setTimeout(r, 150))

describe('server error alerts', () => {
  beforeEach(async () => {
    await resetDb()
    await createOwner()
    resetAlertLimit()
  })

  it('records a failed request once, counts repeats and emails the owners once', async () => {
    for (const id of [
      '1b2c3d4e-0000-4000-8000-000000000001',
      '1b2c3d4e-0000-4000-8000-000000000002',
    ]) {
      const res = await request(broken).get(`/api/tenders/${id}?q=secret`)
      expect(res.status).toBe(500)
      expect(res.body.error.code).toBe('INTERNAL_ERROR')
      await settle()
    }
    const rows = await db.select().from(errorReports)
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({
      source: 'request',
      whereLabel: 'GET /api/tenders/:id',
      name: 'TypeError',
      count: 2,
    })
    // The query string is never kept.
    expect(JSON.stringify(rows[0]!.context)).not.toContain('secret')

    await drainJobs()
    expect(alerts()).toHaveLength(1)
    expect(alerts()[0]).toMatchObject({ to: OWNER_EMAIL })
    expect(alerts()[0]!.text).toContain('GET /api/tenders/:id')
    expect(alerts()[0]!.text).toContain(`/errors/${rows[0]!.id}`)
  })

  it('emails again when an error marked fixed comes back', async () => {
    await reportError(new Error('Disk full'), 'scheduler', { where: 'Deadline sweep' })
    await drainJobs()
    expect(alerts()).toHaveLength(1)

    const token = await loginOwner()
    const [row] = await db.select().from(errorReports)
    const fixed = await request(app)
      .post(`/api/owner/errors/${row!.id}/resolve`)
      .set('Host', OWNER_HOST)
      .set(bearer(token))
      .send({})
    expect(fixed.status).toBe(200)
    expect((fixed.body as ErrorReportDetail).resolvedAt).not.toBeNull()

    // Still fixed: nothing in the open list.
    const open = await request(app)
      .get('/api/owner/errors')
      .set('Host', OWNER_HOST)
      .set(bearer(token))
    expect((open.body as ErrorReportList).items).toHaveLength(0)

    await reportError(new Error('Disk full'), 'scheduler', { where: 'Deadline sweep' })
    await drainJobs()
    expect(alerts()).toHaveLength(2)
    expect(alerts()[1]!.text).toContain('marked as fixed has happened again')
    const [again] = await db.select().from(errorReports)
    expect(again).toMatchObject({ count: 2, resolvedAt: null })
  })

  it('records a job that fails for the last time, but never emails about failing emails', async () => {
    await enqueue(db, 'test.always_fails', {}, { maxAttempts: 1 })
    await drainJobs()
    // What the queue reports when sending an email fails for the last time.
    await reportError(new Error('SMTP refused'), 'job', {
      where: 'Background job: email.send',
      jobType: 'email.send',
    })
    await drainJobs()

    const rows = await db.select().from(errorReports)
    const job = rows.find((r) => r.whereLabel === 'Background job: test.always_fails')
    expect(job).toMatchObject({ source: 'job', message: 'Printer 42 is on fire' })
    expect(job!.alertedAt).not.toBeNull()
    expect(rows.find((r) => r.message === 'SMTP refused')!.alertedAt).toBeNull()
    expect(alerts()).toHaveLength(1)
    expect(alerts()[0]!.text).toContain('test.always_fails')
  })

  it('stops emailing after 20 alerts in an hour', async () => {
    for (let i = 0; i < 25; i++) {
      await reportError(new Error(`Problem kind ${String.fromCharCode(97 + i)}`), 'scheduler', {
        where: 'Somewhere',
      })
    }
    await drainJobs()
    expect(await db.select().from(errorReports)).toHaveLength(25)
    expect(alerts()).toHaveLength(20)
  })

  it('lists, shows and reopens errors in the owner panel only', async () => {
    await reportError(new Error('Boom'), 'process', { where: 'Unhandled promise rejection' })
    const token = await loginOwner()
    const list = await request(app)
      .get('/api/owner/errors')
      .set('Host', OWNER_HOST)
      .set(bearer(token))
    expect(list.status).toBe(200)
    const body = list.body as ErrorReportList
    expect(body).toMatchObject({ total: 1, openCount: 1, page: 1 })
    expect(body.items[0]).toMatchObject({ message: 'Boom', where: 'Unhandled promise rejection' })

    const id = body.items[0]!.id
    const detail = await request(app)
      .get(`/api/owner/errors/${id}`)
      .set('Host', OWNER_HOST)
      .set(bearer(token))
    expect((detail.body as ErrorReportDetail).stack).toContain('Boom')

    await request(app)
      .post(`/api/owner/errors/${id}/resolve`)
      .set('Host', OWNER_HOST)
      .set(bearer(token))
      .send({ resolved: true })
    const resolved = await request(app)
      .get('/api/owner/errors?status=resolved')
      .set('Host', OWNER_HOST)
      .set(bearer(token))
    expect((resolved.body as ErrorReportList).items).toHaveLength(1)
    const reopened = await request(app)
      .post(`/api/owner/errors/${id}/resolve`)
      .set('Host', OWNER_HOST)
      .set(bearer(token))
      .send({ resolved: false })
    expect((reopened.body as ErrorReportDetail).resolvedAt).toBeNull()

    // Without signing in to the owner panel: refused.
    const anon = await request(app).get('/api/owner/errors').set('Host', OWNER_HOST)
    expect(anon.status).toBe(401)
  })

  it('turns ids and numbers in a path into :id', () => {
    expect(routePattern('/api/tenders/1b2c3d4e-0000-4000-8000-000000000001/files/7?x=1')).toBe(
      '/api/tenders/:id/files/:id',
    )
  })
})
