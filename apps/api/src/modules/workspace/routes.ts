import { Router } from 'express'
import rateLimit from 'express-rate-limit'
import {
  mailSettingsSchema,
  PERMISSIONS,
  workspaceSettingsSchema,
  type WorkspaceInfo,
  type WorkspaceSettings,
} from '@tdm/shared'
import { env } from '../../config/env'
import { notFound } from '../../lib/errors'
import { parse } from '../../lib/validate'
import { authenticateTenant, requirePermission, tenantAuth } from '../../middleware/auth'
import { getMailSettings, saveMailSettings, sendTestMail } from './mail'
import { getWorkspaceSettings, updateWorkspaceSettings } from './service'

export const workspaceRouter = Router()

/**
 * Public. Tells the web app what this host is (a client, the owner panel or
 * the root domain), so it can show the right screens. Shows only the
 * client's name and status, nothing private.
 */
workspaceRouter.get('/', (req, res) => {
  const ctx = req.ctx
  let info: WorkspaceInfo
  if (ctx.kind === 'tenant') {
    info = { kind: 'tenant', slug: ctx.org.slug, name: ctx.org.name, status: ctx.org.status }
  } else if (ctx.kind === 'owner' || ctx.kind === 'root') {
    info = { kind: ctx.kind }
  } else {
    throw notFound('WORKSPACE_NOT_FOUND', 'This workspace does not exist')
  }
  res.json(info)
})

/**
 * The client's own settings: two-step login required, what agents see
 * (Installed assets, installation reports), cleanup days.
 */
workspaceRouter.get('/settings', authenticateTenant, async (req, res) => {
  const settings: WorkspaceSettings = await getWorkspaceSettings(tenantAuth(req).org)
  res.json(settings)
})

workspaceRouter.patch(
  '/settings',
  authenticateTenant,
  requirePermission(PERMISSIONS.SETTINGS_MANAGE),
  async (req, res) => {
    const input = parse(workspaceSettingsSchema, req.body)
    res.json(await updateWorkspaceSettings(tenantAuth(req), input, req.ip ?? null))
  },
)

/**
 * How the client's emails are sent: the shared sender with a reply-to
 * address, or the client's own mailbox. Saving and testing sign in to a mail
 * server, so they are limited per client.
 */
const mailLimiter = rateLimit({
  windowMs: 10 * 60_000,
  limit: 15,
  keyGenerator: (req) => `mail:${tenantAuth(req).org.id}`,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  skip: () => env.NODE_ENV === 'test',
  message: {
    error: {
      code: 'TOO_MANY_ATTEMPTS',
      message: 'Too many tries with the email settings. Wait ten minutes and try again.',
    },
  },
})

const manage = [authenticateTenant, requirePermission(PERMISSIONS.SETTINGS_MANAGE)]

workspaceRouter.get('/settings/mail', ...manage, async (req, res) => {
  res.json(await getMailSettings(tenantAuth(req).org.id))
})

workspaceRouter.put('/settings/mail', ...manage, mailLimiter, async (req, res) => {
  const input = parse(mailSettingsSchema, req.body)
  res.json(await saveMailSettings(tenantAuth(req), input, req.ip ?? null))
})

workspaceRouter.post('/settings/mail/test', ...manage, mailLimiter, async (req, res) => {
  res.json(await sendTestMail(tenantAuth(req)))
})
