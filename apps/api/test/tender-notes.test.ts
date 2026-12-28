import request from 'supertest'
import { beforeEach, describe, expect, it } from 'vitest'
import { splitMentions, type TenderNote, type TenderNotes } from '@tdm/shared'
import { testOutbox } from '../src/lib/mailer'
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
import { addUser, importFile, listAll, t247Row, workbook } from './tender-helpers'

const ACME = hostOf('acme')

describe('tender notes', () => {
  let adminToken: string
  let adminId: string
  let agent: { id: string; token: string }
  let other: { id: string; token: string }
  let viewer: { id: string; token: string }
  let tenderId: string

  const notes = (token: string, id = tenderId) =>
    request(app).get(`/api/tenders/${id}/notes`).set('Host', ACME).set(bearer(token))
  const add = (token: string, body: string, mentions: string[] = []) =>
    request(app)
      .post(`/api/tenders/${tenderId}/notes`)
      .set('Host', ACME)
      .set(bearer(token))
      .send({ body, mentions })
  const bell = async (token: string) =>
    (await request(app).get('/api/notifications').set('Host', ACME).set(bearer(token))).body
      .items as { type: string; title: string; link: string }[]

  beforeEach(async () => {
    await resetDb()
    await createOwner()
    const client = await setupClient(await loginOwner(), await createPlan(), 'acme')
    adminToken = client.adminToken
    adminId = client.adminId
    await allowAnyMove('acme')
    await importFile(ACME, adminToken, await workbook({ S: [t247Row('PWD/1')] }))
    tenderId = (await listAll(ACME, adminToken)).items[0]!.id
    agent = await addUser(ACME, adminToken, 'agent', 'agent@acme.test')
    other = await addUser(ACME, adminToken, 'agent', 'other@acme.test')
    viewer = await addUser(ACME, adminToken, 'viewer', 'viewer@acme.test')
    await request(app)
      .post(`/api/tenders/${tenderId}/assign`)
      .set('Host', ACME)
      .set(bearer(adminToken))
      .send({ agentId: agent.id })
    await drainJobs()
    testOutbox.length = 0
  })

  it('lets the team write notes and tells the people named with @', async () => {
    const list = (await notes(adminToken)).body as TenderNotes
    // Only people who can open the tender can be named: the admin's agent, not the other agent.
    expect(list.items).toEqual([])
    const names = list.mentionable.map((p) => p.id)
    expect(names).toContain(agent.id)
    expect(names).not.toContain(other.id)
    expect(names).not.toContain(adminId) // not yourself

    const res = await add(adminToken, '@agent EMD paid, send the bid today', [agent.id, other.id])
    expect(res.status).toBe(201)
    const note = res.body as TenderNote
    // Someone who cannot see the tender is left out of the mentions.
    expect(note.mentions.map((m) => m.id)).toEqual([agent.id])
    expect(note).toMatchObject({ canEdit: true, canDelete: true, editedAt: null })

    expect(await bell(agent.token)).toContainEqual(
      expect.objectContaining({
        type: 'tender.mention',
        title: expect.stringContaining('mentioned you on PWD/1'),
        link: `/tenders/${tenderId}#notes`,
      }),
    )
    expect((await bell(other.token)).some((n) => n.type === 'tender.mention')).toBe(false)
    await drainJobs()
    expect(testOutbox.map((m) => [m.to, m.subject])).toEqual([
      ['agent@acme.test', expect.stringContaining('mentioned you on PWD/1')],
    ])
    expect(testOutbox[0]!.text).toContain('EMD paid, send the bid today')

    // The agent sees the note and can reply; they can't change the admin's note.
    const seen = (await notes(agent.token)).body as TenderNotes
    expect(seen.items[0]).toMatchObject({
      body: '@agent EMD paid, send the bid today',
      canEdit: false,
      canDelete: false,
    })
    expect(seen.mentionable.map((p) => p.id)).toContain(adminId)
    expect((await add(agent.token, 'Done, sent.')).status).toBe(201)
    expect(
      (
        await request(app)
          .patch(`/api/tenders/${tenderId}/notes/${note.id}`)
          .set('Host', ACME)
          .set(bearer(agent.token))
          .send({ body: 'changed' })
      ).status,
    ).toBe(403)

    // Notes show on the History page.
    const history = await request(app).get('/api/history').set('Host', ACME).set(bearer(adminToken))
    expect(history.body.items.map((e: { text: string }) => e.text)).toContain(
      'added a note on PWD/1',
    )
  })

  it('keeps notes to people who can see the tender, and viewers only read', async () => {
    expect((await notes(other.token)).status).toBe(404)
    expect((await add(other.token, 'hello')).status).toBe(404)
    expect((await notes(viewer.token)).status).toBe(200)
    expect((await add(viewer.token, 'hello')).status).toBe(403)
    expect((await add(adminToken, '   ')).status).toBe(400)
    // Another client cannot reach it.
    const beta = await setupClient(await loginOwner(), await createPlan(), 'beta')
    const cross = await request(app)
      .get(`/api/tenders/${tenderId}/notes`)
      .set('Host', hostOf('beta'))
      .set(bearer(beta.adminToken))
    expect(cross.status).toBe(404)
  })

  it('edits tell only newly named people; admins can delete any note', async () => {
    const note = (await add(agent.token, 'Need the OEM letter', [adminId])).body as TenderNote
    await drainJobs()
    testOutbox.length = 0
    const edit = await request(app)
      .patch(`/api/tenders/${tenderId}/notes/${note.id}`)
      .set('Host', ACME)
      .set(bearer(agent.token))
      .send({ body: 'Need the OEM letter by Friday', mentions: [adminId] })
    expect(edit.status).toBe(200)
    expect(edit.body.editedAt).not.toBeNull()
    await drainJobs()
    expect(testOutbox).toEqual([]) // the admin was already told

    const del = await request(app)
      .delete(`/api/tenders/${tenderId}/notes/${note.id}`)
      .set('Host', ACME)
      .set(bearer(adminToken))
    expect(del.status).toBe(204)
    expect(((await notes(adminToken)).body as TenderNotes).items).toEqual([])
  })

  it('finds @names in a note for highlighting', () => {
    const people = [
      { id: '1', name: 'Ravi' },
      { id: '2', name: 'Ravi Kumar' },
    ]
    expect(splitMentions('Hi @Ravi Kumar and @Ravi, mail me@x.com', people)).toEqual([
      { text: 'Hi ' },
      { text: '@Ravi Kumar', person: people[1] },
      { text: ' and ' },
      { text: '@Ravi', person: people[0] },
      { text: ', mail me@x.com' },
    ])
  })
})
