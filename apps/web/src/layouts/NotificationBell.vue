<script setup lang="ts">
import { Bell, Download, LoaderCircle } from 'lucide-vue-next'
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import type { NotificationSummary } from '@tdm/shared'
import { downloadNotice, noticeIcon, openNotice, timeAgo } from '@/features/notifications/noticeUi'
import { errorMessage } from '@/services/api'
import { useNotificationsStore } from '@/stores/notifications'

/**
 * The bell: the latest 30 notices. New ones arrive live (see the
 * notifications store); "See all" opens the full history.
 */
const router = useRouter()
const store = useNotificationsStore()
const list = computed(() => store.list)
const open = ref(false)
const root = ref<HTMLElement | null>(null)

async function markItemRead(n: NotificationSummary) {
  if (!n.read) await store.markRead([n.id]).catch(() => undefined)
}

async function openItem(n: NotificationSummary) {
  open.value = false
  await markItemRead(n)
  await openNotice(router, n)
}

// Downloads the file a notice is about (a ready PDF) without leaving the page.
const downloading = ref<string | null>(null)
const downloadError = ref<{ id: string; message: string } | null>(null)
async function download(n: NotificationSummary) {
  if (!n.fileId || downloading.value) return
  downloading.value = n.id
  downloadError.value = null
  try {
    await downloadNotice(n)
    await markItemRead(n)
  } catch (err) {
    downloadError.value = { id: n.id, message: errorMessage(err) }
  } finally {
    downloading.value = null
  }
}

function seeAll() {
  open.value = false
  void router.push('/notifications')
}

function toggle() {
  open.value = !open.value
  if (open.value) void store.load()
}

function onClickOutside(e: MouseEvent) {
  // Clicks made by code (the hidden link a download uses) keep the list open.
  if (!e.isTrusted) return
  // The path at the time of the click: the clicked icon may already be swapped for a spinner.
  if (root.value && !e.composedPath().includes(root.value)) open.value = false
}

onMounted(() => {
  // The bell lives as long as the signed-in app, so it starts and stops the live updates.
  store.start()
  document.addEventListener('click', onClickOutside)
})
onBeforeUnmount(() => {
  store.stop()
  document.removeEventListener('click', onClickOutside)
})
</script>

<template>
  <div ref="root" class="relative">
    <button
      type="button"
      class="relative flex size-11 items-center justify-center rounded-full border border-gray-200 text-gray-500 transition-colors hover:bg-gray-100 hover:text-gray-700 dark:border-gray-800 dark:bg-gray-900 dark:text-gray-400 dark:hover:bg-gray-800 dark:hover:text-white"
      :aria-label="list.unread ? `Notifications, ${list.unread} unread` : 'Notifications'"
      :aria-expanded="open"
      @click="toggle"
    >
      <Bell class="size-5" aria-hidden="true" />
      <span
        v-if="list.unread"
        class="absolute -top-0.5 -right-0.5 flex h-5 min-w-5 items-center justify-center rounded-full bg-error-500 px-1 text-[11px] font-semibold text-white"
      >
        {{ list.unread > 9 ? '9+' : list.unread }}
      </span>
    </button>

    <div
      v-if="open"
      class="fixed inset-x-4 top-18 z-99999 rounded-2xl border border-gray-200 bg-white shadow-theme-lg sm:absolute sm:inset-x-auto sm:top-auto sm:right-0 sm:mt-4 sm:w-[360px] dark:border-gray-800 dark:bg-gray-900"
    >
      <div
        class="flex items-center justify-between border-b border-gray-100 px-4 py-3 dark:border-gray-800"
      >
        <p class="text-sm font-semibold text-gray-800 dark:text-white/90">
          Notifications
          <span v-if="list.unread" class="font-normal text-gray-500 dark:text-gray-400">
            · {{ list.unread }} unread</span
          >
        </p>
        <button
          v-if="list.unread"
          type="button"
          class="text-theme-xs font-medium text-brand-500 hover:text-brand-600"
          @click="store.markRead('all')"
        >
          Mark all as read
        </button>
      </div>
      <ul class="custom-scrollbar max-h-96 overflow-y-auto">
        <li
          v-for="n in list.items"
          :key="n.id"
          :class="[
            'flex items-start hover:bg-gray-50 dark:hover:bg-white/5',
            !n.read && 'bg-brand-25 dark:bg-brand-500/5',
          ]"
        >
          <button
            type="button"
            class="flex min-w-0 flex-1 gap-3 py-3 pl-4 text-left"
            :class="n.fileId ? 'pr-2' : 'pr-4'"
            @click="openItem(n)"
          >
            <span
              :class="[
                'flex size-8 shrink-0 items-center justify-center rounded-full',
                noticeIcon(n.type).tone,
              ]"
              aria-hidden="true"
            >
              <component :is="noticeIcon(n.type).icon" class="size-4" />
            </span>
            <span class="min-w-0 flex-1">
              <span class="flex items-start gap-2">
                <span
                  class="min-w-0 flex-1 text-theme-sm font-medium text-gray-800 dark:text-white/90"
                  >{{ n.title }}</span
                >
                <span
                  v-if="!n.read"
                  class="mt-1.5 size-2 shrink-0 rounded-full bg-brand-500"
                  aria-label="Unread"
                />
              </span>
              <span
                v-if="n.body"
                class="line-clamp-2 block text-theme-xs text-gray-500 dark:text-gray-400"
                >{{ n.body }}</span
              >
              <span class="mt-0.5 block text-theme-xs text-gray-400">{{
                timeAgo(n.createdAt)
              }}</span>
              <span
                v-if="downloadError?.id === n.id"
                class="mt-0.5 block text-theme-xs text-error-600 dark:text-error-400"
                role="alert"
                >{{ downloadError.message }}</span
              >
            </span>
          </button>
          <button
            v-if="n.fileId"
            type="button"
            class="mt-2.5 mr-3 flex size-9 shrink-0 items-center justify-center rounded-lg border border-gray-200 text-gray-500 transition-colors hover:bg-white hover:text-brand-600 disabled:opacity-60 dark:border-gray-700 dark:text-gray-400 dark:hover:bg-gray-800 dark:hover:text-white"
            :aria-label="`Download the file: ${n.title}`"
            title="Download"
            :disabled="downloading === n.id"
            @click="download(n)"
          >
            <LoaderCircle
              v-if="downloading === n.id"
              class="size-4 animate-spin"
              aria-hidden="true"
            />
            <Download v-else class="size-4" aria-hidden="true" />
          </button>
        </li>
        <li v-if="!list.items.length" class="px-4 py-8 text-center text-sm text-gray-500">
          No notifications yet.
        </li>
      </ul>
      <button
        type="button"
        class="block w-full rounded-b-2xl border-t border-gray-100 px-4 py-3 text-center text-theme-sm font-medium text-brand-500 hover:bg-gray-50 hover:text-brand-600 dark:border-gray-800 dark:hover:bg-white/5"
        @click="seeAll"
      >
        See all notifications
      </button>
    </div>
  </div>
</template>
