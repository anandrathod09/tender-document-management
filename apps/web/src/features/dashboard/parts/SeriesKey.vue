<script setup lang="ts">
/** Legend for a SegBar or chart: a colour swatch and a name for each series. */
defineProps<{ items: { label: string; color: string }[] }>()
</script>

<template>
  <ul
    class="dash-key flex flex-wrap gap-x-4 gap-y-1 text-theme-xs text-gray-600 dark:text-gray-400"
  >
    <li v-for="i in items" :key="i.label" class="flex items-center gap-1.5">
      <span class="size-2.5 rounded-sm" :style="{ background: i.color }" aria-hidden="true" />
      {{ i.label }}
    </li>
  </ul>
</template>
