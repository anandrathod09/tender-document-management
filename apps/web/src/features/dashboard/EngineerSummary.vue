<script setup lang="ts">
import { ShieldCheck, Ticket } from 'lucide-vue-next'
import { computed, onMounted, ref } from 'vue'
import { TICKET_STATUS_LABELS, type EngineerDashboard } from '@tdm/shared'
import UiCard from '@/components/ui/UiCard.vue'
import { api } from '@/services/api'
import { useAuthStore } from '@/stores/auth'
import BarRow from './parts/BarRow.vue'
import { firstName, greeting, PILL, plural } from './parts/format'

/**
 * Top of the engineer's dashboard: the week, their place among the engineers,
 * their open service tickets and the warranties on their units.
 */
const auth = useAuthStore()
const data = ref<EngineerDashboard | null>(null)
onMounted(async () => {
  try {
    data.value = (await api.get<EngineerDashboard>('/dashboard/engineer')).data
  } catch {
    // The list below still works without the summary.
  }
})

const today = new Intl.DateTimeFormat('en-IN', {
  weekday: 'long',
  day: 'numeric',
  month: 'long',
  year: 'numeric',
}).format(new Date())
const ordinal = (n: number) => {
  const s = ['th', 'st', 'nd', 'rd']
  const v = n % 100
  return `${n}${s[(v - 20) % 10] || s[v] || s[0]}`
}

const warrantyRows = computed(() => {
  const w = data.value?.warranty
  if (!w) return []
  return [
    { label: 'More than 90 days left', value: w.active },
    { label: 'Ends in 31–90 days', value: w.ending90 - w.ending30 },
    { label: 'Ends within 30 days', value: w.ending30 },
    { label: 'Expired', value: w.expired },
    { label: 'No warranty date', value: w.noDate },
  ]
})
const warrantyMax = computed(() => Math.max(1, ...warrantyRows.value.map((r) => r.value)))
const ticketTone = (s: string) =>
  s === 'new' || s === 'reopened'
    ? PILL.red
    : s === 'resolved' || s === 'closed'
      ? PILL.green
      : PILL.amber
</script>

<template>
  <div v-if="data" class="mb-6 space-y-4">
    <section
      class="grid gap-6 rounded-md border border-gray-200 bg-white p-5 lg:grid-cols-[1fr_auto] dark:border-gray-800 dark:bg-white/[0.03]"
    >
      <div>
        <p class="text-sm text-gray-500 dark:text-gray-400">{{ today }}</p>
        <h2 class="mt-1 text-xl font-semibold text-gray-800 dark:text-white/90">
          {{ greeting() }}, {{ firstName(auth.user?.name) }}
        </h2>
        <p class="mt-2 text-sm text-gray-600 dark:text-gray-300">
          <template v-if="data.sites.total">
            {{ data.sites.done }} of {{ plural(data.sites.total, 'site') }} done and
            {{ data.items.installed }} of {{ plural(data.items.total, 'unit') }} installed.
          </template>
          <template v-else>No installation site is assigned to you yet.</template>
          <template v-if="data.tickets?.open">
            <b>{{ plural(data.tickets.open, 'service ticket') }}</b> open.
          </template>
        </p>
        <p v-if="data.rank.installed" class="mt-2 text-sm text-gray-600 dark:text-gray-300">
          You are <b>{{ ordinal(data.rank.place) }} of {{ data.rank.of }}</b> engineers by units
          installed.
        </p>
      </div>
      <dl class="grid grid-cols-2 gap-3 self-center">
        <div
          v-for="s in [
            { label: 'Units installed', ...data.week.installed },
            ...(data.tickets ? [{ label: 'Tickets solved', ...data.week.solved }] : []),
          ]"
          :key="s.label"
          class="min-w-28 rounded-md bg-gray-50 p-3 text-center dark:bg-white/[0.03]"
        >
          <dt class="text-xs text-gray-500 dark:text-gray-400">{{ s.label }} this week</dt>
          <dd class="mt-1 text-2xl font-semibold text-gray-800 tabular-nums dark:text-white/90">
            {{ s.thisWeek }}
          </dd>
          <dd class="text-xs text-gray-500 dark:text-gray-400">{{ s.lastWeek }} last week</dd>
        </div>
      </dl>
    </section>

    <div class="grid grid-cols-1 gap-4 lg:grid-cols-2">
      <UiCard
        v-if="data.tickets"
        title="My service tickets"
        :subtitle="`${data.tickets.open} open, ${data.tickets.solved} solved`"
        :icon="Ticket"
        flush
      >
        <template #header>
          <RouterLink to="/tickets" class="text-xs font-medium text-blue-600 hover:underline">
            Open tickets →
          </RouterLink>
        </template>
        <ul v-if="data.tickets.latest.length" class="divide-y divide-gray-100 dark:divide-gray-800">
          <li v-for="t in data.tickets.latest" :key="t.id">
            <RouterLink
              :to="`/tickets/${t.id}`"
              class="flex items-center gap-3 px-4 py-2.5 hover:bg-gray-50 dark:hover:bg-white/[0.02]"
            >
              <span class="min-w-0 flex-1">
                <span
                  class="block truncate text-sm font-medium text-gray-800 dark:text-white/90"
                  :title="t.title"
                >
                  {{ t.title }}
                </span>
                <span class="block truncate text-xs text-gray-500 dark:text-gray-400">
                  {{
                    [t.ticketNo, t.customer, `open ${plural(t.daysOpen, 'day')}`]
                      .filter(Boolean)
                      .join(' · ')
                  }}
                </span>
              </span>
              <span
                :class="[
                  'shrink-0 rounded-full px-2 py-0.5 text-xs font-medium',
                  ticketTone(t.status),
                ]"
              >
                {{ TICKET_STATUS_LABELS[t.status] }}
              </span>
            </RouterLink>
          </li>
        </ul>
        <p v-else class="px-4 py-8 text-center text-sm text-gray-500 dark:text-gray-400">
          No service ticket assigned to you.
        </p>
      </UiCard>
      <UiCard
        title="Warranties on my units"
        :subtitle="plural(data.items.total, 'unit')"
        :icon="ShieldCheck"
      >
        <BarRow
          v-for="w in warrantyRows"
          :key="w.label"
          :label="w.label"
          :value="w.value"
          :max="warrantyMax"
        />
      </UiCard>
    </div>
  </div>
</template>
