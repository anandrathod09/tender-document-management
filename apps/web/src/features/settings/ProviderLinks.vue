<script setup lang="ts">
import { ExternalLink } from 'lucide-vue-next'
import type { ProviderLink } from './mailProviders'

/** Buttons that open an email provider's own settings or help pages in a new tab. */
defineProps<{ links: ProviderLink[] }>()
</script>

<template>
  <div v-if="links.length" class="flex flex-wrap gap-2">
    <a
      v-for="l in links"
      :key="l.href"
      :href="l.href"
      target="_blank"
      rel="noopener noreferrer"
      class="inline-flex h-9 items-center gap-1.5 rounded-md border border-gray-300 bg-white px-3 text-xs text-gray-700 transition hover:bg-gray-100 dark:border-white/10 dark:bg-transparent dark:text-gray-300 dark:hover:bg-white/10"
    >
      {{ l.label }}
      <ExternalLink class="size-3.5" aria-hidden="true" />
      <span class="sr-only">(opens in a new tab)</span>
    </a>
  </div>
</template>
