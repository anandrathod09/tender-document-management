<script setup lang="ts">
import { ChevronRight } from 'lucide-vue-next'
import type { Component } from 'vue'
import type { RouteLocationRaw } from 'vue-router'

/**
 * "Needs your attention": one row per kind of work, most urgent first. A row
 * with nothing in it says "All clear" so the list never looks broken.
 */
export interface AttentionRow {
  key: string
  icon: Component
  level: 'urgent' | 'high' | 'normal'
  count: number
  title: string
  sub?: string
  to?: RouteLocationRaw
  /** Small links under the title, e.g. one per review stage. */
  links?: { label: string; to: RouteLocationRaw }[]
}
defineProps<{ rows: AttentionRow[] }>()

const LEVEL = {
  urgent: {
    icon: 'bg-red-50 text-red-600 dark:bg-red-500/15 dark:text-red-400',
    count: 'text-red-600 dark:text-red-400',
    pill: 'bg-red-50 text-red-700 dark:bg-red-500/15 dark:text-red-400',
    label: 'Urgent',
  },
  high: {
    icon: 'bg-amber-50 text-amber-600 dark:bg-amber-500/15 dark:text-amber-400',
    count: 'text-amber-600 dark:text-amber-400',
    pill: 'bg-amber-50 text-amber-700 dark:bg-amber-500/15 dark:text-amber-400',
    label: 'High',
  },
  normal: {
    icon: 'bg-blue-50 text-blue-600 dark:bg-blue-500/15 dark:text-blue-400',
    count: 'text-blue-600 dark:text-blue-400',
    pill: 'bg-blue-50 text-blue-700 dark:bg-blue-500/15 dark:text-blue-400',
    label: 'Normal',
  },
} as const
</script>

<template>
  <ul class="divide-y divide-gray-100 dark:divide-gray-800">
    <li v-for="r in rows" :key="r.key" class="relative">
      <div class="flex items-center gap-3 px-4 py-3">
        <span
          :class="[
            'flex size-9 shrink-0 items-center justify-center rounded-lg',
            r.count
              ? LEVEL[r.level].icon
              : 'bg-gray-100 text-gray-400 dark:bg-white/5 dark:text-gray-500',
          ]"
          aria-hidden="true"
        >
          <component :is="r.icon" class="size-4.5" />
        </span>
        <strong
          :class="[
            'w-8 shrink-0 text-xl tabular-nums',
            r.count ? LEVEL[r.level].count : 'text-gray-400 dark:text-gray-500',
          ]"
        >
          {{ r.count }}
        </strong>
        <span class="min-w-0 flex-1">
          <component
            :is="r.to ? 'RouterLink' : 'span'"
            :to="r.to"
            class="block text-sm font-medium text-gray-800 after:absolute after:inset-0 dark:text-white/90"
            :class="!r.to && 'after:hidden'"
          >
            {{ r.title }}
          </component>
          <span
            v-if="r.links?.length"
            class="relative z-10 text-xs text-gray-500 dark:text-gray-400"
          >
            <template v-for="(l, i) in r.links" :key="i">
              <template v-if="i">, </template>
              <RouterLink :to="l.to" class="hover:underline">{{ l.label }}</RouterLink>
            </template>
          </span>
          <span v-else-if="r.sub" class="block text-xs text-gray-500 dark:text-gray-400">
            {{ r.sub }}
          </span>
        </span>
        <span
          :class="[
            'hidden shrink-0 rounded-full px-2 py-0.5 text-xs font-medium sm:inline',
            r.count
              ? LEVEL[r.level].pill
              : 'bg-green-50 text-green-700 dark:bg-green-500/15 dark:text-green-400',
          ]"
        >
          {{ r.count ? LEVEL[r.level].label : 'All clear' }}
        </span>
        <ChevronRight
          :class="['size-4 shrink-0 text-gray-400', !r.to && 'invisible']"
          aria-hidden="true"
        />
      </div>
    </li>
  </ul>
</template>
