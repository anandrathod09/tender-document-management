import { Router, type Request } from 'express'
import {
  createOrganizationSchema,
  errorReportQuerySchema,
  updateOrganizationSchema,
} from '@tdm/shared'
import { z } from 'zod'
import { db } from '../../db/client'
import { parse } from '../../lib/validate'
import { authenticatePlatform, platformAuth } from '../../middleware/auth'
import type { Actor } from '../users/service'
import { getErrorReport, listErrorReports, setErrorResolved } from './errors'
import {
  getOrganizationDetail,
  listOrganizations,
  provisionOrganization,
  resendClientInvite,
  updateOrganization,
} from './service'

const actorOf = (req: Request): Actor => ({
  type: 'platform',
  id: platformAuth(req).user.id,
  ip: req.ip ?? null,
})

export const ownerRouter = Router()
ownerRouter.use(authenticatePlatform)

ownerRouter.get('/organizations', async (_req, res) => {
  res.json(await listOrganizations())
})

ownerRouter.post('/organizations', async (req, res) => {
  const input = parse(createOrganizationSchema, req.body)
  res.status(201).json(await provisionOrganization(actorOf(req), input))
})

ownerRouter.get('/organizations/:id', async (req, res) => {
  res.json(await getOrganizationDetail(db, req.params.id as string))
})

ownerRouter.patch('/organizations/:id', async (req, res) => {
  const input = parse(updateOrganizationSchema, req.body)
  res.json(await updateOrganization(actorOf(req), req.params.id as string, input))
})

ownerRouter.post('/organizations/:id/users/:userId/resend-invite', async (req, res) => {
  res.json(
    await resendClientInvite(actorOf(req), req.params.id as string, req.params.userId as string),
  )
})

// Server errors seen on the live system (lib/error-reports.ts).
ownerRouter.get('/errors', async (req, res) => {
  res.json(await listErrorReports(parse(errorReportQuerySchema, req.query)))
})

ownerRouter.get('/errors/:id', async (req, res) => {
  res.json(await getErrorReport(req.params.id as string))
})

ownerRouter.post('/errors/:id/resolve', async (req, res) => {
  const { resolved } = parse(z.object({ resolved: z.boolean().default(true) }), req.body ?? {})
  res.json(await setErrorResolved(req.params.id as string, resolved))
})
