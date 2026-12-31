import { eq } from 'drizzle-orm'
import {
  mailSettingsSchema,
  type MailSettings,
  type MailSettingsInput,
  type MailTestResult,
} from '@tdm/shared'
import { env } from '../../config/env'
import { db } from '../../db/client'
import { organizationMail } from '../../db/schema'
import { writeAudit } from '../../lib/audit'
import { badRequest } from '../../lib/errors'
import { button, COLORS, details, layout, p } from '../../lib/email-templates'
import {
  dropOwnTransporter,
  explainMailError,
  MailSetupError,
  sendTestShared,
  sendTestThrough,
  verifySmtp,
  type SmtpLogin,
} from '../../lib/mailer'
import { decryptSecret, encryptSecret } from '../../lib/secrets'
import type { TenantAuth } from '../../types/express'
import { workspaceUrl } from '../users/invites'

/** How this client's emails are sent (Manage → Settings → Email sending). */

type Row = typeof organizationMail.$inferSelect

async function rowOf(orgId: string): Promise<Row | undefined> {
  const [row] = await db
    .select()
    .from(organizationMail)
    .where(eq(organizationMail.organizationId, orgId))
  return row
}

function toSettings(row: Row | undefined): MailSettings {
  return {
    replyTo: row?.replyTo ?? null,
    ownEnabled: row?.ownEnabled ?? false,
    host: row?.smtpHost ?? '',
    port: row?.smtpPort ?? 587,
    secure: row?.smtpSecure ?? false,
    username: row?.smtpUser ?? '',
    fromEmail: row?.fromEmail ?? '',
    hasPassword: !!row?.smtpPassword,
    verifiedAt: row?.verifiedAt?.toISOString() ?? null,
    lastError: row?.lastError ?? null,
    lastErrorAt: row?.lastErrorAt?.toISOString() ?? null,
    sharedFromEmail: env.MAIL_FROM_ADDRESS,
  }
}

export async function getMailSettings(orgId: string): Promise<MailSettings> {
  return toSettings(await rowOf(orgId))
}

/**
 * Saves the settings. Turning the own mailbox on (or changing its server or
 * login) first signs in to that server, so wrong settings are never saved
 * and emails are not lost.
 */
export async function saveMailSettings(
  auth: TenantAuth,
  raw: MailSettingsInput,
  ip: string | null,
): Promise<MailSettings> {
  const input = mailSettingsSchema.parse(raw)
  const current = await rowOf(auth.org.id)
  const password = input.password
    ? input.password
    : current?.smtpPassword
      ? decryptSecret(current.smtpPassword)
      : ''

  const loginChanged =
    !current ||
    current.smtpHost !== input.host ||
    current.smtpPort !== input.port ||
    current.smtpSecure !== input.secure ||
    current.smtpUser !== input.username ||
    !!input.password
  let verifiedAt = current?.verifiedAt ?? null
  if (input.ownEnabled) {
    if (!password) throw badRequest('PASSWORD_REQUIRED', 'Enter the mailbox password')
    if (loginChanged || !current?.ownEnabled || !verifiedAt) {
      try {
        await verifySmtp({
          host: input.host,
          port: input.port,
          secure: input.secure,
          username: input.username,
          password,
        })
      } catch (err) {
        throw badRequest('MAIL_LOGIN_FAILED', explainMailError(err, input))
      }
      verifiedAt = new Date()
    }
  }

  const values = {
    replyTo: input.replyTo,
    ownEnabled: input.ownEnabled,
    smtpHost: input.host || null,
    smtpPort: input.port,
    smtpSecure: input.secure,
    smtpUser: input.username || null,
    smtpPassword: password ? encryptSecret(password) : null,
    fromEmail: input.fromEmail || null,
    verifiedAt: loginChanged && !input.ownEnabled ? null : verifiedAt,
    // New settings start with a clean slate.
    ...(loginChanged || input.ownEnabled !== current?.ownEnabled
      ? { lastError: null, lastErrorAt: null, errorNotifiedAt: null }
      : {}),
  }
  await db.transaction(async (tx) => {
    await tx
      .insert(organizationMail)
      .values({ organizationId: auth.org.id, ...values })
      .onDuplicateKeyUpdate({ set: values })
    await writeAudit(tx, {
      organizationId: auth.org.id,
      actorType: 'user',
      actorId: auth.user.id,
      action: 'settings.mail_updated',
      entity: 'organization',
      entityId: auth.org.id,
      // Never the password.
      details: {
        ownMailbox: input.ownEnabled,
        server: input.ownEnabled ? `${input.host}:${input.port}` : null,
        fromEmail: input.ownEnabled ? input.fromEmail : null,
        replyTo: input.replyTo,
      },
      ip,
    })
  })
  dropOwnTransporter(auth.org.id)
  return getMailSettings(auth.org.id)
}

