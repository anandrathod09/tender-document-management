import { Router } from 'express'
import { calendarQuerySchema } from '@tdm/shared'
import { parse } from '../../lib/validate'
import { authenticateTenant, tenantAuth } from '../../middleware/auth'
import { getCalendar } from './service'

/** The Calendar page: each person sees only the dated work they may open elsewhere. */
export const calendarRouter = Router()
calendarRouter.use(authenticateTenant)

calendarRouter.get('/', async (req, res) => {
  res.json(await getCalendar(tenantAuth(req), parse(calendarQuerySchema, req.query)))
})
