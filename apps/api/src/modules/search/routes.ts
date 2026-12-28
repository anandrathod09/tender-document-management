import { Router } from 'express'
import { searchQuerySchema } from '@tdm/shared'
import { parse } from '../../lib/validate'
import { authenticateTenant, tenantAuth } from '../../middleware/auth'
import { search } from './service'

/** The search box in the header. */
export const searchRouter = Router()
searchRouter.use(authenticateTenant)

searchRouter.get('/', async (req, res) => {
  const { q } = parse(searchQuerySchema, req.query)
  res.json(await search(tenantAuth(req), q))
})
