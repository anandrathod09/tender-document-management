import { lookup } from 'node:dns/promises'
import { mkdir, writeFile } from 'node:fs/promises'
import { BlockList, isIP } from 'node:net'
import { join, resolve } from 'node:path'
import { eq } from 'drizzle-orm'
import nodemailer, { type Transporter } from 'nodemailer'
import { PERMISSIONS } from '@tdm/shared'
import { env } from '../config/env'
import { db, type DbOrTx } from '../db/client'
import { orgWhere } from '../db/scope'
import { organizationMail, organizations, roles, users } from '../db/schema'
import { enqueue, registerJob } from '../modules/jobs/queue'
import { notify } from '../modules/notifications/service'
import { logger } from './logger'
import { decryptSecret } from './secrets'

export interface Mail {
  to: string
  subject: string
  /** Plain-text version (always sent too, for email programs that prefer it). */
  text: string
  /** The designed version (lib/email-templates.ts). */
  html?: string
  /** Shown as the sender name, e.g. the client's name. */
  fromName?: string
  /** Where replies go, e.g. the customer who raised a support request. */
  replyTo?: string
  /**
   * Sent by the platform itself (billing reminders): always through the
   * shared account, never through the client's own mailbox.
   */
  fromPlatform?: boolean
}

/** An email as it left (or, in tests, would have left). */
export interface SentMail extends Mail {
  from: string
  /** Through the client's own mailbox or the platform's shared account. */
  via: 'own' | 'shared'
}

/** Emails "sent" during tests, so tests can read invitation and reset links. */
export const testOutbox: SentMail[] = []
/** Mail servers that refuse every login in tests (tests add to it). */
export const testFailingHosts = new Set<string>()

/**
 * The shared account. SMTP works with every provider we are considering
 * (Amazon SES, Brevo, Postmark): only the host, port and login change.
 */
let sharedTransporter: Transporter | null = null
if (env.SMTP_HOST) {
  sharedTransporter = nodemailer.createTransport({
    host: env.SMTP_HOST,
    port: env.SMTP_PORT,
    secure: env.SMTP_SECURE,
    auth: env.SMTP_USER ? { user: env.SMTP_USER, pass: env.SMTP_PASS } : undefined,
  })
}

/**
 * Queues an email. Pass the transaction of the action that triggers it: the
 * email goes out only if that action is saved. Sending is retried up to
 * five times by the job worker. With a client, its email settings decide
 * how it is sent (Manage → Settings → Email sending).
 */
export async function queueMail(conn: DbOrTx, mail: Mail, organizationId?: string | null) {
  await enqueue(conn, 'email.send', { ...mail }, { organizationId })
}

