<script setup lang="ts">
import {
  AlertTriangle,
  CalendarClock,
  Clock,
  Eye,
  Gauge,
  LayoutDashboard,
  MapPin,
  MessageCircle,
  RefreshCw,
  Search,
  ShieldCheck,
  Ticket,
  Trophy,
  UserPlus,
  Users,
  Workflow,
  Wrench,
  Zap,
} from 'lucide-vue-next'
import { computed, onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import type { DashAgent, DashEngineer, OverviewDashboard } from '@tdm/shared'
import { PERMISSIONS } from '@tdm/shared/permissions'
import DataTable from '@/components/ui/DataTable.vue'
import PageHeader from '@/components/ui/PageHeader.vue'
import type { TableColumn } from '@/components/ui/table'
import UiAlert from '@/components/ui/UiAlert.vue'
import UiButton from '@/components/ui/UiButton.vue'
import UiCard from '@/components/ui/UiCard.vue'
import { api, errorMessage } from '@/services/api'
import { useAuthStore } from '@/stores/auth'
import { useWorkflowStore } from '@/stores/workflow'
import { formatDate, formatDateTime } from '@/utils/format'
import AttentionList, { type AttentionRow } from './parts/AttentionList.vue'
import BarRow from './parts/BarRow.vue'
import DashSection from './parts/DashSection.vue'
import DeadlineList from './parts/DeadlineList.vue'
import { daysText, firstName, greeting, PILL, plural } from './parts/format'
import HighlightChips, { type Highlight } from './parts/HighlightChips.vue'
import KpiTile from './parts/KpiTile.vue'
import MoneySection from './parts/MoneySection.vue'
import { SERIES } from './parts/palette'
import ResultsSection from './parts/ResultsSection.vue'
import SegBar from './parts/SegBar.vue'
import SeriesKey from './parts/SeriesKey.vue'
import WinRatesCards from './parts/WinRatesCards.vue'
import { TICKET_STATUS_LABELS } from '@tdm/shared'
import './parts/dashboard.css'

/**
 * The admin's dashboard (viewers see it too): what needs doing now, how the
 * team is doing, support work, results this financial year and the money.
 */
const auth = useAuthStore()
const router = useRouter()
const workflow = useWorkflowStore()
const data = ref<OverviewDashboard | null>(null)
const loading = ref(false)
const error = ref('')

async function load() {
  loading.value = true
  error.value = ''
  try {
    data.value = (await api.get<OverviewDashboard>('/dashboard/overview')).data
    void workflow.refreshCounts().catch(() => undefined)
  } catch (err) {
    error.value = errorMessage(err)
  } finally {
    loading.value = false
  }
}
onMounted(() => {
  workflow.load().catch(() => undefined)
  void load()
})

const today = new Intl.DateTimeFormat('en-IN', {
  weekday: 'long',
  day: 'numeric',
  month: 'long',
  year: 'numeric',
}).format(new Date())

const stageWith = (pick: (s: (typeof workflow.visibleStages)[number]) => boolean) =>
  workflow.visibleStages.find(pick)
const stageLink = (id: string | undefined) => (id ? `/tenders?stage=${id}` : undefined)
const typeLink = (type: string, title: string) => ({ path: '/tenders', query: { type, title } })
const missedStage = computed(() => stageWith((s) => s.systemRole === 'missed_deadline'))
const intakeStage = computed(() => stageWith((s) => s.systemRole === 'intake'))
const lostStage = computed(() => stageWith((s) => s.type === 'lost'))

const can = (p: string) => auth.can(p as never)
const canTickets = can(PERMISSIONS.TICKET_MANAGE)

const highlights = computed<Highlight[]>(() => {
  const d = data.value
  if (!d) return []
  const a = d.attention
  const out: Highlight[] = []
  const best = d.agents.find((x) => x.badge === 'best')
  if (best)
    out.push({
      key: 'best',
      icon: Trophy,
      tone: 'green',
      title: 'Best agent',
      text: `${best.name}, ${plural(best.won, 'tender')} won`,
      to: '/reports',
    })
  const fast = d.agents.find((x) => x.badge === 'fastest')
  if (fast?.daysToBid != null)
    out.push({
      key: 'fast',
      icon: Zap,
      tone: 'purple',
      title: 'Fastest agent',
      text: `${fast.name}, bids in ${daysText(fast.daysToBid)}`,
      to: '/reports',
    })
  if (a.due3)
    out.push({
      key: 'due',
      icon: Clock,
      tone: 'amber',
      title: 'Deadlines ending',
      text: `${plural(a.due3, 'tender')} close in 3 days`,
      to: typeLink('preparing,review', 'Bids being prepared'),
    })
  const reviews = a.reviews.reduce((n, r) => n + r.count, 0)
  if (reviews)
    out.push({
      key: 'rev',
      icon: Search,
      tone: 'amber',
      title: 'Pending reviews',
      text: `${reviews} waiting for you`,
      to: typeLink('review', 'Under Review'),
    })
  const t = d.support.tickets
  if (t?.open)
    out.push({
      key: 'tk',
      icon: Ticket,
      tone: 'red',
      title: 'Open tickets',
      text: `${t.open} open${t.noEngineer ? `, ${t.noEngineer} with no engineer` : ''}`,
      to: '/tickets',
    })
  if (d.week.added.thisWeek)
    out.push({
      key: 'new',
      icon: CalendarClock,
      tone: 'blue',
      title: 'New tenders',
      text: `${d.week.added.thisWeek} added this week`,
      to: stageLink(intakeStage.value?.id),
    })
  const w = d.support.assets?.warranty
  if (w?.ending30)
    out.push({
      key: 'war',
      icon: ShieldCheck,
      tone: 'amber',
      title: 'Warranties',
      text: `${plural(w.ending30, 'item')} end in 30 days`,
      to: '/assets?warranty=expiring_30',
    })
  return out
})

const attention = computed<AttentionRow[]>(() => {
  const d = data.value
  if (!d) return []
  const a = d.attention
  const rows: AttentionRow[] = [
    {
      key: 'due',
      icon: Clock,
      level: 'urgent',
      count: a.due3,
      title: 'Deadlines in 3 days',
      sub: 'Bid not sent yet',
      to: typeLink('preparing,review', 'Bids being prepared'),
    },
    {
      key: 'missed',
      icon: AlertTriangle,
      level: 'urgent',
      count: a.missedThisWeek,
      title: 'Deadline missed this week',
      sub: 'The bid was not sent in time',
      to: stageLink(missedStage.value?.id),
    },
    {
      key: 'rev',
      icon: Search,
      level: 'high',
      count: a.reviews.reduce((n, r) => n + r.count, 0),
      title: 'Reviews to finish',
      links: a.reviews.map((r) => ({
        label: `${r.count} ${r.label.toLowerCase()}`,
        to: stageLink(r.id)!,
      })),
    },
    {
      key: 'un',
      icon: UserPlus,
      level: 'high',
      count: a.unassigned,
      title: 'Tenders not assigned',
      sub: 'Choose an agent',
      to: stageLink(intakeStage.value?.id),
    },
  ]
  if (a.underQuery)
    rows.push({
      key: 'uq',
      icon: MessageCircle,
      level: 'high',
      count: a.underQuery.count,
      title: a.underQuery.label,
      sub: 'The buyer is waiting for a reply',
      to: stageLink(a.underQuery.id),
    })
  rows.push({
    key: 'won',
    icon: Wrench,
    level: 'high',
    count: a.wonNoEngineer,
    title: 'Won, installation not set up',
    sub: 'Fill in the installation report',
    to: typeLink('won', 'Won'),
  })
  if (a.ticketsNoEngineer !== null)
    rows.push({
      key: 'tk',
      icon: Ticket,
      level: 'high',
      count: a.ticketsNoEngineer,
      title: 'Tickets with no engineer',
      sub: 'The customer is waiting',
      to: '/tickets',
    })
  if (a.watchlist)
    rows.push({
      key: 'wl',
      icon: Eye,
      level: 'normal',
      count: a.watchlist.count,
      title: `${a.watchlist.label} tenders`,
      sub: a.watchlist.closingThisWeek
        ? `${a.watchlist.closingThisWeek} close this week`
        : 'None close this week',
      to: stageLink(a.watchlist.id),
    })
  return rows
})

const BADGE = {
  best: { text: 'Best', tone: PILL.green, icon: Trophy },
  fastest: {
    text: 'Fastest',
    tone: 'bg-purple-50 text-purple-700 dark:bg-purple-500/15 dark:text-purple-400',
    icon: Zap,
  },
  support: { text: 'Needs support', tone: PILL.amber, icon: AlertTriangle },
} as const

const agentColumns: TableColumn[] = [
  { key: 'name', label: 'Agent', sticky: true },
  { key: 'assigned', label: 'Assigned', align: 'right' },
  { key: 'open', label: 'Preparing', align: 'right' },
  { key: 'submitted', label: 'Bids sent', align: 'right' },
  { key: 'won', label: 'Won', align: 'right' },
  { key: 'awaiting', label: 'Awaiting', align: 'right' },
  { key: 'lost', label: 'Lost', align: 'right' },
  { key: 'missed', label: 'Missed', align: 'right' },
  { key: 'daysToBid', label: 'Days to bid', align: 'right' },
  { key: 'results', label: 'Results', class: 'min-w-36' },
]
const engineerColumns: TableColumn[] = [
  { key: 'name', label: 'Engineer', sticky: true },
  { key: 'sites', label: 'Sites done', align: 'right' },
  { key: 'items', label: 'Units installed', align: 'right' },
  { key: 'ticketsSolved', label: 'Tickets solved', align: 'right' },
  { key: 'ticketsOpen', label: 'Tickets open', align: 'right' },
  { key: 'progress', label: 'Installation', class: 'min-w-36' },
]
const resultParts = (a: DashAgent) => [
  { label: 'Won', value: a.won, color: SERIES.won },
  { label: 'Awaiting result', value: a.awaiting, color: SERIES.awaiting },
  { label: 'Lost', value: a.lost, color: SERIES.lost },
  { label: 'Missed', value: a.missed, color: SERIES.missed },
]
const installParts = (e: DashEngineer) => [
  { label: 'Installed', value: e.itemsInstalled, color: SERIES.won },
  { label: 'Left to install', value: e.itemsTotal - e.itemsInstalled, color: SERIES.left },
]
const of = (done: number, total: number) => (total ? `${done} of ${total}` : '—')

const capMax = computed(() => Math.max(1, ...(data.value?.capacity ?? []).map((c) => c.open)))
const pipeline = computed(() =>
  workflow.visibleStages.map((s) => ({ ...s, count: workflow.counts[s.id] ?? 0 })),
)
const pipeMax = computed(() => Math.max(1, ...pipeline.value.map((s) => s.count)))

const warrantyRows = computed(() => {
  const w = data.value?.support.assets?.warranty
  if (!w) return []
  return [
    { label: 'More than 90 days left', value: w.active, to: '/assets?warranty=active' },
    {
      label: 'Ends in 31–90 days',
      value: w.ending90 - w.ending30,
      to: '/assets?warranty=expiring_90',
    },
    { label: 'Ends within 30 days', value: w.ending30, to: '/assets?warranty=expiring_30' },
    { label: 'Expired', value: w.expired, to: '/assets?warranty=expired' },
    { label: 'No warranty date', value: w.noDate, to: '/assets?warranty=not_set' },
  ]
})
const warrantyMax = computed(() => Math.max(1, ...warrantyRows.value.map((r) => r.value)))
const cityMax = computed(() =>
  Math.max(1, ...(data.value?.support.assets?.byCity ?? []).map((c) => c.count)),
)
const ticketTone = (s: string) =>
  s === 'new' || s === 'reopened'
    ? PILL.red
    : s === 'resolved' || s === 'closed'
      ? PILL.green
      : PILL.amber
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
      <HighlightChips :items="highlights" />

      <!-- Welcome -->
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
            <template v-else>No deadline in the next 3 days.</template>
          </p>
          <div class="mt-4 flex flex-wrap gap-2">
            <UiButton
              v-if="can(PERMISSIONS.TENDER_IMPORT)"
              size="sm"
              @click="router.push('/tenders/import')"
            >
              Upload tenders
            </UiButton>
            <UiButton
              v-if="can(PERMISSIONS.USER_MANAGE)"
              size="sm"
              variant="outline"
              @click="router.push('/users')"
            >
              <Users class="size-4" aria-hidden="true" /> Users
            </UiButton>
            <UiButton
              v-if="can(PERMISSIONS.REPORT_VIEW)"
              size="sm"
              variant="outline"
              @click="router.push('/reports')"
            >
              Reports
            </UiButton>
          </div>
          <p class="mt-3 text-xs text-gray-500 dark:text-gray-400">
            <template v-if="data.upload.at">
              Last Excel upload {{ formatDate(data.upload.at) }}: {{ data.upload.created }} new,
              {{ data.upload.updated }} updated.
            </template>
            <template v-else>No Excel upload yet.</template>
          </p>
        </div>
        <dl class="grid grid-cols-3 gap-3 self-center">
          <div
            v-for="s in [
              { label: 'Bids sent', ...data.week.submitted },
              { label: 'Won', ...data.week.won },
              { label: 'New tenders', ...data.week.added },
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
            title="Next deadlines"
            subtitle="Bid not sent yet"
            :icon="CalendarClock"
            flush
          >
            <DeadlineList v-if="data.nextDeadlines.length" :items="data.nextDeadlines" show-agent />
            <p v-else class="px-4 py-8 text-center text-sm text-gray-500 dark:text-gray-400">
              No bid being prepared has a deadline ahead.
            </p>
          </UiCard>
        </div>
      </DashSection>

      <DashSection title="Team" note="Tenders assigned this financial year">
        <UiCard title="Agents" :icon="Users" flush>
          <DataTable
            :columns="agentColumns"
            :rows="data.agents"
            empty-text="No tender has been assigned to an agent this financial year."
          >
            <template #cell-name="{ row }">
              <span class="flex flex-wrap items-center gap-2">
                <span class="font-medium text-gray-800 dark:text-white/90">{{ row.name }}</span>
                <span
                  v-if="row.badge"
                  :class="[
                    'inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium',
                    BADGE[row.badge].tone,
                  ]"
                >
                  <component :is="BADGE[row.badge].icon" class="size-3" aria-hidden="true" />
                  {{ BADGE[row.badge].text }}
                </span>
              </span>
            </template>
            <template #cell-daysToBid="{ row }">{{ row.daysToBid ?? '—' }}</template>
            <template #cell-results="{ row }"><SegBar :parts="resultParts(row)" /></template>
          </DataTable>
          <template #footer>
            <SeriesKey :items="resultParts(data.agents[0] ?? ({} as DashAgent))" />
          </template>
        </UiCard>
        <UiCard v-if="data.engineers.length" title="Engineers" :icon="Wrench" flush>
          <DataTable :columns="engineerColumns" :rows="data.engineers">
            <template #cell-name="{ row }">
              <span class="flex flex-wrap items-center gap-2">
                <span class="font-medium text-gray-800 dark:text-white/90">{{ row.name }}</span>
                <span
                  v-if="row.badge"
                  :class="[
                    'inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium',
                    BADGE[row.badge].tone,
                  ]"
                >
                  <component :is="BADGE[row.badge].icon" class="size-3" aria-hidden="true" />
                  {{ BADGE[row.badge].text }}
                </span>
              </span>
            </template>
            <template #cell-sites="{ row }">{{ of(row.sitesDone, row.sitesTotal) }}</template>
            <template #cell-items="{ row }">{{ of(row.itemsInstalled, row.itemsTotal) }}</template>
            <template #cell-progress="{ row }"><SegBar :parts="installParts(row)" /></template>
          </DataTable>
          <template #footer>
            <SeriesKey :items="installParts(data.engineers[0]!)" />
          </template>
        </UiCard>
      </DashSection>

      <DashSection
        v-if="data.support.assets || data.support.tickets"
        title="Support"
        note="Installed units and service tickets"
      >
        <div class="grid grid-cols-2 gap-4 lg:grid-cols-4">
          <template v-if="data.support.assets">
            <KpiTile
              label="Units listed"
              :value="data.support.assets.itemsListed"
              :hint="`${data.support.assets.itemsInstalled} installed, ${data.support.assets.itemsListed - data.support.assets.itemsInstalled} left`"
            />
            <KpiTile
              label="Sites"
              :value="data.support.assets.places"
              :hint="`in ${plural(data.support.assets.cities, 'city', 'cities')}`"
            />
            <KpiTile
              label="Warranties ending"
              :value="data.support.assets.warranty.ending90"
              :hint="`in 90 days, ${data.support.assets.warranty.ending30} of them in 30`"
            />
          </template>
          <KpiTile
            v-if="data.support.tickets"
            label="Tickets open"
            :value="data.support.tickets.open"
            :hint="`${data.support.tickets.noEngineer} with no engineer, ${data.support.tickets.solved} solved`"
          />
        </div>
        <div class="grid grid-cols-1 gap-4 lg:grid-cols-3">
          <UiCard v-if="data.support.assets" title="Warranties" :icon="ShieldCheck">
            <template #header>
              <RouterLink to="/assets" class="text-xs font-medium text-blue-600 hover:underline">
                Open assets →
              </RouterLink>
            </template>
            <BarRow
              v-for="w in warrantyRows"
              :key="w.label"
              :label="w.label"
              :value="w.value"
              :max="warrantyMax"
              :to="w.to"
            />
          </UiCard>
          <UiCard v-if="data.support.assets" title="Units by city" :icon="MapPin">
            <BarRow
              v-for="c in data.support.assets.byCity"
              :key="c.city"
              :label="c.city"
              :value="c.count"
              :max="cityMax"
            />
            <p
              v-if="!data.support.assets.byCity.length"
              class="py-6 text-center text-sm text-gray-500 dark:text-gray-400"
            >
              No units listed yet.
            </p>
          </UiCard>
          <UiCard v-if="data.support.tickets" title="Latest tickets" :icon="Ticket" flush>
            <template #header>
              <RouterLink to="/tickets" class="text-xs font-medium text-blue-600 hover:underline">
                Open tickets →
              </RouterLink>
            </template>
            <ul
              v-if="data.support.tickets.latest.length"
              class="divide-y divide-gray-100 dark:divide-gray-800"
            >
              <li v-for="t in data.support.tickets.latest" :key="t.id">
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
                        [t.ticketNo, t.customer, t.engineer ?? 'No engineer']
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
              No service tickets yet.
            </p>
          </UiCard>
        </div>
      </DashSection>

      <ResultsSection
        title="Tender results"
        :performance="data.performance"
        :fy-start="data.fyStart"
      />

      <div class="grid grid-cols-1 items-start gap-4 lg:grid-cols-2">
        <UiCard
          title="Who can take the next tender"
          subtitle="Bids each agent is preparing now"
          :icon="Gauge"
        >
          <BarRow
            v-for="c in data.capacity"
            :key="c.id"
            :label="c.name"
            :value="c.open"
            :max="capMax"
          />
          <p v-if="data.capacity[0]" class="mt-3 text-xs text-gray-500 dark:text-gray-400">
            Most room: <b>{{ data.capacity[0].name }}</b>
          </p>
          <p v-else class="py-6 text-center text-sm text-gray-500 dark:text-gray-400">
            No active agents.
          </p>
        </UiCard>
        <UiCard title="Tender pipeline" subtitle="Where tenders are now" :icon="Workflow">
          <BarRow
            v-for="s in pipeline"
            :key="s.id"
            :label="s.label"
            :value="s.count"
            :max="pipeMax"
            :to="`/tenders?stage=${s.id}`"
          />
        </UiCard>
      </div>

      <WinRatesCards :win-rates="data.winRates" :look-at="data.lookAt" />

      <MoneySection
        :money="data.money"
        :monthly="data.performance.monthly"
        :fy-start="data.fyStart"
        :links="{
          won: `/tenders?type=won,execution,closed&title=Won`,
          lost: stageLink(lostStage?.id),
          missed: stageLink(missedStage?.id),
        }"
      />
    </div>
  </div>
</template>
