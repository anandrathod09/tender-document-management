import { Router } from 'express'
import { PERMISSIONS } from '@tdm/shared'
import {
  authenticateTenant,
  requireAnyPermission,
  requirePermission,
  tenantAuth,
} from '../../middleware/auth'
import { getAgentDashboard, getEngineerDashboard, getOverview } from './service'

export const dashboardRouter = Router()
dashboardRouter.use(authenticateTenant)

/** Admins and viewers: the whole workspace. */
dashboardRouter.get(
  '/overview',
  requirePermission(PERMISSIONS.TENDER_VIEW_ALL),
  async (req, res) => {
    res.json(await getOverview(tenantAuth(req)))
  },
)

/** Agents: their own tenders. */
dashboardRouter.get(
  '/agent',
  requirePermission(PERMISSIONS.TENDER_MOVE_STAGE),
  async (req, res) => {
    res.json(await getAgentDashboard(tenantAuth(req)))
  },
)

/** Engineers: their own sites, units and tickets. */
dashboardRouter.get(
  '/engineer',
  requireAnyPermission(PERMISSIONS.INSTALLATION_OWN, PERMISSIONS.TICKET_OWN),
  async (req, res) => {
    res.json(await getEngineerDashboard(tenantAuth(req)))
  },
)
