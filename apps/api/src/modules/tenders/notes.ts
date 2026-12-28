import { and, desc, eq, inArray } from 'drizzle-orm'
import {
  PERMISSIONS,
  type NotePerson,
  type TenderNote,
  type TenderNoteInput,
  type TenderNotes,
  tenderNoteSchema,
} from '@tdm/shared'
import { db, type DbOrTx } from '../../db/client'
import { orgWhere } from '../../db/scope'
import {
  installationConsignees,
  installationReports,
  roles,
  tenderNotes,
  users,
  type Tender,
} from '../../db/schema'
import { writeAudit } from '../../lib/audit'
import { forbidden, notFound } from '../../lib/errors'
import type { TenantAuth } from '../../types/express'
import { emailUser, tenderMentionEmail } from '../notifications/emails'
import { notify } from '../notifications/service'
import { getVisibleTender } from './service'

/**
 * Everyone who can open this tender: people who see every tender, its agent
 * and the engineers on its installation. Only they can be named with @, so a
 * mention never points someone at a tender they cannot open.
 */
async function peopleWhoSee(conn: DbOrTx, orgId: string, tender: Tender): Promise<NotePerson[]> {
  const engineers = conn
    .select({ id: installationConsignees.engineerId })
    .from(installationConsignees)
    .innerJoin(installationReports, eq(installationReports.id, installationConsignees.reportId))
    .where(orgWhere(installationReports, orgId, eq(installationReports.tenderId, tender.id)))
  const rows = await conn
    .select({ id: users.id, name: users.name, permissions: roles.permissions })
    .from(users)
    .innerJoin(roles, eq(roles.id, users.roleId))
    // Roles keep their permissions as JSON, so the check is done below.
    .where(orgWhere(users, orgId, eq(users.status, 'active')))
    .orderBy(users.name)
  const engineerIds = new Set(
    (await engineers).map((e) => e.id).filter((id): id is string => id !== null),
  )
  return rows
    .filter(
      (r) =>
        r.id === tender.assignedAgentId ||
        engineerIds.has(r.id) ||
        r.permissions.includes(PERMISSIONS.TENDER_VIEW_ALL),
    )
    .filter((r) =>
      // Seeing a tender needs one of the two view permissions.
      r.permissions.some(
        (p) => p === PERMISSIONS.TENDER_VIEW_ALL || p === PERMISSIONS.TENDER_VIEW_ASSIGNED,
      ),
    )
    .map((r) => ({ id: r.id, name: r.name }))
}

const canManageNotes = (auth: TenantAuth) => auth.permissions.has(PERMISSIONS.TENDER_ASSIGN)

export async function listNotes(auth: TenantAuth, tenderId: string): Promise<TenderNotes> {
  const tender = await getVisibleTender(db, auth, tenderId)
  const people = await peopleWhoSee(db, auth.org.id, tender)
  const rows = await db
    .select({ note: tenderNotes, authorName: users.name })
    .from(tenderNotes)
    .leftJoin(users, eq(users.id, tenderNotes.authorId))
    .where(orgWhere(tenderNotes, auth.org.id, eq(tenderNotes.tenderId, tender.id)))
    .orderBy(desc(tenderNotes.createdAt), desc(tenderNotes.id))

  // Names of everyone mentioned, including people who can no longer see the tender.
  const mentionedIds = [...new Set(rows.flatMap((r) => r.note.mentions))]
  const names = new Map(people.map((p) => [p.id, p.name]))
  const missing = mentionedIds.filter((id) => !names.has(id))
  if (missing.length) {
    const more = await db
      .select({ id: users.id, name: users.name })
      .from(users)
      .where(orgWhere(users, auth.org.id, inArray(users.id, missing)))
    for (const m of more) names.set(m.id, m.name)
  }

  return {
    items: rows.map(({ note, authorName }) => toNote(auth, note, authorName, names)),
    mentionable: people.filter((p) => p.id !== auth.user.id),
  }
}

function toNote(
  auth: TenantAuth,
  note: typeof tenderNotes.$inferSelect,
  authorName: string | null,
  names: Map<string, string>,
): TenderNote {
  const mine = note.authorId === auth.user.id
  return {
    id: note.id,
    body: note.body,
    author: note.authorId ? { id: note.authorId, name: authorName ?? 'A removed user' } : null,
    mentions: note.mentions
      .filter((id) => names.has(id))
      .map((id) => ({ id, name: names.get(id)! })),
    createdAt: note.createdAt.toISOString(),
    editedAt: note.editedAt?.toISOString() ?? null,
    canEdit: mine,
    canDelete: mine || canManageNotes(auth),
  }
}

/** Notifies (and emails) the people newly named in a note. */
async function tellMentioned(
  conn: DbOrTx,
  auth: TenantAuth,
  tender: Tender,
  body: string,
  userIds: string[],
): Promise<void> {
  for (const userId of userIds) {
    if (userId === auth.user.id) continue
    await notify(conn, {
      organizationId: auth.org.id,
      userId,
      type: 'tender.mention',
      title: `${auth.user.name} mentioned you on ${tender.referenceNo}`,
      body,
      link: `/tenders/${tender.id}#notes`,
    })
    await emailUser(
      conn,
      auth.org,
      userId,
      'tender_mention',
      tenderMentionEmail(tender, auth.user.name, body),
    )
  }
}

