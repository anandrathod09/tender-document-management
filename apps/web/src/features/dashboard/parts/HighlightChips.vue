<script setup lang="ts">
import type { Component } from 'vue'
import type { RouteLocationRaw } from 'vue-router'

/** A row of short facts worth knowing today. Only facts with something to say are passed in. */
export interface Highlight {
  key: string
  icon: Component
  tone: 'red' | 'amber' | 'green' | 'blue' | 'purple'
  title: string
  text: string
  to?: RouteLocationRaw
}
defineProps<{ items: Highlight[] }>()

const TONE = {
  red: 'text-red-600 dark:text-red-400',
  amber: 'text-amber-600 dark:text-amber-400',
  green: 'text-green-600 dark:text-green-400',
  blue: 'text-blue-600 dark:text-blue-400',
  purple: 'text-purple-600 dark:text-purple-400',
} as const
</script>

<template>
  <ul v-if="items.length" class="custom-scrollbar -mx-1 flex gap-3 overflow-x-auto px-1 pb-1">
    <li v-for="h in items" :key="h.key" class="shrink-0">
      <component
        :is="h.to ? 'RouterLink' : 'div'"
        :to="h.to"
        class="flex items-center gap-2.5 rounded-md border border-gray-200 bg-white px-3 py-2 text-sm dark:border-gray-800 dark:bg-white/[0.03]"
        :class="h.to && 'hover:border-gray-300 dark:hover:border-gray-700'"
      >
        <component :is="h.icon" :class="['size-4 shrink-0', TONE[h.tone]]" aria-hidden="true" />
        <span class="font-medium text-gray-800 dark:text-white/90">{{ h.title }}</span>
        <span class="text-gray-500 dark:text-gray-400">{{ h.text }}</span>
      </component>
    </li>
  </ul>
</template>
