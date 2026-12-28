import { Router } from 'express'
import {
  createTicketSchema,
  PERMISSIONS,
  ticketListQuerySchema,
  updateTicketSchema,
} from '@tdm/shared'
import { db } from '../../db/client'
import { parse } from '../../lib/validate'
import {
  authenticateTenant,
  requireAnyPermission,
  requirePermission,
  tenantAuth,
} from '../../middleware/auth'
import { createTicket, getTicket, listTickets, updateTicket } from './service'

/**
 * TICKET_MANAGE works on every ticket. TICKET_OWN (engineers) sees and works on
 * only the tickets assigned to them; the service enforces that.
 */
export const ticketsRouter = Router()
ticketsRouter.use(
  authenticateTenant,
  requireAnyPermission(PERMISSIONS.TICKET_MANAGE, PERMISSIONS.TICKET_OWN),
)

ticketsRouter.get('/', async (req, res) => {
  res.json(await listTickets(tenantAuth(req), parse(ticketListQuerySchema, req.query)))
})

ticketsRouter.post('/', requirePermission(PERMISSIONS.TICKET_MANAGE), async (req, res) => {
  res.status(201).json(await createTicket(tenantAuth(req), parse(createTicketSchema, req.body)))
})

ticketsRouter.get('/:id', async (req, res) => {
  res.json(await getTicket(db, tenantAuth(req), req.params.id as string))
})

ticketsRouter.patch('/:id', async (req, res) => {
  res.json(
    await updateTicket(
      tenantAuth(req),
      req.params.id as string,
      parse(updateTicketSchema, req.body),
    ),
  )
})
