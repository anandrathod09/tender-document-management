<script setup lang="ts">
/** A dashboard section: its heading, a short note on the right, and the cards. */
defineProps<{ title: string; note?: string }>()
</script>

<template>
  <section class="space-y-4">
    <div class="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
      <h2 class="text-base font-semibold text-gray-700 dark:text-gray-200">{{ title }}</h2>
      <span v-if="note" class="text-xs text-gray-500 dark:text-gray-400">{{ note }}</span>
    </div>
    <slot />
  </section>
</template>
