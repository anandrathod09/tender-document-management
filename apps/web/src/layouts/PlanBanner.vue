<script setup lang="ts">
import { X } from 'lucide-vue-next'
import { computed, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { PLAN_REMINDER_DAYS, type SubscriptionStatus } from '@tdm/shared'
import { PERMISSIONS } from '@tdm/shared/permissions'
import ModalCallout from '@/components/ui/ModalCallout.vue'
import UiButton from '@/components/ui/UiButton.vue'
import { api } from '@/services/api'
import { useAuthStore } from '@/stores/auth'
import { formatDate } from '@/utils/format'

/**
 * Reminds the people who manage billing, on every page, that the plan or
 * free trial ends soon (the same days as the reminder email) or has ended.
 * A warning can be closed for the day; an ended plan stays until renewed.
 */
const auth = useAuthStore()
const route = useRoute()
const router = useRouter()
const status = ref<SubscriptionStatus | null>(null)
const allowed = computed(() => !!auth.tenant && auth.can(PERMISSIONS.SETTINGS_MANAGE))

async function load() {
  if (!allowed.value) return
  try {
    status.value = (await api.get<SubscriptionStatus>('/billing/status')).data
  } catch {
    status.value = null
  }
}
onMounted(load)
// After a payment on the Billing page the banner should go away.
watch(
  () => route.path,
  (to, from) => {
    if (from === '/billing' && to !== '/billing') void load()
  },
)

const today = () => new Date().toLocaleDateString('en-CA')
const KEY = 'plan-banner-closed'
const closedFor = ref(localStorage.getItem(KEY))
const closeKey = computed(() => `${status.value?.endsAt}|${today()}`)

const notice = computed(() => {
  const s = status.value
  if (!s?.endsAt || s.daysLeft === null) return null
  const what = s.state === 'trial' ? 'free trial' : 'plan'
  const when = s.daysLeft <= 0 ? 'today' : s.daysLeft === 1 ? 'tomorrow' : `in ${s.daysLeft} days`
  if (s.state === 'expired')
    return {
      tone: 'danger' as const,
      lead: 'Plan ended: ',
      text: `the ${what} ended on ${formatDate(s.endsAt)}. Renew to keep using the workspace.`,
      action: 'Renew now',
      closable: false,
    }
  if (s.state === 'grace')
    return {
      tone: 'danger' as const,
      lead: 'Renewal due: ',
      text: `the ${what} ended on ${formatDate(s.endsAt)}. Please renew before ${formatDate(s.graceEndsAt)} to avoid interruption.`,
      action: 'Renew now',
      closable: false,
    }
  if (s.daysLeft > PLAN_REMINDER_DAYS) return null
  return {
    tone: 'warning' as const,
    lead: s.state === 'trial' ? 'Free trial ending: ' : 'Plan ending: ',
    text: `the ${what} ends ${when} (${formatDate(s.endsAt)}). ${s.state === 'trial' ? 'Choose a plan' : 'Renew'} to keep going without interruption.`,
    action: s.state === 'trial' ? 'Choose a plan' : 'Renew',
    closable: true,
  }
})
const shown = computed(
  () =>
    allowed.value &&
    notice.value &&
    route.path !== '/billing' &&
    !(notice.value.closable && closedFor.value === closeKey.value),
)
function close() {
  localStorage.setItem(KEY, closeKey.value)
  closedFor.value = closeKey.value
}
</script>

<template>
  <div v-if="shown && notice" class="mb-4" role="status">
    <ModalCallout :tone="notice.tone" :lead="notice.lead" class="items-center rounded-md">
      {{ notice.text }}
      <span class="mt-2 flex flex-wrap items-center gap-2 sm:mt-0 sm:ml-2 sm:inline-flex">
        <UiButton
          size="xs"
          :variant="notice.tone === 'danger' ? 'danger' : 'primary'"
          @click="router.push('/billing')"
        >
          {{ notice.action }}
        </UiButton>
        <button
          v-if="notice.closable"
          type="button"
          class="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs hover:bg-black/5 dark:hover:bg-white/10"
          @click="close"
        >
          <X class="size-3.5" aria-hidden="true" /> Hide for today
        </button>
      </span>
    </ModalCallout>
  </div>
</template>
