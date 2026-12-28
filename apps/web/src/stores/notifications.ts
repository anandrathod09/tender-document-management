import { defineStore } from 'pinia'
import { ref } from 'vue'
import type { NotificationList, NotificationSummary } from '@tdm/shared'
import { api, getAccessToken, refreshSession } from '@/services/api'

/**
 * The signed-in person's notifications, shared by the bell, the pop-ups and
 * the All notifications page.
 *
 * Live updates: one tab per browser holds a stream to the server (chosen
 * with a browser lock) and tells the other tabs over a broadcast channel,
 * so ten open tabs still use one connection. When the stream says
 * "changed", the list is reloaded. If the stream drops it reconnects and
 * catches up; a slow check every few minutes is the safety net.
 */

const LOCK = 'tdm-live-notifications'
const CHANNEL = 'tdm-notifications'
/** The safety net, in case a stream quietly stops. */
const SLOW_CHECK_MS = 5 * 60_000
/** Most pop-ups shown at once. */
const MAX_POPUPS = 3

export const useNotificationsStore = defineStore('notifications', () => {
  const list = ref<NotificationList>({ items: [], unread: 0, total: 0, page: 1, pageSize: 30 })
  /** Goes up on every reload, so other views (the All page) can reload too. */
  const version = ref(0)
  /** New notices that arrived while the app was open, shown as pop-ups. */
  const popups = ref<NotificationSummary[]>([])
  const live = ref(false)

  let started = false
  let loadedOnce = false
  const seen = new Set<string>()
  let channel: BroadcastChannel | null = null
  let slowTimer: ReturnType<typeof setInterval> | undefined
  /** Set while this tab holds the stream. */
  let stopStream: (() => void) | null = null
  let waitForLock: AbortController | null = null
  let releaseLock: (() => void) | null = null

  async function load() {
    try {
      const data = (await api.get<NotificationList>('/notifications')).data
      const fresh = loadedOnce ? data.items.filter((n) => !n.read && !seen.has(n.id)) : []
      for (const n of data.items) seen.add(n.id)
      list.value = data
      loadedOnce = true
      version.value++
      if (fresh.length && document.visibilityState === 'visible') {
        popups.value = [...fresh.reverse(), ...popups.value]
          .filter((n, i, all) => all.findIndex((x) => x.id === n.id) === i)
          .slice(0, MAX_POPUPS)
      }
    } catch {
      // Signed out or offline: keep what we have.
    }
  }

  function changed() {
    void load()
    channel?.postMessage('changed')
  }

  async function markRead(ids: string[] | 'all') {
    await api.post('/notifications/read', { ids })
    const all = ids === 'all'
    const marked = list.value.items.filter((n) => !n.read && (all || ids.includes(n.id))).length
    list.value = {
      ...list.value,
      items: list.value.items.map((n) => (all || ids.includes(n.id) ? { ...n, read: true } : n)),
      unread: all ? 0 : Math.max(0, list.value.unread - marked),
    }
    popups.value = popups.value.filter((n) => !all && !ids.includes(n.id))
    version.value++
    channel?.postMessage('changed')
  }

  function dismiss(id: string) {
    popups.value = popups.value.filter((n) => n.id !== id)
  }

  /** Reads the stream until it ends; returns how it ended. */
  async function readStream(signal: AbortSignal): Promise<'ended' | 'unauthorized' | 'failed'> {
    const token = getAccessToken()
    if (!token) return 'unauthorized'
    let res: Response
    try {
      res = await fetch('/api/notifications/stream', {
        headers: { Authorization: `Bearer ${token}`, Accept: 'text/event-stream' },
        credentials: 'same-origin',
        signal,
      })
    } catch {
      return 'failed'
    }
    if (res.status === 401) return 'unauthorized'
    if (!res.ok || !res.body) return 'failed'
    live.value = true
    // Anything that happened while not connected.
    void load()
    const reader = res.body.pipeThrough(new TextDecoderStream()).getReader()
    let buffer = ''
    try {
      for (;;) {
        const { value, done } = await reader.read()
        if (done) return 'ended'
        buffer += value
        const messages = buffer.split('\n\n')
        buffer = messages.pop() ?? ''
        if (messages.some((m) => /^event: changed$/m.test(m))) changed()
      }
    } catch {
      return signal.aborted ? 'ended' : 'failed'
    } finally {
      live.value = false
    }
  }

  /** Keeps a stream open, reconnecting with a growing pause after failures. */
  function runStream(): () => void {
    const abort = new AbortController()
    void (async () => {
      let failures = 0
      while (!abort.signal.aborted) {
        const how = await readStream(abort.signal)
        if (abort.signal.aborted) break
        if (how === 'unauthorized') {
          try {
            await refreshSession()
          } catch {
            break // Signed out: the app takes them to the sign-in page.
          }
          continue
        }
        // A normal end (the sign-in it used is about to expire) reconnects at once.
        failures = how === 'ended' ? 0 : failures + 1
        const wait = failures ? Math.min(30_000, 2_000 * 2 ** (failures - 1)) : 0
        await new Promise((r) => setTimeout(r, wait))
      }
    })()
    return () => abort.abort()
  }

  function onVisible() {
    if (document.visibilityState === 'visible') void load()
  }

  /** Called when the signed-in app opens. */
  function start() {
    if (started) return
    started = true
    void load()
    if ('BroadcastChannel' in window) {
      channel = new BroadcastChannel(CHANNEL)
      channel.onmessage = () => void load()
    }
    if (navigator.locks) {
      // Waits its turn: the tab holding the lock keeps the stream; when it closes, the next tab takes over.
      waitForLock = new AbortController()
      void navigator.locks
        .request(LOCK, { signal: waitForLock.signal }, () => {
          stopStream = runStream()
          return new Promise<void>((resolve) => (releaseLock = resolve))
        })
        .catch(() => undefined) // Stopped while still waiting.
    } else {
      stopStream = runStream()
    }
    slowTimer = setInterval(() => void load(), SLOW_CHECK_MS)
    document.addEventListener('visibilitychange', onVisible)
  }

  /** Called when the signed-in app closes (sign out). */
  function stop() {
    if (!started) return
    started = false
    waitForLock?.abort()
    waitForLock = null
    stopStream?.()
    stopStream = null
    releaseLock?.()
    releaseLock = null
    channel?.close()
    channel = null
    clearInterval(slowTimer)
    document.removeEventListener('visibilitychange', onVisible)
    loadedOnce = false
    seen.clear()
    popups.value = []
  }

  return { list, version, popups, live, load, markRead, dismiss, start, stop }
})
