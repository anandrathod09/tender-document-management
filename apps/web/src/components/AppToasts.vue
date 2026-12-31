<script setup lang="ts">
import { CircleAlert, CircleCheck, X } from 'lucide-vue-next'
import { useToast } from '@/composables/useToast'

/** The floating "Saved." messages (composables/useToast.ts), at the top centre of the screen. */
const { toasts, dismiss } = useToast()
</script>

<template>
  <div
    class="pointer-events-none fixed inset-x-4 top-20 z-99999 flex flex-col items-center gap-2 sm:inset-x-auto sm:left-1/2 sm:w-[440px] sm:-translate-x-1/2"
    aria-live="polite"
  >
    <TransitionGroup
      enter-from-class="-translate-y-2 opacity-0"
      enter-active-class="transition duration-200 ease-out motion-reduce:transition-none"
      leave-active-class="transition duration-150 ease-in motion-reduce:transition-none"
      leave-to-class="opacity-0"
    >
      <div
        v-for="t in toasts"
        :key="t.id"
        :role="t.kind === 'error' ? 'alert' : 'status'"
        class="pointer-events-auto flex w-full items-start gap-3 rounded-xl border border-gray-200 bg-white px-4 py-3 shadow-theme-lg dark:border-gray-800 dark:bg-gray-900"
      >
        <CircleCheck
          v-if="t.kind === 'success'"
          class="mt-0.5 size-5 shrink-0 text-success-500"
          aria-hidden="true"
        />
        <CircleAlert v-else class="mt-0.5 size-5 shrink-0 text-error-500" aria-hidden="true" />
        <p class="min-w-0 flex-1 text-theme-sm text-gray-700 dark:text-gray-300">{{ t.text }}</p>
        <button
          type="button"
          class="-my-1 -mr-2 flex size-8 shrink-0 items-center justify-center rounded-lg text-gray-400 hover:bg-gray-100 hover:text-gray-600 dark:hover:bg-white/10 dark:hover:text-gray-200"
          aria-label="Close message"
          @click="dismiss(t.id)"
        >
          <X class="size-4" aria-hidden="true" />
        </button>
      </div>
    </TransitionGroup>
  </div>
</template>