const cleanName = (name: string) => name.replace(/["<>\r\n]/g, '').slice(0, 120)
const address = (name: string, email: string) => `"${cleanName(name)}" <${email}>`

// ---------------------------------------------------------------------------
// A client's own mail server
// ---------------------------------------------------------------------------

export interface SmtpLogin {
  host: string
  port: number
  secure: boolean
  username: string
  password: string
}

type MailRow = typeof organizationMail.$inferSelect

// Never let a client point the server at our own network.
const privateRanges = new BlockList()
for (const [net, prefix] of [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.168.0.0', 16],
  ['224.0.0.0', 4],
] as const) {
  privateRanges.addSubnet(net, prefix, 'ipv4')
}
for (const [net, prefix] of [
  ['::', 128],
  ['::1', 128],
  ['fc00::', 7],
  ['fe80::', 10],
  ['ff00::', 8],
] as const) {
  privateRanges.addSubnet(net, prefix, 'ipv6')
}

/** Refuses mail servers that are not on the public internet. */
async function assertPublicHost(host: string): Promise<void> {
  if (env.NODE_ENV === 'test') return
  let addresses: { address: string; family: number }[]
  try {
    addresses = await lookup(host, { all: true })
  } catch {
    throw new MailSetupError(`The mail server "${host}" was not found. Check its name.`)
  }
  for (const a of addresses) {
    const family = isIP(a.address) === 6 ? 'ipv6' : 'ipv4'
    const mapped = a.address.startsWith('::ffff:') ? a.address.slice(7) : null
    if (privateRanges.check(a.address, family) || (mapped && privateRanges.check(mapped, 'ipv4'))) {
      throw new MailSetupError(`"${host}" is not a public mail server.`)
    }
  }
}

/** A problem with a client's mail settings, worded for the admin. */
export class MailSetupError extends Error {}

/** Turns a mail server's error into a sentence an admin can act on. */
export function explainMailError(err: unknown, login?: Pick<SmtpLogin, 'host' | 'port'>): string {
  if (err instanceof MailSetupError) return err.message
  const e = err as { code?: string; response?: string; message?: string }
  const where = login ? ` at ${login.host}:${login.port}` : ''
  switch (e.code) {
    case 'EAUTH':
      return 'The mail server refused the login. Check the username and password. Gmail, Outlook and Zoho need an app password, not the normal one.'
    case 'ECONNECTION':
    case 'ETIMEDOUT':
    case 'ESOCKET':
    case 'ECONNREFUSED':
      return `Could not connect to the mail server${where}. Check the server name, the port and the SSL setting (465 uses SSL, 587 does not).`
    case 'EDNS':
    case 'ENOTFOUND':
      return `The mail server${where} was not found. Check its name.`
    case 'EENVELOPE':
      return `The mail server refused the sender or the recipient: ${(e.response ?? e.message ?? '').slice(0, 200)}`
  }
  if (/certificate|self.signed|altnames/i.test(e.message ?? '')) {
    return `The mail server's security certificate is not valid${where}. Ask your mail provider for the correct server name.`
  }
  return (e.response ?? e.message ?? String(err)).slice(0, 300)
}

function transporterFor(login: SmtpLogin): Transporter {
  return nodemailer.createTransport({
    host: login.host,
    port: login.port,
    secure: login.secure,
    auth: { user: login.username, pass: login.password },
    connectionTimeout: 15_000,
    greetingTimeout: 15_000,
    socketTimeout: 30_000,
  })
}

/** Signs in to a mail server without sending anything. Throws a MailSetupError with the reason. */
export async function verifySmtp(login: SmtpLogin): Promise<void> {
  await assertPublicHost(login.host)
  if (env.NODE_ENV === 'test') {
    if (testFailingHosts.has(login.host)) {
      throw new MailSetupError(explainMailError({ code: 'EAUTH' }))
    }
    return
  }
  const t = transporterFor(login)
  try {
    await t.verify()
  } catch (err) {
    throw new MailSetupError(explainMailError(err, login))
  } finally {
    t.close()
  }
}

// One transporter per client, rebuilt when its settings change.
const ownTransporters = new Map<string, { version: string; transporter: Transporter }>()

function loginOf(row: MailRow): SmtpLogin | null {
  if (!row.ownEnabled || !row.smtpHost || !row.smtpPort || !row.smtpUser || !row.smtpPassword) {
    return null
  }
  return {
    host: row.smtpHost,
    port: row.smtpPort,
    secure: row.smtpSecure,
    username: row.smtpUser,
    password: decryptSecret(row.smtpPassword),
  }
}

function ownTransporter(orgId: string, row: MailRow, login: SmtpLogin): Transporter {
  // Changes whenever the server, port, login or password changes.
  const version = [row.smtpHost, row.smtpPort, row.smtpSecure, row.smtpUser, row.smtpPassword].join(
    '|',
  )
  const cached = ownTransporters.get(orgId)
  if (cached?.version === version) return cached.transporter
  cached?.transporter.close()
  const transporter = transporterFor(login)
  ownTransporters.set(orgId, { version, transporter })
  return transporter
}

async function sendVia(
  via: 'own' | 'shared',
  transporter: Transporter | null,
  host: string | null,
  mail: SentMail,
): Promise<void> {
  if (env.NODE_ENV === 'test') {
    if (via === 'own' && host && testFailingHosts.has(host)) {
      throw Object.assign(new Error('Invalid login'), { code: 'EAUTH' })
    }
    testOutbox.push(mail)
    return
  }
  if (!transporter) {
    // No shared email server set up (local development): keep a copy to look at instead.
    const file = await saveToOutbox(mail)
    logger.info(
      { to: mail.to, subject: mail.subject, file },
      'Email (not sent, no SMTP configured)',
    )
    console.log(
      `\n----- EMAIL to ${mail.to} -----\nSubject: ${mail.subject}\n\n${mail.text}\n` +
        `View it designed: ${env.PUBLIC_URL_TEMPLATE.replace('{slug}', env.OWNER_SUBDOMAIN)}/api/dev/mail\n-----\n`,
    )
    return
  }
  await transporter.sendMail({
    from: mail.from,
    to: mail.to,
    replyTo: mail.replyTo,
    subject: mail.subject,
    text: mail.text,
    html: mail.html,
  })
}

const sharedMail = (mail: Mail, replyTo: string | undefined): SentMail => ({
  ...mail,
  from: address(mail.fromName ?? env.PRODUCT_NAME, env.MAIL_FROM_ADDRESS),
  replyTo,
  via: 'shared',
})

/** Notes the failure on the client's settings and tells its admins, at most once a day. */
async function recordOwnFailure(orgId: string, message: string): Promise<void> {
  const now = new Date()
  const [row] = await db
    .select({ notifiedAt: organizationMail.errorNotifiedAt })
    .from(organizationMail)
    .where(eq(organizationMail.organizationId, orgId))
  const tell = !row?.notifiedAt || now.getTime() - row.notifiedAt.getTime() > 86_400_000
  await db
    .update(organizationMail)
    .set({
      lastError: message.slice(0, 500),
      lastErrorAt: now,
      ...(tell && { errorNotifiedAt: now }),
    })
    .where(eq(organizationMail.organizationId, orgId))
  if (!tell) return
  const people = await db
    .select({ id: users.id, permissions: roles.permissions })
    .from(users)
    .innerJoin(roles, eq(roles.id, users.roleId))
    .where(orgWhere(users, orgId, eq(users.status, 'active')))
  for (const p of people) {
    if (!p.permissions.includes(PERMISSIONS.SETTINGS_MANAGE)) continue
    await notify(db, {
      organizationId: orgId,
      userId: p.id,
      type: 'mail.failed',
      title: 'Emails could not be sent from your mailbox',
      body: message,
      link: '/settings/general#email',
    })
  }
}

/**
 * Actually sends (or, without SMTP, keeps) an email. Throws on failure so
 * the job retries. A client's own mailbox is used when it is turned on; if
 * it still fails on the last try, the email goes through the shared account
 * instead (replies to the client's address), so it is not lost.
 */
export async function deliverMail(
  mail: Mail,
  organizationId: string | null = null,
  lastTry = false,
): Promise<void> {
  if (!organizationId || mail.fromPlatform) {
    await sendVia('shared', sharedTransporter, null, sharedMail(mail, mail.replyTo))
    return
  }
  const [row] = await db
    .select({ mail: organizationMail, orgName: organizations.name })
    .from(organizationMail)
    .innerJoin(organizations, eq(organizations.id, organizationMail.organizationId))
    .where(eq(organizationMail.organizationId, organizationId))
  const settings = row?.mail
  let login: SmtpLogin | null = null
  try {
    login = settings ? loginOf(settings) : null
  } catch {
    // The saved password cannot be read (the server's encryption key changed).
    await recordOwnFailure(
      organizationId,
      'The saved mailbox password can no longer be read. Enter it again in Email sending and save.',
    )
  }
  if (!settings || !login || !settings.fromEmail) {
    await sendVia(
      'shared',
      sharedTransporter,
      null,
      sharedMail(mail, mail.replyTo ?? settings?.replyTo ?? undefined),
    )
    return
  }

  const own: SentMail = {
    ...mail,
    from: address(mail.fromName ?? row.orgName, settings.fromEmail),
    via: 'own',
  }
  try {
    await sendVia('own', ownTransporter(organizationId, settings, login), login.host, own)
  } catch (err) {
    const message = explainMailError(err, login)
    logger.warn({ organizationId, err: message, lastTry }, 'Own mailbox could not send')
    await recordOwnFailure(organizationId, message)
    if (!lastTry) throw err
    await sendVia(
      'shared',
      sharedTransporter,
      null,
      sharedMail(mail, mail.replyTo ?? settings.replyTo ?? settings.fromEmail),
    )
    return
  }
  if (settings.lastError) {
    await db
      .update(organizationMail)
      .set({ lastError: null, lastErrorAt: null })
      .where(eq(organizationMail.organizationId, organizationId))
  }
}

/** Sends one email straight away through the given login (the Settings test button). */
export async function sendTestThrough(login: SmtpLogin, mail: SentMail): Promise<void> {
  await assertPublicHost(login.host)
  if (env.NODE_ENV === 'test') {
    await sendVia('own', null, login.host, mail)
    return
  }
  const t = transporterFor(login)
  try {
    await t.sendMail({
      from: mail.from,
      to: mail.to,
      replyTo: mail.replyTo,
      subject: mail.subject,
      text: mail.text,
      html: mail.html,
    })
  } finally {
    t.close()
  }
}

/** Sends one email straight away through the shared account (the test button without own mailbox). */
export async function sendTestShared(mail: Mail, replyTo: string | undefined): Promise<SentMail> {
  const sent = sharedMail(mail, replyTo)
  await sendVia('shared', sharedTransporter, null, sent)
  return sent
}

/** Forgets a client's cached connection (after its settings change). */
export function dropOwnTransporter(orgId: string): void {
  ownTransporters.get(orgId)?.transporter.close()
  ownTransporters.delete(orgId)
}

/** Where emails go when no SMTP server is configured: STORAGE_DIR/mail-outbox. */
export const outboxDir = () => resolve(process.cwd(), env.STORAGE_DIR, 'mail-outbox')

async function saveToOutbox(mail: SentMail): Promise<string> {
  const dir = outboxDir()
  await mkdir(dir, { recursive: true })
  const stamp = new Date().toISOString().replace(/[:.]/g, '-')
  const slug = mail.subject
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .slice(0, 50)
  const name = `${stamp}_${slug}.json`
  await writeFile(join(dir, name), JSON.stringify({ ...mail, at: new Date().toISOString() }))
  return name
}

registerJob('email.send', async (payload, job) => {
  await deliverMail(payload as unknown as Mail, job.organizationId, job.attempts >= job.maxAttempts)
})
