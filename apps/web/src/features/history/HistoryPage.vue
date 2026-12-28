<script setup lang="ts">
import {
  Building2,
  CreditCard,
  FileX,
  FileText,
  History,
  LifeBuoy,
  LoaderCircle,
  Search,
  Settings,
  Users,
  Wrench,
  X,
} from 'lucide-vue-next'
import { computed, onMounted, ref, watch, type Component } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import {
  HISTORY_CATEGORIES,
  HISTORY_CATEGORY_LABELS,
  PERMISSIONS,
  type HistoryCategory,
  type HistoryEntry,
  type HistoryList,
  type UserSummary,
} from '@tdm/shared'
import EmptyState from '@/components/ui/EmptyState.vue'
import UiAlert from '@/components/ui/UiAlert.vue'
import UiButton from '@/components/ui/UiButton.vue'
import UiCard from '@/components/ui/UiCard.vue'
import UiPagination from '@/components/ui/UiPagination.vue'
import UiSelect from '@/components/ui/UiSelect.vue'
import { dayLabel } from '@/features/notifications/noticeUi'
import { api, errorMessage } from '@/services/api'
import { useAuthStore } from '@/stores/auth'

/**
 * Who did what in the workspace, newest first: tender moves and
 * assignments, imports, users and sign-ins, settings, billing, tickets.
 * The filters live in the address, so a filtered view can be shared.
 */
const route = useRoute()
const router = useRouter()
const auth = useAuthStore()

const PAGE_SIZES = [5, 10, 20, 50]
const str = (v: unknown) => (typeof v === 'string' ? v : '')
const category = computed(() => str(route.query.kind) as HistoryCategory | '')
const person = computed(() => str(route.query.person))
const from = computed(() => str(route.query.from))
const to = computed(() => str(route.query.to))
const pageNo = computed(() => Math.max(1, Number(route.query.page) || 1))
const pageSize = computed(() => {
  const n = Number(route.query.size)
  return PAGE_SIZES.includes(n) ? n : 20
})

const q = ref(str(route.query.q))
const list = ref<HistoryList | null>(null)
const loading = ref(false)
const error = ref('')
const people = ref<UserSummary[]>([])

async function load() {
  loading.value = true
  try {
    const params: Record<string, string | number> = { page: pageNo.value, pageSize: pageSize.value }
    if (category.value) params.category = category.value
    if (person.value) params.userId = person.value
    if (from.value) params.from = from.value
    if (to.value) params.to = to.value
    const words = str(route.query.q).trim()
    if (words) params.q = words
    list.value = (await api.get<HistoryList>('/history', { params })).data
    error.value = ''
  } catch (err) {
    error.value = errorMessage(err)
  } finally {
    loading.value = false
  }
}

onMounted(async () => {
  await load()
  if (auth.can(PERMISSIONS.USER_MANAGE)) {
    people.value = (await api.get<UserSummary[]>('/users').catch(() => ({ data: [] }))).data
  }
})
watch(() => route.query, load)

function setQuery(changes: Record<string, string | undefined>) {
  const query: Record<string, string> = {}
  for (const [k, v] of Object.entries({ ...route.query, ...changes, page: changes.page })) {
    if (typeof v === 'string' && v) query[k] = v
  }
  void router.replace({ query })
}

// Search as you type, a moment after the last key.
let timer: ReturnType<typeof setTimeout> | undefined
watch(q, (v) => {
  clearTimeout(timer)
  timer = setTimeout(() => setQuery({ q: v.trim() || undefined }), 350)
})

const filtered = computed(
  () => !!(category.value || person.value || from.value || to.value || str(route.query.q)),
)
function clearFilters() {
  q.value = ''
  void router.replace({ query: route.query.size ? { size: route.query.size } : {} })
}

const categoryOptions = computed(() => [
  { value: '', label: 'Everything' },
  ...HISTORY_CATEGORIES.map((c) => ({ value: c, label: HISTORY_CATEGORY_LABELS[c] })),
])
const personOptions = computed(() => [
  { value: '', label: 'Anyone' },
  ...people.value
    .map((u) => ({ value: u.id, label: u.name }))
    .sort((a, b) => a.label.localeCompare(b.label)),
])

const ICONS: Record<HistoryCategory, { icon: Component; tone: string }> = {
  tenders: { icon: FileText, tone: 'bg-brand-50 text-brand-500 dark:bg-brand-500/15' },
  installation: { icon: Wrench, tone: 'bg-orange-50 text-orange-500 dark:bg-orange-500/15' },
  tickets: {
    icon: LifeBuoy,
    tone: 'bg-blue-light-50 text-blue-light-500 dark:bg-blue-light-500/15',
  },
  users: { icon: Users, tone: 'bg-success-50 text-success-600 dark:bg-success-500/15' },
  settings: {
    icon: Settings,
    tone: 'bg-gray-100 text-gray-600 dark:bg-white/5 dark:text-gray-300',
  },
  billing: { icon: CreditCard, tone: 'bg-warning-50 text-warning-600 dark:bg-warning-500/15' },
  files: { icon: FileX, tone: 'bg-error-50 text-error-500 dark:bg-error-500/15' },
}
const iconOf = (e: HistoryEntry) =>
  e.actor.kind === 'support'
    ? { icon: Building2, tone: ICONS.settings.tone }
    : (ICONS[e.category] ?? ICONS.settings)

