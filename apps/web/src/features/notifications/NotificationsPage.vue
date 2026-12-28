<script setup lang="ts">
import { Bell, CheckCheck, Download, LoaderCircle } from 'lucide-vue-next'
import { computed, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import type { NotificationList, NotificationSummary } from '@tdm/shared'
import EmptyState from '@/components/ui/EmptyState.vue'
import UiAlert from '@/components/ui/UiAlert.vue'
import UiButton from '@/components/ui/UiButton.vue'
import UiCard from '@/components/ui/UiCard.vue'
import UiPagination from '@/components/ui/UiPagination.vue'
import { api, errorMessage } from '@/services/api'
import { useNotificationsStore } from '@/stores/notifications'
import { dayLabel, downloadNotice, noticeIcon, openNotice, timeAgo } from './noticeUi'

/**
 * Every notification the person has had, newest first, grouped by day.
 * All or only the unread ones; it updates by itself when a new one arrives.
 */
const route = useRoute()
const router = useRouter()
const store = useNotificationsStore()

const PAGE_SIZES = [5, 10, 20, 50]
const onlyUnread = computed(() => route.query.show === 'unread')
const pageNo = computed(() => Math.max(1, Number(route.query.page) || 1))
const pageSize = computed(() => {
  const n = Number(route.query.size)
  return PAGE_SIZES.includes(n) ? n : 20
})

const page = ref<NotificationList | null>(null)
const loading = ref(false)
const error = ref('')
const downloading = ref<string | null>(null)

async function load() {
  loading.value = true
  try {
    const params: Record<string, string | number> = { page: pageNo.value, pageSize: pageSize.value }
    if (onlyUnread.value) params.unread = '1'
    page.value = (await api.get<NotificationList>('/notifications', { params })).data
    error.value = ''
  } catch (err) {
    error.value = errorMessage(err)
  } finally {
    loading.value = false
  }
}
onMounted(load)
watch(() => [route.query.show, route.query.page, route.query.size], load)
// A notice arrived or was read elsewhere (the bell, another tab).
watch(() => store.version, load)

function setQuery(changes: Record<string, string | undefined>) {
  void router.replace({ query: { ...route.query, ...changes } })
}

/** The page's notices with a day heading before the first of each day. */
const groups = computed(() => {
  const out: { day: string; items: NotificationSummary[] }[] = []
  for (const n of page.value?.items ?? []) {
    const day = dayLabel(n.createdAt)
    const last = out[out.length - 1]
    if (last?.day === day) last.items.push(n)
    else out.push({ day, items: [n] })
  }
  return out
})

async function open(n: NotificationSummary) {
  if (!n.read) await store.markRead([n.id]).catch(() => undefined)
  await openNotice(router, n)
}

async function markRead(n: NotificationSummary) {
  try {
    await store.markRead([n.id])
  } catch (err) {
    error.value = errorMessage(err)
  }
}

async function markAll() {
  try {
    await store.markRead('all')
  } catch (err) {
    error.value = errorMessage(err)
  }
}

async function download(n: NotificationSummary) {
  downloading.value = n.id
  try {
    await downloadNotice(n)
    if (!n.read) await store.markRead([n.id]).catch(() => undefined)
  } catch (err) {
    error.value = errorMessage(err)
  } finally {
    downloading.value = null
  }
}

const tab = (active: boolean) => [
  'rounded-md px-3 py-1.5 text-theme-sm font-medium transition-colors',
  active
    ? 'bg-white text-gray-900 shadow-theme-xs dark:bg-gray-800 dark:text-white'
    : 'text-gray-500 hover:text-gray-900 dark:text-gray-400 dark:hover:text-white',
]
</script>

<template>
  <div>
    <UiAlert v-if="error" class="mb-4">{{ error }}</UiAlert>

    <UiCard
      flush
      :level="1"
      title="Notifications"
      :icon="Bell"
      subtitle="Everything the app has told you, newest first. New ones appear by themselves."
    >
      <template #header>
        <div
          class="inline-flex rounded-lg bg-gray-100 p-0.5 dark:bg-gray-900"
          role="group"
          aria-label="Show"
        >
          <button
            type="button"
            :class="tab(!onlyUnread)"
            :aria-pressed="!onlyUnread"
            @click="setQuery({ show: undefined, page: undefined })"
          >
            All
          </button>
          <button
            type="button"
            :class="tab(onlyUnread)"
            :aria-pressed="onlyUnread"
            @click="setQuery({ show: 'unread', page: undefined })"
          >
            Unread<template v-if="store.list.unread"> · {{ store.list.unread }}</template>
          </button>
        </div>
        <UiButton v-if="store.list.unread" size="sm" variant="secondary" @click="markAll">
          <CheckCheck class="size-4" aria-hidden="true" /> Mark all as read
        </UiButton>
      </template>

      <div v-if="loading && !page" class="flex justify-center py-12" role="status">
        <LoaderCircle class="size-6 animate-spin text-brand-500" aria-label="Loading" />
      </div>

      <EmptyState
        v-else-if="page && !page.items.length"
        :icon="Bell"
        :title="onlyUnread ? 'Nothing unread' : 'No notifications yet'"
        :description="
          onlyUnread
            ? 'You have read everything. New notices will show up here.'
            : 'Assignments, deadline reminders, ready PDFs and other updates will show up here.'
        "
      />

      <template v-else-if="page">
        <section v-for="g in groups" :key="g.day" :aria-label="g.day">
          <h2
            class="border-b border-gray-100 bg-gray-50 px-4 py-2 text-theme-xs font-semibold tracking-wide text-gray-500 uppercase sm:px-6 dark:border-gray-800 dark:bg-white/[0.02] dark:text-gray-400"
          >
            {{ g.day }}
          </h2>
          <ul class="divide-y divide-gray-100 dark:divide-gray-800">
            <li
              v-for="n in g.items"
              :key="n.id"
              :class="[
                'flex items-start gap-3 px-4 py-3 sm:px-6',
                !n.read && 'bg-brand-25 dark:bg-brand-500/5',
              ]"
            >
              <span
                :class="[
                  'mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-full',
                  noticeIcon(n.type).tone,
                ]"
                aria-hidden="true"
              >
                <component :is="noticeIcon(n.type).icon" class="size-4" />
              </span>
              <button
                type="button"
                class="min-w-0 flex-1 text-left disabled:cursor-default"
                :disabled="!n.link"
                @click="open(n)"
              >
                <span class="flex items-start gap-2">
                  <span
                    :class="[
                      'min-w-0 flex-1 text-theme-sm text-gray-800 dark:text-white/90',
                      n.read ? 'font-normal' : 'font-semibold',
                    ]"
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
                  class="mt-0.5 block text-theme-xs text-gray-500 dark:text-gray-400"
                  >{{ n.body }}</span
                >
                <span class="mt-0.5 block text-theme-xs text-gray-400">{{
                  timeAgo(n.createdAt)
                }}</span>
              </button>
              <div class="flex shrink-0 items-center gap-1">
                <button
                  v-if="n.fileId"
                  type="button"
                  class="flex size-9 items-center justify-center rounded-lg border border-gray-200 text-gray-500 hover:bg-white hover:text-brand-600 disabled:opacity-60 dark:border-gray-700 dark:text-gray-400 dark:hover:bg-gray-800 dark:hover:text-white"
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
                <button
                  v-if="!n.read"
                  type="button"
                  class="hidden h-9 rounded-lg px-2.5 text-theme-xs font-medium text-brand-500 hover:bg-brand-50 hover:text-brand-600 sm:block dark:hover:bg-brand-500/10"
                  @click="markRead(n)"
                >
                  Mark as read
                </button>
              </div>
            </li>
          </ul>
        </section>
      </template>

      <template v-if="page && page.total > 0" #footer>
        <UiPagination
          :page="page.page"
          :page-size="page.pageSize"
          :total="page.total"
          :shown="page.items.length"
          noun="notifications"
          :page-sizes="PAGE_SIZES"
          @change="(p) => setQuery({ page: p > 1 ? String(p) : undefined })"
          @page-size="(s) => setQuery({ size: String(s), page: undefined })"
        />
      </template>
    </UiCard>
  </div>
</template>
