<script setup lang="ts">
/** A headline number with its label and a short line under it (as on the Reports page). */
defineProps<{ label: string; value: string | number; hint?: string; tone?: 'red' | 'green' }>()
</script>

<template>
  <div
    class="rounded-md border border-gray-200 bg-white p-5 dark:border-gray-800 dark:bg-white/[0.03]"
  >
    <p class="text-sm text-gray-500 dark:text-gray-400">{{ label }}</p>
    <p
      :class="[
        'mt-2 text-title-sm font-bold tabular-nums',
        tone === 'red'
          ? 'text-red-600 dark:text-red-400'
          : tone === 'green'
            ? 'text-green-700 dark:text-green-400'
            : 'text-gray-800 dark:text-white/90',
      ]"
    >
      {{ value }}
    </p>
    <p v-if="hint" class="mt-1 text-theme-xs text-gray-500 dark:text-gray-400">{{ hint }}</p>
  </div>
</template>
