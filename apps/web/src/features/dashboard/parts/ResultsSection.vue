<script setup lang="ts">
import { ChartColumn } from 'lucide-vue-next'
import { computed } from 'vue'
import type { DashPerformance } from '@tdm/shared'
import UiCard from '@/components/ui/UiCard.vue'
import MonthlyChart from '@/features/reports/MonthlyChart.vue'
import DashSection from './DashSection.vue'
import { longDate, percent, plural } from './format'
import KpiTile from './KpiTile.vue'

/** Tenders assigned, bids sent, won, missed and the win rate this financial year, then by month. */
const props = defineProps<{
  title: string
  performance: DashPerformance
  fyStart: string
  /** Agent view: "to N agents" makes no sense for one person. */
  own?: boolean
}>()
const p = computed(() => props.performance)
</script>

<template>
  <DashSection :title="title" :note="`Financial year from ${longDate(fyStart)}`">
    <div class="grid grid-cols-2 gap-4 lg:grid-cols-5">
      <KpiTile
        label="Assigned"
        :value="p.assigned"
        :hint="own ? 'to you this year' : `to ${plural(p.agentCount, 'agent')}`"
      />
      <KpiTile label="Bids sent" :value="p.submitted" :hint="`${p.awaiting} awaiting result`" />
      <KpiTile label="Won" :value="p.won" :hint="`${p.lost} lost`" tone="green" />
      <KpiTile label="Not bidded" :value="p.notBidded" hint="deadline missed" />
      <KpiTile
        label="Win rate"
        :value="percent(p.winRate)"
        :hint="`${p.won} of ${p.won + p.lost} decided`"
      />
    </div>
    <UiCard title="Bids sent, won and lost by month" :icon="ChartColumn">
      <template #header>
        <RouterLink to="/reports" class="text-xs font-medium text-blue-600 hover:underline">
          Open reports →
        </RouterLink>
      </template>
      <MonthlyChart :rows="p.monthly" />
    </UiCard>
  </DashSection>
</template>
