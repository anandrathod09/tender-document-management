<script setup lang="ts">
import { CalendarDays, ChevronLeft, ChevronRight } from 'lucide-vue-next'
import { computed, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import {
  CALENDAR_KIND_LABELS,
  type CalendarEvent,
  type CalendarKind,
  type CalendarResult,
} from '@tdm/shared'
import StageBadge from '@/components/StageBadge.vue'
import IconButton from '@/components/ui/IconButton.vue'
import PageHeader from '@/components/ui/PageHeader.vue'
import UiAlert from '@/components/ui/UiAlert.vue'
import UiButton from '@/components/ui/UiButton.vue'
import { api, errorMessage } from '@/services/api'

/**
 * Dated work on a month calendar: bid deadlines, engineer visits and the day
 * warranties end. On a phone it becomes a list of the days that have entries.
 */
const route = useRoute()
const router = useRouter()

const pad = (n: number) => String(n).padStart(2, '0')
const iso = (d: Date) => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`
const local = new Date()
const today = `${local.getFullYear()}-${pad(local.getMonth() + 1)}-${pad(local.getDate())}`
const thisMonth = today.slice(0, 7)

/** The month shown, as YYYY-MM (kept in the address so Back and links work). */
const month = computed(() => {
  const m = String(route.query.month ?? '')
  return /^\d{4}-(0[1-9]|1[0-2])$/.test(m) ? m : thisMonth
})
function goMonth(delta: number) {
  const [y, m] = month.value.split('-').map(Number) as [number, number]
  const d = new Date(Date.UTC(y, m - 1 + delta, 1))
  const next = iso(d).slice(0, 7)
  selected.value = null
  void router.replace({ query: { ...route.query, month: next === thisMonth ? undefined : next } })
}
function goToday() {
  selected.value = today
  void router.replace({ query: { ...route.query, month: undefined } })
}

/** Six weeks from the Monday on or before the 1st. */
const days = computed(() => {
  const [y, m] = month.value.split('-').map(Number) as [number, number]
  const first = new Date(Date.UTC(y, m - 1, 1))
  const start = new Date(first)
  start.setUTCDate(1 - ((first.getUTCDay() + 6) % 7))
  return Array.from({ length: 42 }, (_, i) => {
    const d = new Date(start)
    d.setUTCDate(start.getUTCDate() + i)
    return { date: iso(d), day: d.getUTCDate(), inMonth: d.getUTCMonth() === m - 1 }
  })
})
const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
const monthTitle = computed(() =>
  new Intl.DateTimeFormat('en-IN', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(
    new Date(`${month.value}-01T00:00:00Z`),
  ),
)

const KIND_STYLE: Record<CalendarKind, { dot: string; pill: string }> = {
  deadline: {
    dot: 'bg-blue-500',
    pill: 'bg-blue-50 text-blue-800 dark:bg-blue-500/15 dark:text-blue-300',
  },
  new_deadline: {
    dot: 'bg-gray-400',
    pill: 'bg-gray-100 text-gray-700 dark:bg-white/5 dark:text-gray-300',
  },
  visit: {
    dot: 'bg-teal-500',
    pill: 'bg-teal-50 text-teal-800 dark:bg-teal-500/15 dark:text-teal-300',
  },
  warranty: {
    dot: 'bg-orange-500',
    pill: 'bg-orange-50 text-orange-800 dark:bg-orange-500/15 dark:text-orange-300',
  },
}

const data = ref<CalendarResult | null>(null)
const error = ref('')
const loading = ref(false)
/** The kinds turned on; null until the first answer says which this person may see. */
const shown = ref<CalendarKind[] | null>(null)
const selected = ref<string | null>(null)

async function load() {
  // Everything turned off: nothing to ask for.
  if (shown.value && !shown.value.length) {
    if (data.value) data.value = { ...data.value, events: [], truncated: false }
    return
  }
  loading.value = true
  error.value = ''
  try {
    const list = days.value
    data.value = (
      await api.get<CalendarResult>('/calendar', {
        params: {
          from: list[0]!.date,
          to: list[list.length - 1]!.date,
          ...(shown.value && { kinds: shown.value.join(',') }),
        },
      })
    ).data
    // New tenders are many, so they start turned off.
    shown.value ??= data.value.kinds.filter((k) => k !== 'new_deadline')
  } catch (err) {
    error.value = errorMessage(err)
  } finally {
    loading.value = false
  }
}
watch(month, load, { immediate: true })

function toggle(kind: CalendarKind) {
  const now = shown.value ?? []
  shown.value = now.includes(kind) ? now.filter((k) => k !== kind) : [...now, kind]
  void load()
}

const byDay = computed(() => {
  const map = new Map<string, CalendarEvent[]>()
  for (const e of data.value?.events ?? []) {
    if (!shown.value?.includes(e.kind)) continue
    map.set(e.date, [...(map.get(e.date) ?? []), e])
  }
  return map
})
/**
 * Days with entries for the phone list: this month, and the first days of the
 * next one that the grid also shows (so the 31st still shows what is next).
 */
const agendaDays = computed(() => {
  const first = `${month.value}-01`
  return days.value.filter((d) => d.date >= first && byDay.value.has(d.date)).map((d) => d.date)
})
const MAX_IN_CELL = 3

const dayLong = new Intl.DateTimeFormat('en-IN', {
  weekday: 'long',
  day: 'numeric',
  month: 'long',
  timeZone: 'UTC',
})
const formatDay = (date: string) => dayLong.format(new Date(`${date}T00:00:00Z`))
const relative = (date: string) => {
  const diff = Math.round((Date.parse(date) - Date.parse(today)) / 86_400_000)
  if (diff === 0) return 'Today'
  if (diff === 1) return 'Tomorrow'
  if (diff === -1) return 'Yesterday'
  return diff > 0 ? `In ${diff} days` : `${-diff} days ago`
}

function pick(date: string) {
  selected.value = selected.value === date ? null : date
}
</script>

<template>
  <div>
    <PageHeader
      title="Calendar"
      :icon="CalendarDays"
      description="Bid deadlines, engineer visits and warranties ending, by date."
    />

    <!-- Month and filters in one row -->
    <div class="mb-4 flex flex-wrap items-center gap-3">
      <div class="flex items-center gap-2">
        <IconButton :icon="ChevronLeft" label="Previous month" @click="goMonth(-1)" />
        <h2
          class="min-w-40 text-center text-lg font-semibold text-gray-800 dark:text-white/90"
          aria-live="polite"
        >
          {{ monthTitle }}
        </h2>
        <IconButton :icon="ChevronRight" label="Next month" @click="goMonth(1)" />
      </div>
      <UiButton
        variant="outline"
        size="sm"
        :disabled="month === thisMonth && selected === today"
        @click="goToday"
      >
        Today
      </UiButton>
      <div
        v-if="data"
        class="flex flex-wrap gap-2 sm:ml-auto"
        role="group"
        aria-label="Show on the calendar"
      >
        <button
          v-for="k in data.kinds"
          :key="k"
          type="button"
          :aria-pressed="shown?.includes(k) ?? false"
          :class="[
            'inline-flex items-center gap-2 rounded-full border px-3 py-1 text-theme-xs transition',
            shown?.includes(k)
              ? 'border-gray-300 bg-white text-gray-800 dark:border-gray-700 dark:bg-white/5 dark:text-white/90'
              : 'border-dashed border-gray-300 text-gray-400 dark:border-gray-700 dark:text-gray-500',
          ]"
          @click="toggle(k)"
        >
          <span
            :class="[
              'size-2 rounded-full',
              shown?.includes(k) ? KIND_STYLE[k].dot : 'bg-gray-300 dark:bg-gray-600',
            ]"
            aria-hidden="true"
          />
          {{ CALENDAR_KIND_LABELS[k] }}
        </button>
      </div>
    </div>

    <UiAlert v-if="error" class="mb-4">{{ error }}</UiAlert>
    <UiAlert v-if="data?.truncated" variant="warning" class="mb-4">
      Too many entries to show them all. Turn off New tenders to see the rest.
    </UiAlert>
    <UiAlert v-if="data && !data.kinds.length" variant="info" class="mb-4">
      There is nothing for you on the calendar.
    </UiAlert>

    <!-- Month grid (tablet and desktop) -->
    <div
      class="hidden overflow-hidden rounded-md border border-gray-200 bg-white md:block dark:border-gray-800 dark:bg-white/[0.03]"
      :class="loading && 'opacity-60'"
    >
      <div
        class="grid grid-cols-7 border-b border-gray-200 bg-gray-50 text-theme-xs font-medium text-gray-500 dark:border-gray-800 dark:bg-gray-800 dark:text-gray-400"
      >
        <div v-for="w in WEEKDAYS" :key="w" class="px-3 py-2">{{ w }}</div>
      </div>
      <div class="grid grid-cols-7">
        <div
          v-for="d in days"
          :key="d.date"
          :class="[
            'min-h-28 border-r border-b border-gray-100 p-1.5 last:border-r-0 dark:border-gray-800 [&:nth-child(7n)]:border-r-0',
            !d.inMonth && 'bg-gray-50/60 dark:bg-white/[0.01]',
            selected === d.date && 'bg-blue-50/60 dark:bg-blue-500/10',
          ]"
        >
          <button
            type="button"
            :class="[
              'mb-1 flex size-7 items-center justify-center rounded-full text-theme-sm tabular-nums',
              d.date === today
                ? 'bg-blue-500 font-semibold text-white'
                : d.inMonth
                  ? 'text-gray-700 hover:bg-gray-100 dark:text-gray-300 dark:hover:bg-white/5'
                  : 'text-gray-400 dark:text-gray-600',
            ]"
            :aria-label="`${formatDay(d.date)}, ${byDay.get(d.date)?.length ?? 0} entries`"
            :aria-pressed="selected === d.date"
            @click="pick(d.date)"
          >
            {{ d.day }}
          </button>
          <ul class="space-y-1">
            <li v-for="e in (byDay.get(d.date) ?? []).slice(0, MAX_IN_CELL)" :key="e.id">
              <RouterLink
                :to="e.link"
                :class="[
                  'flex items-center gap-1.5 truncate rounded px-1.5 py-0.5 text-[11px] leading-4',
                  KIND_STYLE[e.kind].pill,
                ]"
                :title="`${CALENDAR_KIND_LABELS[e.kind]}: ${e.title}${e.subtitle ? ` · ${e.subtitle}` : ''}`"
              >
                <span
                  :class="['size-1.5 shrink-0 rounded-full', KIND_STYLE[e.kind].dot]"
                  aria-hidden="true"
                />
                <span class="truncate">{{ e.title }}</span>
              </RouterLink>
            </li>
            <li v-if="(byDay.get(d.date)?.length ?? 0) > MAX_IN_CELL">
              <button
                type="button"
                class="px-1.5 text-[11px] font-medium text-blue-600 hover:underline dark:text-blue-400"
                @click="selected = d.date"
              >
                +{{ byDay.get(d.date)!.length - MAX_IN_CELL }} more
              </button>
            </li>
          </ul>
        </div>
      </div>
    </div>

    <!-- The chosen day in full (desktop), or every day with entries (phone) -->
    <section
      v-if="selected"
      class="mt-6 hidden rounded-md border border-gray-200 bg-white md:block dark:border-gray-800 dark:bg-white/[0.03]"
      aria-live="polite"
    >
      <div
        class="flex items-center justify-between gap-3 border-b border-gray-100 px-5 py-4 dark:border-gray-800"
      >
        <h3 class="font-semibold text-gray-800 dark:text-white/90">
          {{ formatDay(selected) }}
          <span class="ml-2 text-theme-sm font-normal text-gray-500 dark:text-gray-400">{{
            relative(selected)
          }}</span>
        </h3>
        <UiButton variant="ghost" size="xs" @click="selected = null">Close</UiButton>
      </div>
      <ul v-if="byDay.get(selected)?.length" class="divide-y divide-gray-100 dark:divide-gray-800">
        <li v-for="e in byDay.get(selected)" :key="e.id">
          <RouterLink
            :to="e.link"
            class="flex flex-wrap items-center gap-x-4 gap-y-1 px-5 py-3 hover:bg-gray-50 dark:hover:bg-white/[0.03]"
          >
            <span
              :class="[
                'inline-flex items-center gap-1.5 rounded px-2 py-0.5 text-theme-xs',
                KIND_STYLE[e.kind].pill,
              ]"
            >
              <span :class="['size-1.5 rounded-full', KIND_STYLE[e.kind].dot]" aria-hidden="true" />
              {{ CALENDAR_KIND_LABELS[e.kind] }}
            </span>
            <span class="font-medium text-gray-800 dark:text-white/90">{{ e.title }}</span>
            <span
              v-if="e.subtitle"
              class="min-w-0 truncate text-theme-sm text-gray-500 dark:text-gray-400"
            >
              {{ e.subtitle }}
            </span>
            <span
              class="ml-auto flex items-center gap-3 text-theme-xs text-gray-500 dark:text-gray-400"
            >
              <span v-if="e.count">{{ e.count }} unit(s)</span>
              <span v-if="e.person">{{ e.person }}</span>
              <StageBadge v-if="e.stage" :label="e.stage.label" :color="e.stage.color" />
            </span>
          </RouterLink>
        </li>
      </ul>
      <p v-else class="px-5 py-4 text-theme-sm text-gray-500 dark:text-gray-400">
        Nothing on this day.
      </p>
    </section>

    <!-- Phone: a list of the days that have entries -->
    <div class="space-y-4 md:hidden" :class="loading && 'opacity-60'">
      <p
        v-if="data && !agendaDays.length"
        class="rounded-md border border-gray-200 bg-white p-5 text-theme-sm text-gray-500 dark:border-gray-800 dark:bg-white/[0.03] dark:text-gray-400"
      >
        Nothing in {{ monthTitle }}.
      </p>
      <section
        v-for="date in agendaDays"
        :key="date"
        class="overflow-hidden rounded-md border border-gray-200 bg-white dark:border-gray-800 dark:bg-white/[0.03]"
      >
        <h3
          :class="[
            'flex items-baseline justify-between gap-3 border-b border-gray-100 px-4 py-2.5 text-theme-sm font-semibold dark:border-gray-800',
            date === today
              ? 'text-blue-600 dark:text-blue-400'
              : 'text-gray-800 dark:text-white/90',
          ]"
        >
          {{ formatDay(date) }}
          <span class="text-theme-xs font-normal text-gray-500 dark:text-gray-400">{{
            relative(date)
          }}</span>
        </h3>
        <ul class="divide-y divide-gray-100 dark:divide-gray-800">
          <li v-for="e in byDay.get(date)" :key="e.id">
            <RouterLink :to="e.link" class="block px-4 py-3">
              <span class="flex items-center justify-between gap-3">
                <span
                  :class="[
                    'inline-flex items-center gap-1.5 rounded px-2 py-0.5 text-[11px]',
                    KIND_STYLE[e.kind].pill,
                  ]"
                >
                  <span
                    :class="['size-1.5 rounded-full', KIND_STYLE[e.kind].dot]"
                    aria-hidden="true"
                  />
                  {{ CALENDAR_KIND_LABELS[e.kind] }}
                </span>
                <StageBadge v-if="e.stage" :label="e.stage.label" :color="e.stage.color" />
              </span>
              <span class="mt-1.5 block text-sm font-medium text-gray-800 dark:text-white/90">{{
                e.title
              }}</span>
              <span
                v-if="e.subtitle"
                class="block truncate text-theme-xs text-gray-500 dark:text-gray-400"
                >{{ e.subtitle }}</span
              >
              <span
                v-if="e.person || e.count"
                class="mt-1 block text-theme-xs text-gray-500 dark:text-gray-400"
              >
                {{ [e.count ? `${e.count} unit(s)` : null, e.person].filter(Boolean).join(' · ') }}
              </span>
            </RouterLink>
          </li>
        </ul>
      </section>
    </div>
  </div>
</template>
