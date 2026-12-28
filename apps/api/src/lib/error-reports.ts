import { createHash, randomUUID } from 'node:crypto'
import { and, eq, isNull, lt, or, sql } from 'drizzle-orm'
import type { ErrorSource } from '@tdm/shared'
import { env } from '../config/env'
import { db } from '../db/client'
import { errorReports, organizations, platformUsers } from '../db/schema'
import { onJobFailed } from '../modules/jobs/queue'
import { button, COLORS, details, esc, fallbackLink, layout, note, p } from './email-templates'
import { logger } from './logger'
import { queueMail } from './mailer'
import { APP_BUILD } from './version'

/**
 * Keeps a record of unexpected server errors and emails our team about new
 * ones, so a problem on the live server is noticed before a client calls.
 *
 * The same error in the same place updates one row (a count and "last
 * seen"). An email goes out the first time, and again only if it is still
 * happening six hours later, or after it was marked fixed and came back.
 * Request bodies are never stored: only where it happened and who for.
 */

export interface ErrorContext {
  /** Plain description of where: "GET /api/tenders/:id", "Deadline sweep"… */
  where: string
  organizationId?: string | null
  /** Anything else useful: user id, job id, HTTP method and path. No secrets or bodies. */
  [key: string]: unknown
}

const REALERT_AFTER_MS = 6 * 60 * 60_000
/** Never more than this many alert emails an hour from one server, whatever happens. */
const MAX_ALERTS_PER_HOUR = 20
let alertTimes: number[] = []

/** Ids and numbers vary between occurrences of the same error; they are left out of the fingerprint. */
const normalize = (s: string) =>
  s
    .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, '<id>')
    .replace(/\b[0-9a-f]{12,}\b/gi, '<hex>')
    .replace(/\d+/g, '<n>')

/** The first few frames of our own code, without line numbers (which move with every release). */
function topFrames(stack: string | undefined): string {
  if (!stack) return ''
  return stack
    .split('\n')
    .filter(
      (l) =>
        l.trim().startsWith('at ') && /[\\/](src|dist)[\\/]/.test(l) && !l.includes('node_modules'),
    )
    .slice(0, 3)
    .map((l) =>
      l
        .trim()
        .replace(/:\d+:\d+\)?$/, '')
        .replace(/\S*[\\/](src|dist)[\\/]/, '$1/'),
    )
    .join('|')
}

/** "/api/tenders/1b2c…/files/7" → "/api/tenders/:id/files/:id". */
export function routePattern(path: string): string {
  return path
    .split('?')[0]!
    .split('/')
    .map((seg) => (/^[0-9a-f-]{16,}$/i.test(seg) || /^\d+$/.test(seg) ? ':id' : seg))
    .join('/')
}

function describe(err: unknown): { name: string; message: string; stack?: string } {
  if (err instanceof Error) {
    return { name: err.name || 'Error', message: err.message || '(no message)', stack: err.stack }
  }
  return { name: 'NonError', message: String(err) }
}

async function alertRecipients(): Promise<string[]> {
  if (env.ALERT_EMAILS.length) return env.ALERT_EMAILS
  const owners = await db
    .select({ email: platformUsers.email })
    .from(platformUsers)
    .where(and(eq(platformUsers.role, 'owner'), eq(platformUsers.status, 'active')))
  return owners.map((o) => o.email)
}

const ownerPanelUrl = () => env.PUBLIC_URL_TEMPLATE.replace('{slug}', env.OWNER_SUBDOMAIN)

