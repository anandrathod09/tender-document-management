import type { Response } from 'express'

/**
 * Live notifications: each signed-in browser keeps one stream open
 * (GET /api/notifications/stream) and is told "changed" when that person's
 * notifications change. The browser then reloads its list, so the stream
 * never carries the notices themselves, and a person can only learn of
 * their own.
 *
 * A notice is often added inside a transaction that has not been saved
 * yet, so the nudge goes out twice: right after, and again a little later.
 * Reloading twice is harmless.
 *
 * The streams live in this process. The API, the background jobs and the
 * reminders all run in one process, so every notice reaches them.
 */

/** Open streams of each user. */
const streams = new Map<string, Set<Response>>()
/** Users with a nudge already on its way, so a burst of notices sends one. */
const pending = new Map<string, ReturnType<typeof setTimeout>[]>()

/** A person rarely needs more; the oldest goes when another opens. */
export const MAX_STREAMS_PER_USER = 5
/** When the second nudge goes out, for notices saved by slower transactions. */
export const LATE_NUDGE_MS = 2_500

export function addStream(userId: string, res: Response): () => void {
  const mine = streams.get(userId) ?? new Set<Response>()
  if (mine.size >= MAX_STREAMS_PER_USER) {
    const oldest = mine.values().next().value
    if (oldest) {
      mine.delete(oldest)
      oldest.end()
    }
  }
  mine.add(res)
  streams.set(userId, mine)
  return () => {
    mine.delete(res)
    if (!mine.size) streams.delete(userId)
  }
}

function send(userId: string) {
  for (const res of streams.get(userId) ?? []) res.write('event: changed\ndata: {}\n\n')
}

/** Tells the person's open browsers that their notifications changed. */
export function nudge(userId: string): void {
  if (!streams.has(userId) || pending.has(userId)) return
  pending.set(userId, [
    setTimeout(() => send(userId), 250),
    setTimeout(() => {
      pending.delete(userId)
      send(userId)
    }, LATE_NUDGE_MS),
  ])
}

/** Number of open streams (for tests and health checks). */
export function openStreams(userId?: string): number {
  if (userId) return streams.get(userId)?.size ?? 0
  let n = 0
  for (const s of streams.values()) n += s.size
  return n
}
