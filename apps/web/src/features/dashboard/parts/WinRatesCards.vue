<script setup lang="ts">
import { Building2, Percent, Search } from 'lucide-vue-next'
import type { DashLookAt, DashWinRates, WinRate } from '@tdm/shared'
import UiCard from '@/components/ui/UiCard.vue'
import BarRow from './BarRow.vue'
import { money, PILL, plural } from './format'

/** Win rate by type, size and buyer (decided this financial year), and the tenders worth a look. */
defineProps<{ winRates: DashWinRates; lookAt: DashLookAt }>()
const text = (r: WinRate) => `${r.won} of ${r.decided}`
</script>

<template>
  <div class="grid grid-cols-1 gap-4 lg:grid-cols-3">
    <UiCard
      title="Win rate by type and size"
      subtitle="Won out of decided this year"
      :icon="Percent"
    >
      <BarRow
        v-for="r in winRates.byType"
        :key="r.label"
        :label="r.label"
        :value="r.won"
        :max="Math.max(1, r.decided)"
        :text="text(r)"
      />
      <hr class="my-2 border-gray-100 dark:border-gray-800" />
      <BarRow
        v-for="r in winRates.bySize"
        :key="r.label"
        :label="r.label"
        :value="r.won"
        :max="Math.max(1, r.decided)"
        :text="text(r)"
      />
      <p v-if="winRates.noAmount" class="mt-3 text-xs text-gray-500 dark:text-gray-400">
        {{ plural(winRates.noAmount, 'tender') }} with no estimated cost
        {{ winRates.noAmount === 1 ? 'is' : 'are' }} not in the size rows.
      </p>
    </UiCard>
    <UiCard title="Win rate by organisation" subtitle="Most decided first" :icon="Building2">
      <BarRow
        v-for="r in winRates.byOrganisation"
        :key="r.label"
        :label="r.label"
        :value="r.won"
        :max="Math.max(1, r.decided)"
        :text="text(r)"
      />
      <p
        v-if="!winRates.byOrganisation.length"
        class="py-6 text-center text-sm text-gray-500 dark:text-gray-400"
      >
        No tender was won or lost this year yet.
      </p>
    </UiCard>
    <UiCard title="Tenders to look at" :icon="Search" flush>
      <ul
        v-if="lookAt.biggestWin || lookAt.biggestMissed || lookAt.openLongest"
        class="divide-y divide-gray-100 dark:divide-gray-800"
      >
        <li
          v-for="item in [
            lookAt.biggestWin && {
              key: 'win',
              label: 'Biggest win',
              t: lookAt.biggestWin,
              pill: money(lookAt.biggestWin.amount),
              tone: 'green' as const,
            },
            lookAt.biggestMissed && {
              key: 'missed',
              label: 'Biggest missed',
              t: lookAt.biggestMissed,
              pill: money(lookAt.biggestMissed.amount),
              tone: 'red' as const,
            },
            lookAt.openLongest && {
              key: 'open',
              label: 'Open the longest',
              t: lookAt.openLongest,
              pill: plural(lookAt.openLongest.days, 'day'),
              tone: 'amber' as const,
            },
          ].filter((x) => !!x)"
          :key="item.key"
        >
          <RouterLink
            :to="`/tenders/${item.t.id}`"
            class="flex items-center gap-3 px-4 py-3 hover:bg-gray-50 dark:hover:bg-white/[0.02]"
          >
            <span class="min-w-0 flex-1">
              <span class="block text-xs text-gray-500 dark:text-gray-400">{{ item.label }}</span>
              <span
                class="block truncate text-sm font-medium text-gray-800 dark:text-white/90"
                :title="item.t.title"
              >
                {{ item.t.title }}
              </span>
              <span class="block truncate text-xs text-gray-500 dark:text-gray-400">
                {{ item.t.agent || 'No agent' }} · {{ item.t.referenceNo }}
              </span>
            </span>
            <span
              :class="[
                'shrink-0 rounded-full px-2 py-0.5 text-xs font-medium whitespace-nowrap',
                PILL[item.tone],
              ]"
            >
              {{ item.pill }}
            </span>
          </RouterLink>
        </li>
      </ul>
      <p v-else class="px-4 py-8 text-center text-sm text-gray-500 dark:text-gray-400">
        Nothing to show yet.
      </p>
    </UiCard>
  </div>
</template>
