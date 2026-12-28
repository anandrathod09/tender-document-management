<script setup lang="ts">
import { computed } from 'vue'
import type { RouteLocationRaw } from 'vue-router'

/** One labelled bar: how much of `max` this row has. The number is always written out. */
const props = defineProps<{
  label: string
  value: number
  max: number
  /** Written instead of the value, e.g. "3 of 5". */
  text?: string
  to?: RouteLocationRaw
}>()
const width = computed(() =>
  props.max > 0 && props.value > 0 ? `${Math.max(2, (props.value / props.max) * 100)}%` : '0%',
)
</script>

<template>
  <component
    :is="to ? 'RouterLink' : 'div'"
    :to="to"
    :class="[
      'grid grid-cols-[minmax(0,9rem)_1fr_auto] items-center gap-3 py-1.5 text-sm sm:grid-cols-[minmax(0,11rem)_1fr_auto]',
      to && 'rounded-sm hover:bg-gray-50 dark:hover:bg-white/[0.03]',
    ]"
  >
    <span class="truncate text-gray-600 dark:text-gray-400" :title="label">{{ label }}</span>
    <span class="h-2 overflow-hidden rounded-full bg-gray-100 dark:bg-white/5" aria-hidden="true">
      <span class="block h-full rounded-full bg-brand-500" :style="{ width }" />
    </span>
    <span class="text-right font-medium text-gray-800 tabular-nums dark:text-white/90">
      {{ text ?? value }}
    </span>
  </component>
</template>
