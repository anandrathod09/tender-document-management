import {
  AlarmClock,
  Bell,
  CreditCard,
  FileStack,
  FileText,
  LifeBuoy,
  MoveRight,
  UserCheck,
  Wrench,
} from 'lucide-vue-next'
import type { Component } from 'vue'
import type { NotificationSummary } from '@tdm/shared'
import { downloadFile } from '@/services/files'
import { scrollToHash } from '@/utils/scrollToHash'
import type { Router } from 'vue-router'

/** An icon and its tint for each kind of notice. */
export function noticeIcon(type: string): { icon: Component; tone: string } {
  if (type === 'tender.assigned')
    return {
      icon: UserCheck,
      tone: 'bg-blue-50 text-blue-600 dark:bg-blue-500/15 dark:text-blue-400',
    }
  if (type === 'tender.moved')
    return {
      icon: MoveRight,
      tone: 'bg-blue-50 text-blue-600 dark:bg-blue-500/15 dark:text-blue-400',
    }
  if (type.startsWith('tender.deadline'))
    return {
      icon: AlarmClock,
      tone: 'bg-orange-50 text-orange-600 dark:bg-orange-500/15 dark:text-orange-400',
    }
  if (type === 'compliance.failed')
    return { icon: FileStack, tone: 'bg-red-50 text-red-600 dark:bg-red-500/15 dark:text-red-400' }
  if (type.startsWith('compliance.'))
    return {
      icon: FileStack,
      tone: 'bg-green-50 text-green-600 dark:bg-green-500/15 dark:text-green-400',
    }
  if (type === 'installation.document')
    return {
      icon: FileText,
      tone: 'bg-teal-50 text-teal-600 dark:bg-teal-500/15 dark:text-teal-400',
    }
  if (type.startsWith('installation.'))
    return { icon: Wrench, tone: 'bg-teal-50 text-teal-600 dark:bg-teal-500/15 dark:text-teal-400' }
  if (type.startsWith('ticket.'))
    return {
      icon: LifeBuoy,
      tone: 'bg-purple-50 text-purple-600 dark:bg-purple-500/15 dark:text-purple-400',
    }
  if (type.startsWith('billing.'))
    return {
      icon: CreditCard,
      tone: 'bg-gray-100 text-gray-600 dark:bg-white/10 dark:text-gray-300',
    }
  return { icon: Bell, tone: 'bg-gray-100 text-gray-600 dark:bg-white/10 dark:text-gray-300' }
}

/** Opens what a notice is about. Already there: goes to the section it points at. */
export async function openNotice(router: Router, n: NotificationSummary): Promise<void> {
  if (!n.link) return
  const here = router.currentRoute.value.fullPath === n.link
  await router.push(n.link)
  const hash = n.link.split('#')[1]
  if (here && hash) scrollToHash(`#${hash}`)
}

export async function downloadNotice(n: NotificationSummary): Promise<void> {
  if (n.fileId) await downloadFile(n.fileId)
}

/** "Today", "Yesterday" or the date, for grouping a long list. */
export function dayLabel(iso: string, now = new Date()): string {
  const d = new Date(iso)
  const start = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime()
  const days = Math.round((start(now) - start(d)) / 86_400_000)
  if (days === 0) return 'Today'
  if (days === 1) return 'Yesterday'
  return d.toLocaleDateString('en-IN', {
    weekday: days < 7 ? 'long' : undefined,
    day: 'numeric',
    month: 'short',
    year: d.getFullYear() === now.getFullYear() ? undefined : 'numeric',
  })
}

/** "5 min ago", "3 h ago", then the time or date. */
export function timeAgo(iso: string, now = Date.now()): string {
  const mins = Math.floor((now - Date.parse(iso)) / 60_000)
  if (mins < 1) return 'Just now'
  if (mins < 60) return `${mins} min ago`
  const hours = Math.floor(mins / 60)
  if (hours < 24) return `${hours} h ago`
  return new Date(iso).toLocaleString('en-IN', {
    day: 'numeric',
    month: 'short',
    hour: 'numeric',
    minute: '2-digit',
  })
}
