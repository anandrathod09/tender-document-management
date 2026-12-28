import { Router } from 'express'
import { historyQuerySchema, PERMISSIONS } from '@tdm/shared'
import { parse } from '../../lib/validate'
import { authenticateTenant, requirePermission, tenantAuth } from '../../middleware/auth'
import { listHistory } from './service'

/** The History page: who did what, for admins. */
export const historyRouter = Router()
historyRouter.use(authenticateTenant, requirePermission(PERMISSIONS.SETTINGS_MANAGE))

historyRouter.get('/', async (req, res) => {
  res.json(await listHistory(tenantAuth(req), parse(historyQuerySchema, req.query)))
})
