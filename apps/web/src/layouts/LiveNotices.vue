<script setup lang="ts">
import { Download, LoaderCircle, X } from 'lucide-vue-next'
import { onBeforeUnmount, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import type { NotificationSummary } from '@tdm/shared'
import { downloadNotice, noticeIcon, openNotice } from '@/features/notifications/noticeUi'
import { useNotificationsStore } from '@/stores/notifications'

/**
 * A small pop-up in the corner when a notice arrives while the app is open.
 * It goes away after a few seconds (not while the pointer is on it); the
 * notice stays in the bell either way.
 */
const SHOW_MS = 8000
const store = useNotificationsStore()
const router = useRouter()
const timers = new Map<string, ReturnType<typeof setTimeout>>()
const paused = ref(false)
const downloading = ref<string | null>(null)

function schedule(id: string) {
  clearTimeout(timers.get(id))
  timers.set(
    id,
    setTimeout(() => {
      if (paused.value) return schedule(id)
      dismiss(id)
    }, SHOW_MS),
  )
}

function dismiss(id: string) {
  clearTimeout(timers.get(id))
  timers.delete(id)
  store.dismiss(id)
}

watch(
  () => store.popups.map((n) => n.id),
  (ids) => {
    for (const id of ids) if (!timers.has(id)) schedule(id)
  },
)

async function open(n: NotificationSummary) {
  dismiss(n.id)
  await store.markRead([n.id]).catch(() => undefined)
  await openNotice(router, n)
}

async function download(n: NotificationSummary) {
  downloading.value = n.id
  try {
    await downloadNotice(n)
    await store.markRead([n.id]).catch(() => undefined)
    dismiss(n.id)
  } catch {
    // The bell shows the reason when they try again there.
    void open(n)
  } finally {
    downloading.value = null
  }
}

onBeforeUnmount(() => {
  for (const t of timers.values()) clearTimeout(t)
})
</script>

<template>
  <div
    class="pointer-events-none fixed inset-x-4 bottom-4 z-99999 flex flex-col items-end gap-3 sm:inset-x-auto sm:right-6 sm:bottom-6 sm:w-[360px]"
    aria-live="polite"
    aria-atomic="false"
    @mouseenter="paused = true"
    @mouseleave="paused = false"
  >
    <TransitionGroup
      enter-from-class="translate-y-2 opacity-0"
      enter-active-class="transition duration-200 ease-out motion-reduce:transition-none"
      leave-active-class="transition duration-150 ease-in motion-reduce:transition-none"
      leave-to-class="opacity-0"
    >
      <div
        v-for="n in store.popups"
        :key="n.id"
        role="status"
        class="pointer-events-auto w-full rounded-2xl border border-gray-200 bg-white p-4 shadow-theme-lg dark:border-gray-800 dark:bg-gray-900"
      >
        <div class="flex items-start gap-3">
          <span
            :class="[
              'flex size-9 shrink-0 items-center justify-center rounded-full',
              noticeIcon(n.type).tone,
            ]"
            aria-hidden="true"
          >
            <component :is="noticeIcon(n.type).icon" class="size-4" />
          </span>
          <div class="min-w-0 flex-1">
            <p class="text-theme-sm font-medium text-gray-800 dark:text-white/90">{{ n.title }}</p>
            <p
              v-if="n.body"
              class="mt-0.5 line-clamp-2 text-theme-xs text-gray-500 dark:text-gray-400"
            >
              {{ n.body }}
            </p>
            <div class="mt-2.5 flex flex-wrap gap-2">
              <button
                v-if="n.link"
                type="button"
                class="rounded-md bg-brand-500 px-3 py-1.5 text-theme-xs font-medium text-white hover:bg-brand-600"
                @click="open(n)"
              >
                Open
              </button>
              <button
                v-if="n.fileId"
                type="button"
                class="inline-flex items-center gap-1.5 rounded-md border border-gray-200 px-3 py-1.5 text-theme-xs font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-60 dark:border-gray-700 dark:text-gray-300 dark:hover:bg-white/5"
                :disabled="downloading === n.id"
                @click="download(n)"
              >
                <LoaderCircle
                  v-if="downloading === n.id"
                  class="size-3.5 animate-spin"
                  aria-hidden="true"
                />
                <Download v-else class="size-3.5" aria-hidden="true" />
                Download
              </button>
            </div>
          </div>
          <button
            type="button"
            class="-mt-1 -mr-1 flex size-8 shrink-0 items-center justify-center rounded-lg text-gray-400 hover:bg-gray-100 hover:text-gray-600 dark:hover:bg-white/10 dark:hover:text-gray-200"
            :aria-label="`Close: ${n.title}`"
            @click="dismiss(n.id)"
          >
            <X class="size-4" aria-hidden="true" />
          </button>
        </div>
      </div>
    </TransitionGroup>
  </div>
</template>
