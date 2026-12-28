<script setup lang="ts">
import type { DashDeadline } from '@tdm/shared'
import { dueLabel, localToday, money, PILL } from './format'

/** Tenders with their deadline pill, the agent and the stage; each opens the tender. */
defineProps<{ items: (DashDeadline & { amount?: number })[]; showAgent?: boolean }>()
const today = localToday()
</script>

<template>
  <ul class="divide-y divide-gray-100 dark:divide-gray-800">
    <li v-for="t in items" :key="t.id">
      <RouterLink
        :to="`/tenders/${t.id}`"
        class="flex items-center gap-3 px-4 py-2.5 hover:bg-gray-50 dark:hover:bg-white/[0.02]"
      >
        <span
          :class="[
            'w-20 shrink-0 rounded-full px-2 py-0.5 text-center text-xs font-medium',
            PILL[dueLabel(t.deadline, today).tone],
          ]"
        >
          {{ dueLabel(t.deadline, today).text }}
        </span>
        <span class="min-w-0 flex-1">
          <span
            class="block truncate text-sm font-medium text-gray-800 dark:text-white/90"
            :title="t.title"
          >
            {{ t.title }}
          </span>
          <span class="block truncate text-xs text-gray-500 dark:text-gray-400">
            <template v-if="showAgent">{{ t.agent || 'No agent' }} · </template
            >{{ t.stage.label }} · {{ t.referenceNo }}
          </span>
        </span>
        <span
          v-if="t.amount !== undefined"
          class="shrink-0 text-sm font-medium text-gray-700 tabular-nums dark:text-gray-300"
        >
          {{ money(t.amount) }}
        </span>
      </RouterLink>
    </li>
  </ul>
</template>
