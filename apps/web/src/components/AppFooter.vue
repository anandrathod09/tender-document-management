<script setup lang="ts">
import { APP_BUILT_AT, APP_COMMIT, APP_VERSION, PRODUCT_NAME } from '@/config'
import { vTooltip } from '@/directives/tooltip'

/**
 * The line at the bottom of every page: product name and the app version.
 * Hovering (or focusing) the version shows which build it is, so support
 * can tell exactly what a client is running.
 */
withDefaults(defineProps<{ centered?: boolean }>(), { centered: false })

const builtOn = new Date(APP_BUILT_AT).toLocaleDateString('en-IN', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
})
const build = [APP_COMMIT && `Build ${APP_COMMIT}`, builtOn].filter(Boolean).join(' · ')
const year = new Date().getFullYear()
</script>

<template>
  <footer
    :class="[
      'flex flex-wrap items-center gap-y-1 text-theme-xs text-gray-500 dark:text-gray-400',
      centered ? 'justify-center gap-x-2 text-center' : 'justify-between gap-x-3',
    ]"
  >
    <span>© {{ year }} {{ PRODUCT_NAME }}</span>
    <span v-if="centered" aria-hidden="true">·</span>
    <span
      v-tooltip="build"
      tabindex="0"
      class="rounded tabular-nums focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-500"
      :aria-label="`Version ${APP_VERSION}, ${build}`"
      >v{{ APP_VERSION }}</span
    >
  </footer>
</template>
