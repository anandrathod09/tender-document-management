import { z } from 'zod'

/**
 * How a client's emails are sent (Manage → Settings → Email sending).
 *
 * - Shared sender (default): emails leave through the platform's account with
 *   the client's name as the sender, and replies go to `replyTo` when set.
 * - Own mailbox: emails leave through the client's own mail server, from its
 *   own address, like the old TMS.
 */

/** Ports a mail server listens on for sending. Others are refused. */
export const SMTP_PORTS = [587, 465, 25, 2525] as const

const email = z
  .string()
  .trim()
  .toLowerCase()
  .max(254)
  .pipe(z.email('Enter a valid email address'))

export const mailSettingsSchema = z
  .object({
    /** Where replies go when the shared sender is used. Empty = nobody. */
    replyTo: email.nullable(),
    ownEnabled: z.boolean(),
    host: z
      .string()
      .trim()
      .toLowerCase()
      .max(253)
      .regex(/^$|^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/, {
        message: 'Enter the mail server name, e.g. mail.yourcompany.com',
      }),
    port: z.coerce
      .number()
      .int()
      .refine((p) => (SMTP_PORTS as readonly number[]).includes(p), {
        message: `Use port ${SMTP_PORTS.join(', ')}`,
      }),
    /** true = SSL from the start (usually port 465); false = STARTTLS (587). */
    secure: z.boolean(),
    username: z.string().trim().max(254),
    /** Leave empty to keep the saved password. */
    password: z.string().max(500).optional(),
    fromEmail: email.or(z.literal('')),
  })
  .superRefine((v, ctx) => {
    if (!v.ownEnabled) return
    if (!v.host) ctx.addIssue({ code: 'custom', path: ['host'], message: 'Enter the mail server' })
    if (!v.username) {
      ctx.addIssue({
        code: 'custom',
        path: ['username'],
        message: 'Enter the login (usually your email)',
      })
    }
    if (!v.fromEmail) {
      ctx.addIssue({
        code: 'custom',
        path: ['fromEmail'],
        message: 'Enter the address to send from',
      })
    }
  })
export type MailSettingsInput = z.input<typeof mailSettingsSchema>

export interface MailSettings {
  replyTo: string | null
  ownEnabled: boolean
  host: string
  port: number
  secure: boolean
  username: string
  fromEmail: string
  /** A password is saved (it is never sent back). */
  hasPassword: boolean
  /** Last time these settings signed in successfully. */
  verifiedAt: string | null
  /** The last failure sending through the own mailbox, if any since it last worked. */
  lastError: string | null
  lastErrorAt: string | null
  /** The shared sender's address, shown so admins know what customers will see. */
  sharedFromEmail: string
}

/** Result of "Send test email". */
export interface MailTestResult {
  ok: boolean
  /** Who it was sent to, or the mail server's answer when it failed. */
  message: string
}