async function checkedMentions(
  conn: DbOrTx,
  auth: TenantAuth,
  tender: Tender,
  ids: string[],
): Promise<string[]> {
  if (!ids.length) return []
  // Someone who can no longer see the tender is left out rather than refused:
  // they may have been unassigned while the note was being written.
  const allowed = new Set((await peopleWhoSee(conn, auth.org.id, tender)).map((p) => p.id))
  return [...new Set(ids)].filter((id) => allowed.has(id) && id !== auth.user.id)
}

async function namesOf(conn: DbOrTx, orgId: string, ids: string[]): Promise<Map<string, string>> {
  if (!ids.length) return new Map()
  const rows = await conn
    .select({ id: users.id, name: users.name })
    .from(users)
    .where(orgWhere(users, orgId, inArray(users.id, ids)))
  return new Map(rows.map((r) => [r.id, r.name]))
}

export async function addNote(
  auth: TenantAuth,
  tenderId: string,
  raw: TenderNoteInput,
): Promise<TenderNote> {
  const input = tenderNoteSchema.parse(raw)
  return db.transaction(async (tx) => {
    const tender = await getVisibleTender(tx, auth, tenderId)
    const mentions = await checkedMentions(tx, auth, tender, input.mentions)
    const id = crypto.randomUUID()
    await tx.insert(tenderNotes).values({
      id,
      organizationId: auth.org.id,
      tenderId: tender.id,
      authorId: auth.user.id,
      body: input.body,
      mentions,
    })
    await writeAudit(tx, {
      organizationId: auth.org.id,
      actorType: 'user',
      actorId: auth.user.id,
      action: 'tender.note_added',
      entity: 'tender',
      entityId: tender.id,
      details: { noteId: id, note: input.body.slice(0, 500), mentions: mentions.length },
    })
    await tellMentioned(tx, auth, tender, input.body, mentions)
    const [note] = await tx.select().from(tenderNotes).where(eq(tenderNotes.id, id))
    return toNote(auth, note!, auth.user.name, await namesOf(tx, auth.org.id, mentions))
  })
}

async function findNote(conn: DbOrTx, auth: TenantAuth, tenderId: string, noteId: string) {
  const tender = await getVisibleTender(conn, auth, tenderId)
  const [note] = await conn
    .select()
    .from(tenderNotes)
    .where(
      orgWhere(
        tenderNotes,
        auth.org.id,
        eq(tenderNotes.id, noteId),
        eq(tenderNotes.tenderId, tender.id),
      ),
    )
    .for('update')
  if (!note) throw notFound('NOTE_NOT_FOUND', 'This note was deleted')
  return { tender, note }
}

export async function editNote(
  auth: TenantAuth,
  tenderId: string,
  noteId: string,
  raw: TenderNoteInput,
): Promise<TenderNote> {
  const input = tenderNoteSchema.parse(raw)
  return db.transaction(async (tx) => {
    const { tender, note } = await findNote(tx, auth, tenderId, noteId)
    if (note.authorId !== auth.user.id)
      throw forbidden('NOT_YOUR_NOTE', 'Only the person who wrote a note can change it')
    const mentions = await checkedMentions(tx, auth, tender, input.mentions)
    await tx
      .update(tenderNotes)
      .set({ body: input.body, mentions, editedAt: new Date() })
      .where(and(eq(tenderNotes.id, note.id), eq(tenderNotes.organizationId, auth.org.id)))
    await writeAudit(tx, {
      organizationId: auth.org.id,
      actorType: 'user',
      actorId: auth.user.id,
      action: 'tender.note_edited',
      entity: 'tender',
      entityId: tender.id,
      details: { noteId: note.id, note: input.body.slice(0, 500) },
    })
    // Only people named for the first time hear about it.
    const added = mentions.filter((id) => !note.mentions.includes(id))
    await tellMentioned(tx, auth, tender, input.body, added)
    const [saved] = await tx.select().from(tenderNotes).where(eq(tenderNotes.id, note.id))
    return toNote(auth, saved!, auth.user.name, await namesOf(tx, auth.org.id, mentions))
  })
}

export async function deleteNote(
  auth: TenantAuth,
  tenderId: string,
  noteId: string,
): Promise<void> {
  await db.transaction(async (tx) => {
    const { tender, note } = await findNote(tx, auth, tenderId, noteId)
    if (note.authorId !== auth.user.id && !canManageNotes(auth)) {
      throw forbidden(
        'NOT_YOUR_NOTE',
        'Only the person who wrote a note, or an admin, can delete it',
      )
    }
    await tx
      .delete(tenderNotes)
      .where(and(eq(tenderNotes.id, note.id), eq(tenderNotes.organizationId, auth.org.id)))
    await writeAudit(tx, {
      organizationId: auth.org.id,
      actorType: 'user',
      actorId: auth.user.id,
      action: 'tender.note_deleted',
      entity: 'tender',
      entityId: tender.id,
      details: { noteId: note.id, note: note.body.slice(0, 500), authorId: note.authorId },
    })
  })
}
