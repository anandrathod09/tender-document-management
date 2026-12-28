<script setup lang="ts">
import { IndianRupee, TrendingDown, Wallet } from 'lucide-vue-next'
import { computed } from 'vue'
import type { DashMoney, MonthlyRow } from '@tdm/shared'
import UiCard from '@/components/ui/UiCard.vue'
import BarRow from './BarRow.vue'
import DashSection from './DashSection.vue'
import { longDate, money, monthName, plural } from './format'
import { SERIES } from './palette'
import SegBar from './SegBar.vue'
import SeriesKey from './SeriesKey.vue'

/** Money won and missed this financial year, and where the rest stands now. */
const props = defineProps<{
  money: DashMoney
  monthly: MonthlyRow[]
  fyStart: string
  /** Links to the stage lists (admins); agents see only their own figures. */
  links?: { won?: string; lost?: string; missed?: string }
}>()
const m = computed(() => props.money)
const maxMonth = computed(() => Math.max(1, ...props.monthly.map((r) => r.wonValue)))
const best = computed(() =>
  props.monthly.reduce<MonthlyRow | null>(
    (b, r) => (r.wonValue > 0 && (!b || r.wonValue > b.wonValue) ? r : b),
    null,
  ),
)
const missedTotal = computed(() => m.value.lostValue + m.value.notBiddedValue)
const stands = computed(() => [
  {
    title: 'Bids awaiting result',
    sub: plural(m.value.awaitingCount, 'tender'),
    value: m.value.awaitingValue,
  },
  {
    title: 'Bids being prepared',
    sub: plural(m.value.openCount, 'tender'),
    value: m.value.openValue,
  },
  { title: 'EMD on awaiting bids', sub: 'Deposit to get back or keep', value: m.value.emdAwaiting },
  { title: 'EMD to get back', sub: 'On bids lost this year', value: m.value.emdLost },
  { title: 'Document fees', sub: 'On bids sent this year', value: m.value.docFeesSubmitted },
])
</script>

<template>
  <DashSection title="Financials" :note="`Financial year from ${longDate(fyStart)}`">
    <div class="grid grid-cols-1 gap-4 lg:grid-cols-2">
      <UiCard
        title="Total won amount"
        :subtitle="plural(m.wonCount, 'tender') + ' won'"
        :icon="IndianRupee"
      >
        <template v-if="links?.won" #header>
          <RouterLink :to="links.won" class="text-xs font-medium text-blue-600 hover:underline">
            Open won tenders →
          </RouterLink>
        </template>
        <p class="text-title-sm font-bold text-green-700 tabular-nums dark:text-green-400">
          {{ money(m.wonTotal) }}
        </p>
        <p class="mt-1 mb-3 text-xs text-gray-500 dark:text-gray-400">
          Won by month.
          <template v-if="best">
            Best month: <b>{{ monthName(best.month) }}, {{ money(best.wonValue) }}</b>
          </template>
        </p>
        <BarRow
          v-for="r in monthly"
          :key="r.month"
          :label="monthName(r.month)"
          :value="r.wonValue"
          :max="maxMonth"
          :text="money(r.wonValue)"
        />
        <p v-if="m.wonEstimated" class="mt-3 text-xs text-gray-500 dark:text-gray-400">
          {{ plural(m.wonEstimated, 'won tender') }} {{ m.wonEstimated === 1 ? 'has' : 'have' }} no
          award amount, so the estimated cost is used.
        </p>
      </UiCard>
      <UiCard title="Amount missed" subtitle="Lost, or deadline missed" :icon="TrendingDown">
        <p class="text-title-sm font-bold text-red-600 tabular-nums dark:text-red-400">
          {{ money(missedTotal) }}
        </p>
        <div class="mt-3 space-y-2">
          <SegBar
            :parts="[
              { label: 'Lost', value: m.lostValue, color: SERIES.lost },
              { label: 'Not bidded', value: m.notBiddedValue, color: SERIES.missed },
            ]"
          />
          <SeriesKey
            :items="[
              { label: 'Lost', color: SERIES.lost },
              { label: 'Not bidded', color: SERIES.missed },
            ]"
          />
        </div>
        <ul class="mt-4 divide-y divide-gray-100 dark:divide-gray-800">
          <li
            v-for="row in [
              { label: 'Lost', count: m.lostCount, value: m.lostValue, to: links?.lost },
              {
                label: 'Not bidded',
                count: m.notBiddedCount,
                value: m.notBiddedValue,
                to: links?.missed,
              },
            ]"
            :key="row.label"
          >
            <component
              :is="row.to ? 'RouterLink' : 'div'"
              :to="row.to"
              class="flex items-center justify-between gap-3 py-2.5 text-sm"
              :class="row.to && 'hover:text-blue-600'"
            >
              <span>
                <span class="block font-medium text-gray-800 dark:text-white/90">{{
                  row.label
                }}</span>
                <span class="text-xs text-gray-500 dark:text-gray-400">
                  {{ plural(row.count, 'tender') }}
                </span>
              </span>
              <span class="font-medium text-gray-800 tabular-nums dark:text-white/90">
                {{ money(row.value) }}
              </span>
            </component>
          </li>
        </ul>
      </UiCard>
    </div>
    <UiCard title="Where the money stands" subtitle="Estimated cost of each tender" :icon="Wallet">
      <ul class="grid grid-cols-1 gap-x-8 sm:grid-cols-2 lg:grid-cols-3">
        <li
          v-for="s in stands"
          :key="s.title"
          class="flex items-center justify-between gap-3 border-b border-gray-100 py-3 dark:border-gray-800"
        >
          <span class="min-w-0">
            <span class="block text-sm font-medium text-gray-800 dark:text-white/90">{{
              s.title
            }}</span>
            <span class="block text-xs text-gray-500 dark:text-gray-400">{{ s.sub }}</span>
          </span>
          <span class="shrink-0 font-medium text-gray-800 tabular-nums dark:text-white/90">
            {{ money(s.value) }}
          </span>
        </li>
      </ul>
    </UiCard>
  </DashSection>
</template>
