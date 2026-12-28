import { z } from 'zod'

/** Longest note, in characters. */
export const NOTE_MAX_LENGTH = 2000

/**
 * A note on a tender. `mentions` are the people named with @ in it; they get
 * a notification. Only people who can see the tender can be named.
 */
export const tenderNoteSchema = z.object({
  body: z
    .string()
    .trim()
    .min(1, 'Write a note first')
    .max(NOTE_MAX_LENGTH, `Keep the note under ${NOTE_MAX_LENGTH} characters`),
  mentions: z.array(z.uuid()).max(20).default([]),
})
export type TenderNoteInput = z.input<typeof tenderNoteSchema>

export interface NotePerson {
  id: string
  name: string
}

export interface TenderNote {
  id: string
  body: string
  author: NotePerson | null
  mentions: NotePerson[]
  createdAt: string
  editedAt: string | null
  /** The author can change their own note. */
  canEdit: boolean
  /** The author, or someone who assigns tenders, can delete it. */
  canDelete: boolean
}

export interface TenderNotes {
  /** Newest first. */
  items: TenderNote[]
  /** People who can be named with @: those who can see this tender, except you. */
  mentionable: NotePerson[]
}

/**
 * Splits a note into plain text and @mentions of the given people, so the
 * names can be shown highlighted. Longer names are tried first, so
 * "@Ravi Kumar" wins over "@Ravi".
 */
export function splitMentions(
  body: string,
  people: readonly NotePerson[],
): { text: string; person?: NotePerson }[] {
  const named = [...people].filter((p) => p.name).sort((a, b) => b.name.length - a.name.length)
  const out: { text: string; person?: NotePerson }[] = []
  let plain = ''
  let i = 0
  while (i < body.length) {
    if (body[i] === '@') {
      const person = named.find(
        (p) =>
          body.startsWith(p.name, i + 1) &&
          !/[\p{L}\p{N}]/u.test(body[i + 1 + p.name.length] ?? ''),
      )
      if (person) {
        if (plain) out.push({ text: plain })
        plain = ''
        out.push({ text: `@${person.name}`, person })
        i += person.name.length + 1
        continue
      }
    }
    plain += body[i]
    i++
  }
  if (plain) out.push({ text: plain })
  return out
}
