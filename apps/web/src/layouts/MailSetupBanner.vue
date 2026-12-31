<script setup lang="ts">
import { Mail, X } from 'lucide-vue-next'
import { computed, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import type { MailSettings } from '@tdm/shared'
import { PERMISSIONS } from '@tdm/shared/permissions'
import ModalCallout from '@/components/ui/ModalCallout.vue'
import UiButton from '@/components/ui/UiButton.vue'
import { api } from '@/services/api'
import { useAuthStore } from '@/stores/auth'

/**
 * On the dashboard, reminds the people who manage settings to set up email
 * sending, until the company has chosen: its own mailbox, or the shared
 * sender with a reply-to address. "Not now" hides it for a week.
 */
const auth = useAuthStore()
const route = useRoute()
const router = useRouter()
const allowed = computed(() => !!auth.tenant && auth.can(PERMISSIONS.SETTINGS_MANAGE))
const settings = ref<MailSettings | null>(null)

const HIDE_DAYS = 7
const key = computed(() => `mail-banner-hidden:${auth.tenant?.organization.id ?? ''}`)
const hiddenUntil = ref(0)

async function load() {
  if (!allowed.value) return
  hiddenUntil.value = Number(localStorage.getItem(key.value) ?? 0)
  try {
    settings.value = (await api.get<MailSettings>('/workspace/settings/mail')).data
  } catch {
    settings.value = null
  }
}
// Checked each time the dashboard opens, so it goes away once email is set up.
watch(
  () => route.path,
  (path) => {
    if (path === '/dashboard') void load()
  },
  { immediate: true },
)

const shown = computed(
  () =>
    allowed.value &&
    route.path === '/dashboard' &&
    !!settings.value &&
    !settings.value.ownEnabled &&
    !settings.value.replyTo &&
    Date.now() > hiddenUntil.value,
)
function hide() {
  hiddenUntil.value = Date.now() + HIDE_DAYS * 86_400_000
  localStorage.setItem(key.value, String(hiddenUntil.value))
}
</script>

<template>
  <div v-if="shown" class="mb-4" role="status">
    <ModalCallout
      tone="info"
      :icon="Mail"
      lead="Set up your email: "
      class="items-center rounded-md"
    >
      send invitations, assignments and reminders from your own company address, so replies come
      straight back to you. It takes about 10 minutes.
      <span class="mt-2 flex flex-wrap items-center gap-2 sm:mt-0 sm:ml-2 sm:inline-flex">
        <UiButton size="xs" @click="router.push('/settings/general#email')">Set up email</UiButton>
        <button
          type="button"
          class="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs hover:bg-black/5 dark:hover:bg-white/10"
          @click="hide"
        >
          <X class="size-3.5" aria-hidden="true" /> Not now
        </button>
      </span>
    </ModalCallout>
  </div>
</template>
