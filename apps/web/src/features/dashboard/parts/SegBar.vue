<script setup lang="ts">
import { computed } from 'vue'

/**
 * One bar split into parts (e.g. won, awaiting, lost, missed), with a 2px gap
 * between the parts. The numbers are also read out, so colour is never the
 * only way to tell them apart.
 */
const props = defineProps<{ parts: { label: string; value: number; color: string }[] }>()
const total = computed(() => props.parts.reduce((n, p) => n + p.value, 0))
const shown = computed(() => props.parts.filter((p) => p.value > 0))
const summary = computed(() => props.parts.map((p) => `${p.label} ${p.value}`).join(', '))
</script>

<template>
  <div class="dash-viz flex h-2.5 w-full min-w-24 gap-0.5" role="img" :aria-label="summary">
    <span
      v-for="p in shown"
      :key="p.label"
      class="h-full first:rounded-l-full last:rounded-r-full"
      :style="{ width: `${(p.value / total) * 100}%`, background: p.color }"
      :title="`${p.label}: ${p.value}`"
    />
    <span v-if="!total" class="h-full w-full rounded-full bg-gray-100 dark:bg-white/5" />
  </div>
</template>
