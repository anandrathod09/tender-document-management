<script setup lang="ts">
import { ArrowLeft, Bug, CheckCircle2, Copy, RotateCcw } from 'lucide-vue-next'
import { computed, onMounted, ref } from 'vue'
import { useRoute } from 'vue-router'
import type { ErrorReportDetail } from '@tdm/shared'
import PageHeader from '@/components/ui/PageHeader.vue'
import UiAlert from '@/components/ui/UiAlert.vue'
import UiBadge from '@/components/ui/UiBadge.vue'
import UiButton from '@/components/ui/UiButton.vue'
import UiCard from '@/components/ui/UiCard.vue'
import { api, errorMessage } from '@/services/api'
import { formatDateTime } from '@/utils/format'
import { SOURCE_LABEL } from './errorUi'

/** One server error: where, how often, the stack trace, and "Mark as fixed". */
const route = useRoute()
const id = route.params.id as string

const report = ref<ErrorReportDetail | null>(null)
const loadError = ref('')
const actionError = ref('')
const notice = ref('')
const saving = ref(false)
const copied = ref(false)

onMounted(async () => {
  try {
    report.value = (await api.get<ErrorReportDetail>(`/owner/errors/${id}`)).data
  } catch (err) {
    loadError.value = errorMessage(err)
  }
})

async function setResolved(resolved: boolean) {
  saving.value = true
  actionError.value = ''
  try {
    report.value = (
      await api.post<ErrorReportDetail>(`/owner/errors/${id}/resolve`, { resolved })
    ).data
    notice.value = resolved
      ? 'Marked as fixed. If it happens again it opens by itself and you get a new email.'
      : 'Opened again.'
  } catch (err) {
    actionError.value = errorMessage(err)
  } finally {
    saving.value = false
  }
}

/** Context values other than the ones shown above, as label/value pairs. */
const extra = computed(() =>
  Object.entries(report.value?.context ?? {})
    .filter(([, v]) => v !== null && v !== undefined && v !== '')
    .map(([k, v]) => [k, typeof v === 'object' ? JSON.stringify(v) : String(v)] as const),
)

const rows = computed(() => {
  const r = report.value
  if (!r) return []
  return [
    ['Where', r.where],
    ['Kind', SOURCE_LABEL[r.source].label],
    ['Times seen', r.count.toLocaleString('en-IN')],
    ['First seen', formatDateTime(r.firstSeenAt)],
    ['Last seen', formatDateTime(r.lastSeenAt)],
    ['Version (last seen)', r.version],
  ] as const
})

async function copyStack() {
  if (!report.value?.stack) return
  await navigator.clipboard.writeText(`${report.value.where}\n${report.value.stack}`)
  copied.value = true
  setTimeout(() => (copied.value = false), 2000)
}
</script>

<template>
  <div>
    <RouterLink
      to="/errors"
      class="mb-4 inline-flex items-center gap-1.5 text-sm text-gray-500 hover:text-gray-800 dark:text-gray-400 dark:hover:text-white/90"
    >
      <ArrowLeft class="size-4" aria-hidden="true" /> All errors
    </RouterLink>

    <UiAlert v-if="loadError">{{ loadError }}</UiAlert>

    <template v-else-if="report">
      <PageHeader :icon="Bug" :title="report.name" :description="report.message">
        <template #actions>
          <UiBadge :color="report.resolvedAt ? 'success' : 'error'">
            {{ report.resolvedAt ? 'Fixed' : 'Open' }}
          </UiBadge>
          <UiButton
            v-if="!report.resolvedAt"
            size="sm"
            variant="success"
            :disabled="saving"
            @click="setResolved(true)"
          >
            <CheckCircle2 class="size-4" aria-hidden="true" /> Mark as fixed
          </UiButton>
          <UiButton
            v-else
            size="sm"
            variant="secondary"
            :disabled="saving"
            @click="setResolved(false)"
          >
            <RotateCcw class="size-4" aria-hidden="true" /> Open again
          </UiButton>
        </template>
      </PageHeader>

      <UiAlert v-if="actionError" class="mb-4">{{ actionError }}</UiAlert>
      <UiAlert v-else-if="notice" variant="success" class="mb-4">{{ notice }}</UiAlert>

      <div class="grid gap-6 xl:grid-cols-3">
        <UiCard title="Details" class="self-start">
          <dl class="space-y-3 text-sm">
            <div v-for="[label, value] in rows" :key="label">
              <dt class="text-xs text-gray-500 dark:text-gray-400">{{ label }}</dt>
              <dd class="break-words text-gray-800 dark:text-white/90">{{ value }}</dd>
            </div>
            <div>
              <dt class="text-xs text-gray-500 dark:text-gray-400">Client (last seen)</dt>
              <dd>
                <RouterLink
                  v-if="report.organization"
                  :to="`/organizations/${report.organization.id}`"
                  class="text-brand-500 hover:text-brand-600"
                >
                  {{ report.organization.name }}
                </RouterLink>
                <span v-else class="text-gray-400">—</span>
              </dd>
            </div>
            <div v-if="report.resolvedAt">
              <dt class="text-xs text-gray-500 dark:text-gray-400">Marked as fixed</dt>
              <dd class="text-gray-800 dark:text-white/90">
                {{ formatDateTime(report.resolvedAt) }}
              </dd>
            </div>
            <div v-for="[label, value] in extra" :key="label">
              <dt class="font-mono text-xs text-gray-500 dark:text-gray-400">{{ label }}</dt>
              <dd class="font-mono text-xs break-all text-gray-800 dark:text-white/90">
                {{ value }}
              </dd>
            </div>
          </dl>
        </UiCard>

        <UiCard title="Stack trace" class="min-w-0 self-start xl:col-span-2">
          <template v-if="report.stack" #header>
            <UiButton size="xs" variant="secondary" @click="copyStack">
              <Copy class="size-4" aria-hidden="true" /> {{ copied ? 'Copied' : 'Copy' }}
            </UiButton>
          </template>
          <pre
            v-if="report.stack"
            class="max-h-[32rem] overflow-auto rounded-lg bg-gray-50 p-3 font-mono text-xs leading-relaxed whitespace-pre text-gray-700 dark:bg-gray-900 dark:text-gray-300"
            >{{ report.stack }}</pre>
          <p v-else class="text-sm text-gray-500 dark:text-gray-400">
            No stack trace was recorded for this error.
          </p>
        </UiCard>
      </div>
    </template>
  </div>
</template>
