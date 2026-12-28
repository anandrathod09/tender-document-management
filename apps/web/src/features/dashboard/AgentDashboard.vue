<script setup lang="ts">
import {
  AlertTriangle,
  CalendarClock,
  Clock,
  FileText,
  Hourglass,
  LayoutDashboard,
  MessageCircle,
  RefreshCw,
  Search,
  TrendingDown,
  Trophy,
} from 'lucide-vue-next'
import { computed, onMounted, ref } from 'vue'
import type { AgentDashboard, AgentMonth } from '@tdm/shared'
import PageHeader from '@/components/ui/PageHeader.vue'
import UiAlert from '@/components/ui/UiAlert.vue'
import UiButton from '@/components/ui/UiButton.vue'
import UiCard from '@/components/ui/UiCard.vue'
import { api, errorMessage } from '@/services/api'
import { useAuthStore } from '@/stores/auth'
import { formatDateTime } from '@/utils/format'
import AttentionList, { type AttentionRow } from './parts/AttentionList.vue'
import DashSection from './parts/DashSection.vue'
import DeadlineList from './parts/DeadlineList.vue'
import { daysText, firstName, greeting, money, monthName, PILL, plural } from './parts/format'
import MoneySection from './parts/MoneySection.vue'
import ResultsSection from './parts/ResultsSection.vue'
import WinRatesCards from './parts/WinRatesCards.vue'
import './parts/dashboard.css'

/** The agent's dashboard: only the tenders assigned to them. */
const auth = useAuthStore()
const data = ref<AgentDashboard | null>(null)
const loading = ref(false)
const error = ref('')

async function load() {
  loading.value = true
  error.value = ''
  try {
    data.value = (await api.get<AgentDashboard>('/dashboard/agent')).data
  } catch (err) {
    error.value = errorMessage(err)
  } finally {
    loading.value = false
  }
}
onMounted(load)

const today = new Intl.DateTimeFormat('en-IN', {
  weekday: 'long',
  day: 'numeric',
  month: 'long',
  year: 'numeric',
}).format(new Date())

/** 1st, 2nd, 3rd, 4th, 11th, 21st */
const ordinal = (n: number) => {
  const s = ['th', 'st', 'nd', 'rd']
  const v = n % 100
  return `${n}${s[(v - 20) % 10] || s[v] || s[0]}`
}
const typeLink = (type: string, title: string) => ({ path: '/tenders', query: { type, title } })

const attention = computed<AttentionRow[]>(() => {
  const a = data.value?.attention
  if (!a) return []
  return [
    {
      key: 'due',
      icon: Clock,
      level: 'urgent',
      count: a.due3,
      title: 'Deadlines in 3 days',
      sub: 'Send these bids first',
      to: typeLink('preparing,review', 'My bids'),
    },
    {
      key: 'missed',
      icon: AlertTriangle,
      level: 'urgent',
      count: a.missedThisWeek,
      title: 'Deadline missed this week',
      sub: 'The bid was not sent in time',
    },
    {
      key: 'prep',
      icon: FileText,
      level: 'high',
      count: a.preparing.reduce((n, s) => n + s.count, 0),
      title: 'Bids to prepare',
      links: a.preparing.map((s) => ({
        label: `${s.count} ${s.label.toLowerCase()}`,
        to: `/tenders?stage=${s.id}`,
      })),
      sub: 'Nothing waiting',
      to: typeLink('preparing', 'My bids'),
    },
    {
      key: 'review',
      icon: Search,
      level: 'normal',
      count: a.inReview,
      title: 'Waiting for the admin’s review',
      sub: 'Price or criteria check',
      to: typeLink('review', 'Under Review'),
    },
    {
      key: 'uq',
      icon: MessageCircle,
      level: 'high',
      count: a.underQuery,
      title: 'Under query',
      sub: 'The buyer is waiting for a reply',
    },
    {
      key: 'await',
      icon: Hourglass,
      level: 'normal',
      count: a.awaiting,
      title: 'Bids awaiting result',
      sub: 'Sent, result not out yet',
      to: typeLink('submitted', 'Awaiting result'),
    },
  ]
})

