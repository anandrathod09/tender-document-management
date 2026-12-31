import { eq } from 'drizzle-orm'
import request from 'supertest'
import { beforeEach, describe, expect, it } from 'vitest'
import type { MailSettings, MailSettingsInput } from '@tdm/shared'
import { env } from '../src/config/env'
import { db } from '../src/db/client'
import { organizationMail, organizations } from '../src/db/schema'
import { deliverMail, queueMail, testFailingHosts, testOutbox } from '../src/lib/mailer'
import {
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
import { addUser } from './tender-helpers'

const ACME = hostOf('acme')
const BETA = hostOf('beta')

const OWN: MailSettingsInput = {
  replyTo: null,
  ownEnabled: true,
  host: 'mail.acme.test',
  port: 587,
  secure: false,
  username: 'tms@acme.test',
  password: 'mailbox-secret-1',
  fromEmail: 'tms@acme.test',
}
const SHARED: MailSettingsInput = {
  replyTo: null,
  ownEnabled: false,
  host: '',
  port: 587,
  secure: false,
  username: '',
  fromEmail: '',
}

describe('how a client sends email', () => {
  let adminToken: string
  let betaToken: string
  let acmeId: string
  let betaId: string

  const save = (body: MailSettingsInput, token = adminToken) =>
    request(app).put('/api/workspace/settings/mail').set('Host', ACME).set(bearer(token)).send(body)
  const settings = async (host = ACME, token = adminToken) =>
    (await request(app).get('/api/workspace/settings/mail').set('Host', host).set(bearer(token)))
      .body as MailSettings
  /** Queues an email for a client the normal way and returns how it left. */
  const send = async (orgId: string, extra: object = {}) => {
    testOutbox.length = 0
    await queueMail(
      db,
      { to: 'someone@example.test', subject: 'Hello', text: 'Hi', fromName: 'Acme', ...extra },
      orgId,
    )
    await drainJobs()
    return testOutbox.splice(0)
  }

  beforeEach(async () => {
    await resetDb()
    testFailingHosts.clear()
    await createOwner()
    const owner = await loginOwner()
    adminToken = (await setupClient(owner, await createPlan(), 'acme')).adminToken
    betaToken = (await setupClient(owner, await createPlan(), 'beta')).adminToken
    const orgs = await db.select().from(organizations)
    acmeId = orgs.find((o) => o.slug === 'acme')!.id
    betaId = orgs.find((o) => o.slug === 'beta')!.id
    await drainJobs()
  })

  it('uses the shared sender by default, with the client reply-to when set', async () => {
    expect(await settings()).toMatchObject({
      ownEnabled: false,
      replyTo: null,
      hasPassword: false,
      sharedFromEmail: env.MAIL_FROM_ADDRESS,
    })
    const [plain] = await send(acmeId)
    expect(plain).toMatchObject({ via: 'shared', from: `"Acme" <${env.MAIL_FROM_ADDRESS}>` })
    expect(plain!.replyTo).toBeUndefined()

    expect((await save({ ...SHARED, replyTo: 'Office@Acme.test' })).status).toBe(200)
    const [withReply] = await send(acmeId)
    expect(withReply).toMatchObject({ via: 'shared', replyTo: 'office@acme.test' })
    // A reply-to the email itself names (a customer's support request) wins.
    const [support] = await send(acmeId, { replyTo: 'customer@example.test' })
    expect(support!.replyTo).toBe('customer@example.test')
  })

  it("sends through the client's own mailbox, separately for each client", async () => {
    const res = await save(OWN)
    expect(res.status).toBe(200)
    expect(res.body).toMatchObject({ ownEnabled: true, hasPassword: true, host: 'mail.acme.test' })
    expect(res.body.verifiedAt).not.toBeNull()
    // The password never comes back, and is stored encrypted.
    expect(JSON.stringify(await settings())).not.toContain('mailbox-secret-1')
    const [row] = await db
      .select()
      .from(organizationMail)
      .where(eq(organizationMail.organizationId, acmeId))
    expect(row!.smtpPassword).not.toContain('mailbox-secret-1')

    const [mail] = await send(acmeId)
    expect(mail).toMatchObject({ via: 'own', from: '"Acme" <tms@acme.test>' })
    // Beta has not set up a mailbox: its emails still use the shared sender.
    const [beta] = await send(betaId, { fromName: 'Beta' })
    expect(beta).toMatchObject({ via: 'shared', from: `"Beta" <${env.MAIL_FROM_ADDRESS}>` })
    expect(await settings(BETA, betaToken)).toMatchObject({ ownEnabled: false, host: '' })

    // Invitations go out the same way.
    testOutbox.length = 0
    await addUser(ACME, adminToken, 'agent', 'agent@acme.test')
    await drainJobs()
    expect(testOutbox.find((m) => m.to === 'agent@acme.test')).toMatchObject({ via: 'own' })

    // Billing reminders come from us, never from the client's mailbox.
    testOutbox.length = 0
    await deliverMail(
      { to: 'a@acme.test', subject: 'Renew', text: 'x', fromPlatform: true },
      acmeId,
    )
    expect(testOutbox[0]).toMatchObject({ via: 'shared' })

    // Saving again without a password keeps it.
    const { password: _password, ...withoutPassword } = OWN
    void _password
    expect(
      (await save({ ...withoutPassword, fromEmail: 'tenders@acme.test' })).body.hasPassword,
    ).toBe(true)
    expect((await send(acmeId))[0]).toMatchObject({
      via: 'own',
      from: '"Acme" <tenders@acme.test>',
    })

    // The test button sends to the admin through the own mailbox.
    testOutbox.length = 0
    const test = await request(app)
      .post('/api/workspace/settings/mail/test')
      .set('Host', ACME)
      .set(bearer(adminToken))
    expect(test.body).toMatchObject({ ok: true })
    expect(testOutbox[0]).toMatchObject({ to: 'admin@acme.test', via: 'own' })
  })

  it('refuses settings the mail server does not accept', async () => {
    testFailingHosts.add('bad.acme.test')
    const res = await save({ ...OWN, host: 'bad.acme.test' })
    expect(res.status).toBe(400)
    expect(res.body.error.code).toBe('MAIL_LOGIN_FAILED')
    expect(res.body.error.message).toContain('refused the login')
    expect((await settings()).ownEnabled).toBe(false)

    const { password: _p, ...noPassword } = OWN
    void _p
    expect((await save(noPassword)).body.error.code).toBe('PASSWORD_REQUIRED')
    expect((await save({ ...OWN, port: 8080 })).status).toBe(400)
    expect((await save({ ...OWN, host: 'not a server' })).status).toBe(400)
  })

  it('tells the admins when the mailbox stops working, and falls back on the last try', async () => {
    expect((await save(OWN)).status).toBe(200)
    testFailingHosts.add('mail.acme.test') // e.g. the password was changed at the mail provider

    expect(await send(acmeId)).toEqual([]) // not sent; it will be retried
    const s = await settings()
    expect(s.lastError).toContain('refused the login')
    const bell = await request(app)
      .get('/api/notifications')
      .set('Host', ACME)
      .set(bearer(adminToken))
    expect(bell.body.items).toContainEqual(
      expect.objectContaining({ type: 'mail.failed', link: '/settings/general#email' }),
    )

    // On the last try it goes through the shared sender, replies to the client's address.
    testOutbox.length = 0
    await deliverMail(
      { to: 'x@example.test', subject: 'Hi', text: 'Hi', fromName: 'Acme' },
      acmeId,
      true,
    )
    expect(testOutbox[0]).toMatchObject({ via: 'shared', replyTo: 'tms@acme.test' })

    // Fixed: the next email clears the warning.
    testFailingHosts.clear()
    expect((await send(acmeId))[0]).toMatchObject({ via: 'own' })
    expect((await settings()).lastError).toBeNull()

    // A password that can no longer be read (encryption key changed): shared sender, admins told.
    await db
      .update(organizationMail)
      .set({ smtpPassword: 'v1.broken.value.x', lastError: null, errorNotifiedAt: null })
      .where(eq(organizationMail.organizationId, acmeId))
    expect((await send(acmeId))[0]).toMatchObject({ via: 'shared' })
    expect((await settings()).lastError).toContain('can no longer be read')
    await save(OWN) // entering it again fixes it
    expect((await send(acmeId))[0]).toMatchObject({ via: 'own' })
  })

  it('is for admins only, and each client sees only its own', async () => {
    const agent = await addUser(ACME, adminToken, 'agent', 'agent2@acme.test')
    expect((await save(OWN, agent.token)).status).toBe(403)
    const read = await request(app)
      .get('/api/workspace/settings/mail')
      .set('Host', ACME)
      .set(bearer(agent.token))
    expect(read.status).toBe(403)
    await save(OWN)
    // Beta's admin token does not work on Acme, and Beta's own settings are untouched.
    const cross = await request(app)
      .get('/api/workspace/settings/mail')
      .set('Host', ACME)
      .set(bearer(betaToken))
    expect(cross.status).toBe(401)
    expect((await settings(BETA, betaToken)).ownEnabled).toBe(false)
  })
})
