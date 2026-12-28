import type { ErrorSource } from '@tdm/shared'
import type { BadgeColor } from '@/utils/format'

/** How each kind of error is labelled in the owner panel. */
export const SOURCE_LABEL: Record<ErrorSource, { label: string; color: BadgeColor }> = {
  request: { label: 'Page or action', color: 'error' },
  job: { label: 'Background job', color: 'warning' },
  scheduler: { label: 'Scheduled task', color: 'warning' },
  process: { label: 'Server', color: 'error' },
}
