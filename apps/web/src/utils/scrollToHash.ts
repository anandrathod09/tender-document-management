const HIGHLIGHT = [
  'ring-2',
  'ring-brand-500',
  'ring-offset-2',
  'ring-offset-white',
  'dark:ring-offset-gray-900',
]

let pending: ReturnType<typeof setInterval> | undefined

/**
 * Scrolls to the section a link points at (`#compliance`, `#consignee-<id>`)
 * and outlines it for a moment. Sections that load on their own after the
 * page opens may not be there yet, so it keeps looking for a few seconds.
 */
export function scrollToHash(hash: string, waitMs = 6000): void {
  clearInterval(pending)
  const id = decodeURIComponent(hash.replace(/^#/, ''))
  if (!id) return
  const started = Date.now()
  const tryScroll = () => {
    const el = document.getElementById(id)
    if (!el) return Date.now() - started > waitMs
    // Keep it clear of the sticky header.
    const header = document.querySelector('header')?.getBoundingClientRect().height ?? 0
    const top = el.getBoundingClientRect().top + window.scrollY - header - 16
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    window.scrollTo({ top: Math.max(0, top), behavior: reduce ? 'auto' : 'smooth' })
    el.classList.add(...HIGHLIGHT)
    setTimeout(() => el.classList.remove(...HIGHLIGHT), 2500)
    return true
  }
  if (tryScroll()) return
  pending = setInterval(() => {
    if (tryScroll()) clearInterval(pending)
  }, 150)
}