const monthRows = computed(() => {
  const m = data.value?.months
  if (!m) return []
  const row = (label: string, key: keyof Omit<AgentMonth, 'month'>, bad = false) => ({
    label,
    now: m.current[key],
    before: m.previous[key],
    better: bad ? m.current[key] < m.previous[key] : m.current[key] > m.previous[key],
    worse: bad ? m.current[key] > m.previous[key] : m.current[key] < m.previous[key],
  })
  return [row('Bids sent', 'submitted'), row('Won', 'won'), row('Deadline missed', 'missed', true)]
})
</script>

<template>
  <div>
    <PageHeader title="Dashboard" :icon="LayoutDashboard">
      <template #actions>
        <span v-if="data" class="text-xs text-gray-500 dark:text-gray-400">
          Updated {{ formatDateTime(data.generatedAt) }}
        </span>
        <UiButton variant="outline" size="sm" :loading="loading" @click="load">
          <RefreshCw class="size-4" aria-hidden="true" /> Refresh
        </UiButton>
      </template>
    </PageHeader>
    <UiAlert v-if="error" class="mb-4">{{ error }}</UiAlert>
    <p v-if="!data && loading" class="py-12 text-center text-sm text-gray-500" role="status">
      Loading the dashboard…
    </p>

    <div v-if="data" class="space-y-8">
      <section
        class="grid gap-6 rounded-md border border-gray-200 bg-white p-5 lg:grid-cols-[1fr_auto] dark:border-gray-800 dark:bg-white/[0.03]"
      >
        <div>
          <p class="text-sm text-gray-500 dark:text-gray-400">{{ today }}</p>
          <h2 class="mt-1 text-xl font-semibold text-gray-800 dark:text-white/90">
            {{ greeting() }}, {{ firstName(auth.user?.name) }}
          </h2>
          <p class="mt-2 text-sm text-gray-600 dark:text-gray-300">
            {{ plural(data.week.submitted.thisWeek, 'bid') }} sent and
            {{ plural(data.week.won.thisWeek, 'tender') }} won this week.
            <template v-if="data.attention.due3">
              <b>{{ plural(data.attention.due3, 'deadline') }}</b> in the next 3 days.
            </template>
          </p>
          <p class="mt-3 text-sm text-gray-600 dark:text-gray-300">
            <span
              v-if="data.rank.badge === 'best'"
              :class="[
                'mr-1 inline-flex items-center gap-1 rounded-full px-2 py-0.5 align-middle text-xs font-medium',
                PILL.green,
              ]"
            >
              <Trophy class="size-3" aria-hidden="true" /> Best agent
            </span>
            <template v-if="data.rank.won">
              You are
              <b>{{ ordinal(data.rank.place) }} of {{ plural(data.rank.of, 'agent') }}</b> by
              tenders won this year ({{ data.rank.won }}).
            </template>
            <template v-else>No tender won yet this year.</template>
            <template v-if="data.rank.daysToBid !== null">
              Your bids take {{ daysText(data.rank.daysToBid) }} on average.
            </template>
          </p>
        </div>
        <dl class="grid grid-cols-3 gap-3 self-center">
          <div
            v-for="s in [
              { label: 'Given to you', ...data.week.given },
              { label: 'Bids sent', ...data.week.submitted },
              { label: 'Won', ...data.week.won },
            ]"
            :key="s.label"
            class="min-w-24 rounded-md bg-gray-50 p-3 text-center dark:bg-white/[0.03]"
          >
            <dt class="text-xs text-gray-500 dark:text-gray-400">{{ s.label }} this week</dt>
            <dd class="mt-1 text-2xl font-semibold text-gray-800 tabular-nums dark:text-white/90">
              {{ s.thisWeek }}
            </dd>
            <dd class="text-xs text-gray-500 dark:text-gray-400">{{ s.lastWeek }} last week</dd>
          </div>
        </dl>
      </section>

      <DashSection title="Needs your attention" note="Most urgent first">
        <div class="grid grid-cols-1 gap-4 lg:grid-cols-5">
          <UiCard class="lg:col-span-3" flush>
            <AttentionList :rows="attention" />
          </UiCard>
          <UiCard
            class="lg:col-span-2"
            title="My open tenders"
            subtitle="Soonest deadline first"
            :icon="CalendarClock"
            flush
          >
            <DeadlineList v-if="data.openTenders.length" :items="data.openTenders" />
            <p v-else class="px-4 py-8 text-center text-sm text-gray-500 dark:text-gray-400">
              No bid to prepare right now.
            </p>
          </UiCard>
        </div>
      </DashSection>

      <UiCard
        :title="`${monthName(data.months.current.month)} so far`"
        :subtitle="`Compared with ${monthName(data.months.previous.month)}`"
        :icon="CalendarClock"
      >
        <dl class="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <div
            v-for="r in monthRows"
            :key="r.label"
            class="rounded-md bg-gray-50 p-4 dark:bg-white/[0.03]"
          >
            <dt class="text-sm text-gray-500 dark:text-gray-400">{{ r.label }}</dt>
            <dd class="mt-1 text-2xl font-semibold text-gray-800 tabular-nums dark:text-white/90">
              {{ r.now }}
            </dd>
            <dd
              :class="[
                'text-xs',
                r.better
                  ? 'text-green-700 dark:text-green-400'
                  : r.worse
                    ? 'text-red-600 dark:text-red-400'
                    : 'text-gray-500 dark:text-gray-400',
              ]"
            >
              {{ r.before }} in {{ monthName(data.months.previous.month) }}
            </dd>
          </div>
        </dl>
      </UiCard>

      <ResultsSection
        title="My results"
        :performance="data.performance"
        :fy-start="data.fyStart"
        own
      />

      <WinRatesCards :win-rates="data.winRates" :look-at="data.lookAt" />

      <MoneySection
        :money="data.money"
        :monthly="data.performance.monthly"
        :fy-start="data.fyStart"
      />

      <UiCard
        title="Lost or missed this year"
        subtitle="Biggest first: worth a look back"
        :icon="TrendingDown"
        flush
      >
        <ul v-if="data.missedList.length" class="divide-y divide-gray-100 dark:divide-gray-800">
          <li v-for="t in data.missedList" :key="t.id">
            <RouterLink
              :to="`/tenders/${t.id}`"
              class="flex items-center gap-3 px-4 py-2.5 hover:bg-gray-50 dark:hover:bg-white/[0.02]"
            >
              <span
                :class="[
                  'w-24 shrink-0 rounded-full px-2 py-0.5 text-center text-xs font-medium',
                  t.kind === 'lost' ? PILL.amber : PILL.red,
                ]"
              >
                {{ t.kind === 'lost' ? 'Lost' : 'Not bidded' }}
              </span>
              <span class="min-w-0 flex-1">
                <span
                  class="block truncate text-sm font-medium text-gray-800 dark:text-white/90"
                  :title="t.title"
                >
                  {{ t.title }}
                </span>
                <span class="block truncate text-xs text-gray-500 dark:text-gray-400">
                  {{ [t.organisation, t.referenceNo].filter(Boolean).join(' · ') }}
                </span>
              </span>
              <span
                class="shrink-0 text-sm font-medium text-gray-700 tabular-nums dark:text-gray-300"
              >
                {{ money(t.amount) }}
              </span>
            </RouterLink>
          </li>
        </ul>
        <p v-else class="px-4 py-8 text-center text-sm text-gray-500 dark:text-gray-400">
          Nothing lost or missed this year.
        </p>
      </UiCard>
    </div>
  </div>
</template>