function alertEmail(r: {
  id: string
  where: string
  name: string
  message: string
  stack?: string
  count: number
  firstSeenAt: Date
  orgName: string | null
  reopened: boolean
}) {
  const url = `${ownerPanelUrl()}/errors/${r.id}`
  const when = (d: Date) => d.toUTCString()
  const subject = `[${env.PRODUCT_NAME}] Server error: ${r.message}`.slice(0, 180)
  const rows: [string, string][] = [
    ['Where', r.where],
    ['Client', r.orgName ?? '—'],
    ['Times seen', String(r.count)],
    ['First seen', when(r.firstSeenAt)],
    ['Version', APP_BUILD],
  ]
  const stackLines = (r.stack ?? '').split('\n').slice(0, 15).join('\n')
  const lead = r.reopened
    ? 'An error marked as fixed has happened again.'
    : r.count > 1
      ? 'This error is still happening.'
      : 'A new error happened on the server.'
  const html = layout({
    heading: 'Server error',
    subheading: env.PRODUCT_NAME,
    color: COLORS.red,
    preheader: `${r.where}: ${r.message}`,
    body:
      p(lead) +
      note(`${r.name}:`, r.message, 'red') +
      details('Details', rows, COLORS.red) +
      (stackLines
        ? `<pre style="margin:0 0 14px 0;padding:12px;background:#ffffff;border:1px solid #e5e7eb;border-radius:4px;font-size:11px;line-height:1.5;color:#333333;white-space:pre-wrap;word-break:break-all;">${esc(stackLines)}</pre>`
        : '') +
      button(url, 'Open in the owner panel', COLORS.red) +
      fallbackLink(url) +
      p('You get one email per error, and another only if it is still happening six hours later.'),
  })
  const text = [
    lead,
    '',
    `${r.name}: ${r.message}`,
    ...rows.map(([k, v]) => `${k}: ${v}`),
    '',
    stackLines,
    '',
    `Open it: ${url}`,
  ].join('\n')
  return { subject, html, text }
}

/**
 * Records an unexpected error and, when it is new (or back), emails the
 * team. Never throws: a broken database must not hide the original error.
 */
export async function reportError(
  err: unknown,
  source: ErrorSource,
  ctx: ErrorContext,
): Promise<void> {
  try {
    const { name, message, stack } = describe(err)
    const { where, organizationId = null, ...rest } = ctx
    const fingerprint = createHash('sha256')
      .update([source, name, normalize(message), normalize(where), topFrames(stack)].join('\n'))
      .digest('hex')
    const now = new Date()
    const values = {
      source,
      whereLabel: where.slice(0, 300),
      organizationId,
      name: name.slice(0, 100),
      message: message.slice(0, 1000),
      stack: stack?.slice(0, 20_000) ?? null,
      context: rest,
      version: APP_BUILD.slice(0, 40),
      lastSeenAt: now,
    }
    const [prev] = await db
      .select({ resolvedAt: errorReports.resolvedAt })
      .from(errorReports)
      .where(eq(errorReports.fingerprint, fingerprint))
    await db
      .insert(errorReports)
      .values({ id: randomUUID(), fingerprint, firstSeenAt: now, ...values })
      .onDuplicateKeyUpdate({
        set: { ...values, count: sql`${errorReports.count} + 1`, resolvedAt: null },
      })

    // Failing emails are recorded but not emailed about: that would only fail too.
    if (source === 'job' && rest.jobType === 'email.send') return

    // Claim the alert: only one process sends it, and only if not sent lately.
    // A row marked fixed has its alertedAt cleared, so it alerts again when back.
    const [claimed] = await db
      .update(errorReports)
      .set({ alertedAt: now })
      .where(
        and(
          eq(errorReports.fingerprint, fingerprint),
          or(
            isNull(errorReports.alertedAt),
            lt(errorReports.alertedAt, new Date(now.getTime() - REALERT_AFTER_MS)),
          ),
        ),
      )
    if (claimed.affectedRows !== 1) return

    alertTimes = alertTimes.filter((t) => t > now.getTime() - 3_600_000)
    if (alertTimes.length >= MAX_ALERTS_PER_HOUR) return
    alertTimes.push(now.getTime())

    const [row] = await db
      .select()
      .from(errorReports)
      .where(eq(errorReports.fingerprint, fingerprint))
    if (!row) return
    const [org] = organizationId
      ? await db
          .select({ name: organizations.name })
          .from(organizations)
          .where(eq(organizations.id, organizationId))
      : []
    const to = await alertRecipients()
    if (!to.length) return
    const mail = alertEmail({
      id: row.id,
      where,
      name,
      message,
      stack,
      count: row.count,
      firstSeenAt: row.firstSeenAt,
      orgName: org?.name ?? null,
      reopened: Boolean(prev?.resolvedAt),
    })
    for (const address of to) await queueMail(db, { to: address, ...mail })
  } catch (reportErr) {
    logger.error({ err: reportErr }, 'Could not record an error report')
  }
}

/** For tests: forget the hourly email count. */
export function resetAlertLimit() {
  alertTimes = []
}

// Background jobs that fail for the last time are reported too.
onJobFailed((err, job) =>
  reportError(err, 'job', {
    where: `Background job: ${job.type}`,
    organizationId: job.organizationId,
    jobType: job.type,
    jobId: job.id,
    attempts: job.attempts,
  }),
)
