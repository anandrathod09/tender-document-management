import http from 'node:http'
import type { AddressInfo } from 'node:net'
import request from 'supertest'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import type { NotificationList } from '@tdm/shared'
import { openStreams } from '../src/modules/notifications/live'
import {
  app,
  bearer,
  createOwner,
  createPlan,
  hostOf,
  loginOwner,
  resetDb,
  setupClient,
} from './helpers'
import { addUser, importFile, listAll, t247Row, workbook } from './tender-helpers'

const ACME = hostOf('acme')

/** Opens the live stream like a browser would and collects the event names it sends. */
function openStream(port: number, token?: string) {
  const events: string[] = []
  let status = 0
  let req: http.ClientRequest
  const ready = new Promise<void>((resolve, reject) => {
    req = http.get(
      {
        port,
        path: '/api/notifications/stream',
        headers: { Host: ACME, ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      },
      (res) => {
        status = res.statusCode ?? 0
        res.setEncoding('utf8')
        res.on('data', (chunk: string) => {
          for (const m of chunk.matchAll(/^event: (\w+)$/gm)) events.push(m[1]!)
          if (events.includes('ready')) resolve()
        })
        res.on('end', () => resolve())
      },
    )
    req.on('error', reject)
  })
  return {
    events,
    ready,
    status: () => status,
    close: () => req.destroy(),
    /** Waits until the stream has sent `name` at least `times` times. */
    async waitFor(name: string, times = 1, ms = 4000) {
      const until = Date.now() + ms
      while (events.filter((e) => e === name).length < times) {
        if (Date.now() > until) throw new Error(`no "${name}" after ${ms} ms: ${events.join(',')}`)
        await new Promise((r) => setTimeout(r, 50))
      }
    },
  }
}

describe('live notifications', () => {
  let server: http.Server
  let port: number
  let adminToken: string
  let agent: { id: string; token: string }
  let ids: string[]

  beforeAll(async () => {
    server = app.listen(0)
    await new Promise((r) => server.once('listening', r))
    port = (server.address() as AddressInfo).port
  })
  afterAll(() => new Promise((r) => server.close(r)))

  beforeEach(async () => {
    await resetDb()
    await createOwner()
    adminToken = (await setupClient(await loginOwner(), await createPlan(), 'acme')).adminToken
    await importFile(
      ACME,
      adminToken,
      await workbook({ S: [t247Row('A/1'), t247Row('A/2'), t247Row('A/3')] }),
    )
    ids = (await listAll(ACME, adminToken)).items.map((t) => t.id)
    agent = await addUser(ACME, adminToken, 'agent', 'agent@acme.test')
  })

  const assign = (id: string) =>
    request(app)
      .post(`/api/tenders/${id}/assign`)
      .set('Host', ACME)
      .set(bearer(adminToken))
      .send({ agentId: agent.id })

  it('tells the person at once when a notice arrives or is read, and only them', async () => {
    const mine = openStream(port, agent.token)
    const admins = openStream(port, adminToken)
    await Promise.all([mine.ready, admins.ready])
    expect(mine.status()).toBe(200)
    expect(openStreams(agent.id)).toBe(1)

    await assign(ids[0]!)
    await mine.waitFor('changed')
    const list = await request(app)
      .get('/api/notifications')
      .set('Host', ACME)
      .set(bearer(agent.token))
    expect(list.body.unread).toBe(1)

    // Reading it in one tab updates the others.
    const before = mine.events.filter((e) => e === 'changed').length
    await request(app)
      .post('/api/notifications/read')
      .set('Host', ACME)
      .set(bearer(agent.token))
      .send({ ids: 'all' })
    await mine.waitFor('changed', before + 1)
    // The admin's stream heard nothing about the agent's notices.
    expect(admins.events.filter((e) => e === 'changed')).toHaveLength(0)

    mine.close()
    admins.close()
    await new Promise((r) => setTimeout(r, 100))
    expect(openStreams(agent.id)).toBe(0)
  })

  it('needs a sign-in', async () => {
    const s = openStream(port)
    await s.ready.catch(() => undefined)
    expect(s.status()).toBe(401)
  })

  it('pages through every notice and can show only the unread ones', async () => {
    for (const id of ids) await assign(id)
    const get = async (query: Record<string, string>) =>
      (
        await request(app)
          .get('/api/notifications')
          .query(query)
          .set('Host', ACME)
          .set(bearer(agent.token))
      ).body as NotificationList
    const first = await get({ pageSize: '2' })
    expect(first).toMatchObject({ total: 3, unread: 3, page: 1, pageSize: 2 })
    expect(first.items).toHaveLength(2)
    const second = await get({ pageSize: '2', page: '2' })
    expect(second.items).toHaveLength(1)
    expect(new Set([...first.items, ...second.items].map((n) => n.id)).size).toBe(3)

    await request(app)
      .post('/api/notifications/read')
      .set('Host', ACME)
      .set(bearer(agent.token))
      .send({ ids: [first.items[0]!.id] })
    const unread = await get({ unread: '1' })
    expect(unread).toMatchObject({ total: 2, unread: 2 })
    expect(unread.items.every((n) => !n.read)).toBe(true)
    // The bell (no paging asked) gets the latest 30.
    expect((await get({})).pageSize).toBe(30)
  })
})