/**
 * Sends a test email to the admin straight away, the way real emails are
 * sent now: through the own mailbox when it is on, otherwise the shared one.
 */
export async function sendTestMail(auth: TenantAuth): Promise<MailTestResult> {
  const row = await rowOf(auth.org.id)
  const own =
    row?.ownEnabled &&
    row.smtpHost &&
    row.smtpPort &&
    row.smtpUser &&
    row.smtpPassword &&
    row.fromEmail
  const how = own
    ? `your own mailbox (${row.fromEmail})`
    : `the shared sender${row?.replyTo ? `, with replies to ${row.replyTo}` : ''}`
  const url = `${workspaceUrl(auth.org.slug)}/settings/general#email`
  const mail = {
    to: auth.user.email,
    fromName: auth.org.name,
    subject: `Test email from ${auth.org.name}`,
    text: [
      `Hello ${auth.user.name},`,
      '',
      `This is a test email from ${env.PRODUCT_NAME}, sent through ${how}.`,
      'If you can read it, emails to your team and customers will arrive the same way.',
      '',
      `Email settings: ${url}`,
    ].join('\n'),
    html: layout({
      heading: 'Test Email',
      subheading: auth.org.name,
      color: COLORS.green,
      preheader: 'Sending works',
      body: [
        p(`Hello ${auth.user.name},`),
        p(`This is a test email, sent through ${how}.`),
        p('If you can read it, emails to your team and customers will arrive the same way.'),
        details(
          'Sent with',
          [
            ['Workspace', auth.org.name],
            ['Sender', own ? row.fromEmail! : env.MAIL_FROM_ADDRESS],
            ['Replies go to', own ? row.fromEmail! : (row?.replyTo ?? 'Nobody (no reply-to set)')],
          ],
          COLORS.green,
        ),
        button(url, 'Open Email Settings', COLORS.green),
      ].join(''),
    }),
  }
  try {
    if (own) {
      const login: SmtpLogin = {
        host: row.smtpHost!,
        port: row.smtpPort!,
        secure: row.smtpSecure,
        username: row.smtpUser!,
        password: decryptSecret(row.smtpPassword!),
      }
      await sendTestThrough(login, {
        ...mail,
        from: `"${auth.org.name.replace(/["<>\r\n]/g, '')}" <${row.fromEmail}>`,
        via: 'own',
      })
      await db
        .update(organizationMail)
        .set({ verifiedAt: new Date(), lastError: null, lastErrorAt: null })
        .where(eq(organizationMail.organizationId, auth.org.id))
    } else {
      await sendTestShared(mail, row?.replyTo ?? undefined)
    }
  } catch (err) {
    return {
      ok: false,
      message:
        err instanceof MailSetupError
          ? err.message
          : explainMailError(err, own ? { host: row.smtpHost!, port: row.smtpPort! } : undefined),
    }
  }
  return {
    ok: true,
    message: `Sent to ${auth.user.email} through ${how}. Check the inbox, and the spam folder.`,
  }
}
