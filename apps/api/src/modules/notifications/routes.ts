import { Router } from 'express'
import { z } from 'zod'
import { notificationListQuerySchema } from '@tdm/shared'
import { env } from '../../config/env'
import { parse } from '../../lib/validate'
import { authenticateTenant, tenantAuth } from '../../middleware/auth'
import { addStream } from './live'
import { listNotifications, markRead } from './service'

const markReadSchema = z.object({ ids: z.union([z.literal('all'), z.array(z.uuid()).max(100)]) })

/** A quiet line every so often keeps proxies from closing an idle stream. */
export const HEARTBEAT_MS = 25_000

export const notificationsRouter = Router()
notificationsRouter.use(authenticateTenant)

notificationsRouter.get('/', async (req, res) => {
  res.json(await listNotifications(tenantAuth(req), parse(notificationListQuerySchema, req.query)))
})

/**
 * Live updates (server-sent events). Sends "changed" whenever this person's
 * notifications change; the browser then reloads them. The stream ends when
 * the sign-in it was opened with would expire, and the browser opens a new
 * one with a fresh sign-in, so a person who is removed stops getting it.
 */
notificationsRouter.get('/stream', (req, res) => {
  const auth = tenantAuth(req)
  res.writeHead(200, {
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
    // nginx: pass each message on at once instead of collecting them.
    'X-Accel-Buffering': 'no',
  })
  res.write('retry: 5000\n\nevent: ready\ndata: {}\n\n')

  const remove = addStream(auth.user.id, res)
  const heartbeat = setInterval(() => res.write(': ping\n\n'), HEARTBEAT_MS)
  const expiry = setTimeout(() => res.end(), env.ACCESS_TOKEN_TTL_MINUTES * 60_000)
  const done = () => {
    clearInterval(heartbeat)
    clearTimeout(expiry)
    remove()
  }
  req.on('close', done)
  res.on('close', done)
})

notificationsRouter.post('/read', async (req, res) => {
  const { ids } = parse(markReadSchema, req.body)
  await markRead(tenantAuth(req), ids)
  res.status(204).end()
})
