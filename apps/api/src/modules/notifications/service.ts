import { and, count, desc, eq, inArray, isNull } from 'drizzle-orm'
import {
  notificationListQuerySchema,
  type NotificationList,
  type NotificationListQuery,
} from '@tdm/shared'
import { db, type DbOrTx } from '../../db/client'
import { orgWhere } from '../../db/scope'
import { files, notifications } from '../../db/schema'
import type { TenantAuth } from '../../types/express'
import { nudge } from './live'

export interface NewNotification {
  organizationId: string
  userId: string
  type: string
  title: string
  body?: string | null
  link?: string | null
  /** The file the notice is about, offered as a download in the bell. */
  fileId?: string | null
}

/** Adds an in-app notification. Pass the transaction of the change that causes it. */
export async function notify(conn: DbOrTx, n: NewNotification): Promise<void> {
  await conn.insert(notifications).values({
    organizationId: n.organizationId,
    userId: n.userId,
    type: n.type,
    title: n.title.slice(0, 200),
    body: n.body?.slice(0, 500) ?? null,
    link: n.link ?? null,
    fileId: n.fileId ?? null,
  })
  nudge(n.userId)
}

export async function listNotifications(
  auth: TenantAuth,
  query: NotificationListQuery = notificationListQuerySchema.parse({}),
): Promise<NotificationList> {
  const mine = orgWhere(notifications, auth.org.id, eq(notifications.userId, auth.user.id))
  const shown = query.unread ? and(mine, isNull(notifications.readAt)) : mine
  // A file deleted since then is no longer offered.
  const rows = await db
    .select({ n: notifications, fileId: files.id })
    .from(notifications)
    .leftJoin(files, and(eq(files.id, notifications.fileId), isNull(files.deletedAt)))
    .where(shown)
    .orderBy(desc(notifications.createdAt), desc(notifications.id))
    .limit(query.pageSize)
    .offset((query.page - 1) * query.pageSize)
  const [unread] = await db
    .select({ n: count() })
    .from(notifications)
    .where(and(mine, isNull(notifications.readAt)))
  const [total] = query.unread
    ? [unread]
    : await db.select({ n: count() }).from(notifications).where(mine)
  return {
    items: rows.map(({ n, fileId }) => ({
      id: n.id,
      type: n.type,
      title: n.title,
      body: n.body,
      link: n.link,
      fileId,
      read: n.readAt !== null,
      createdAt: n.createdAt.toISOString(),
    })),
    unread: unread?.n ?? 0,
    total: total?.n ?? 0,
    page: query.page,
    pageSize: query.pageSize,
  }
}

/** Marks the given notifications, or all of the user's, as read. */
export async function markRead(auth: TenantAuth, ids: string[] | 'all'): Promise<void> {
  await db
    .update(notifications)
    .set({ readAt: new Date() })
    .where(
      orgWhere(
        notifications,
        auth.org.id,
        eq(notifications.userId, auth.user.id),
        isNull(notifications.readAt),
        ids === 'all' ? undefined : inArray(notifications.id, ids.length ? ids : ['-']),
      ),
    )
  // The person's other tabs and devices update their count too.
  nudge(auth.user.id)
}