/** The page's entries with a day heading before the first of each day. */
const groups = computed(() => {
  const out: { day: string; items: HistoryEntry[] }[] = []
  for (const e of list.value?.items ?? []) {
    const day = dayLabel(e.at)
    const last = out[out.length - 1]
    if (last?.day === day) last.items.push(e)
    else out.push({ day, items: [e] })
  }
  return out
})

const time = (iso: string) =>
  new Date(iso).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' })
</script>

<template>
  <div>
    <UiAlert v-if="error" class="mb-4">{{ error }}</UiAlert>

    <UiCard
      flush
      :level="1"
      title="History"
      :icon="History"
      subtitle="Who did what in your workspace, newest first."
    >
      <div
        class="flex flex-wrap items-center gap-3 border-b border-gray-100 px-4 py-3 sm:px-6 dark:border-gray-800"
      >
        <label class="relative w-full sm:w-56">
          <span class="sr-only">Search the history</span>
          <Search
            class="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-gray-400"
            aria-hidden="true"
          />
          <input
            v-model="q"
            type="search"
            placeholder="Tender, ticket or name..."
            class="form-field h-9! py-1! pl-9! text-sm!"
          />
        </label>
        <UiSelect
          :model-value="category"
          aria-label="Kind"
          size="sm"
          fit
          :options="categoryOptions"
          @update:model-value="(v) => setQuery({ kind: String(v) || undefined })"
        />
        <UiSelect
          v-if="people.length"
          :model-value="person"
          aria-label="Person"
          size="sm"
          fit
          :options="personOptions"
          @update:model-value="(v) => setQuery({ person: String(v) || undefined })"
        />
        <div class="flex items-center gap-1.5">
          <label class="sr-only" for="history-from">From</label>
          <input
            id="history-from"
            type="date"
            :value="from"
            :max="to || undefined"
            class="form-field h-9! w-36! py-1! text-sm!"
            @change="(e) => setQuery({ from: (e.target as HTMLInputElement).value || undefined })"
          />
          <span class="text-sm text-gray-400" aria-hidden="true">–</span>
          <label class="sr-only" for="history-to">To</label>
          <input
            id="history-to"
            type="date"
            :value="to"
            :min="from || undefined"
            class="form-field h-9! w-36! py-1! text-sm!"
            @change="(e) => setQuery({ to: (e.target as HTMLInputElement).value || undefined })"
          />
        </div>
        <UiButton v-if="filtered" size="xs" variant="ghost" @click="clearFilters">
          <X class="size-4" aria-hidden="true" /> Clear
        </UiButton>
      </div>

      <div v-if="loading && !list" class="flex justify-center py-12" role="status">
        <LoaderCircle class="size-6 animate-spin text-brand-500" aria-label="Loading" />
      </div>

      <EmptyState
        v-else-if="list && !list.items.length"
        :icon="History"
        :title="filtered ? 'Nothing matches' : 'Nothing yet'"
        :description="
          filtered
            ? 'Try another kind, person or dates, or clear the filters.'
            : 'Changes made in the workspace will be listed here.'
        "
      />

      <template v-else-if="list">
        <section v-for="g in groups" :key="g.day" :aria-label="g.day">
          <h2
            class="border-b border-gray-100 bg-gray-50 px-4 py-2 text-theme-xs font-semibold tracking-wide text-gray-500 uppercase sm:px-6 dark:border-gray-800 dark:bg-white/[0.02] dark:text-gray-400"
          >
            {{ g.day }}
          </h2>
          <ul class="divide-y divide-gray-100 dark:divide-gray-800">
            <li v-for="e in g.items" :key="e.id" class="flex items-start gap-3 px-4 py-3 sm:px-6">
              <span
                :class="[
                  'mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-full',
                  iconOf(e).tone,
                ]"
                aria-hidden="true"
              >
                <component :is="iconOf(e).icon" class="size-4" />
              </span>
              <div class="min-w-0 flex-1">
                <p class="text-theme-sm break-words text-gray-700 dark:text-gray-300">
                  <span class="font-semibold text-gray-800 dark:text-white/90">{{
                    e.actor.name
                  }}</span>
                  {{ e.text }}
                </p>
                <p
                  v-if="e.note"
                  class="mt-1 border-l-2 border-gray-200 pl-2 text-theme-xs break-words text-gray-500 italic dark:border-gray-700 dark:text-gray-400"
                >
                  {{ e.note }}
                </p>
                <p class="mt-0.5 text-theme-xs text-gray-400">
                  {{ time(e.at) }} · {{ HISTORY_CATEGORY_LABELS[e.category] }}
                </p>
              </div>
              <RouterLink
                v-if="e.link"
                :to="e.link"
                class="shrink-0 rounded-lg px-2.5 py-1.5 text-theme-xs font-medium text-brand-500 hover:bg-brand-50 hover:text-brand-600 dark:hover:bg-brand-500/10"
              >
                Open
              </RouterLink>
            </li>
          </ul>
        </section>
      </template>

      <template v-if="list && list.total > 0" #footer>
        <UiPagination
          :page="list.page"
          :page-size="list.pageSize"
          :total="list.total"
          :shown="list.items.length"
          noun="entries"
          :page-sizes="PAGE_SIZES"
          @change="(p) => setQuery({ page: p > 1 ? String(p) : undefined })"
          @page-size="(s) => setQuery({ size: String(s), page: undefined })"
        />
      </template>
    </UiCard>
  </div>
</template>
