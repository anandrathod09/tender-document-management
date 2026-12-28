<script setup lang="ts">
import { Bug, CheckCircle2 } from 'lucide-vue-next'
import { computed, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import type { ErrorReportList } from '@tdm/shared'
import { ACTION_ICONS } from '@/components/ui/actions'
import DataTable from '@/components/ui/DataTable.vue'
import EmptyState from '@/components/ui/EmptyState.vue'
import IconButton from '@/components/ui/IconButton.vue'
import type { TableColumn } from '@/components/ui/table'
import UiAlert from '@/components/ui/UiAlert.vue'
import UiBadge from '@/components/ui/UiBadge.vue'
import UiCard from '@/components/ui/UiCard.vue'
import UiPagination from '@/components/ui/UiPagination.vue'
import { timeAgo } from '@/features/notifications/noticeUi'
import { api, errorMessage } from '@/services/api'
import { formatDateTime } from '@/utils/format'
import { SOURCE_LABEL } from './errorUi'

/**
 * Unexpected errors on the live server, newest first. The same error
 * happening again counts up on one row. Open = not yet marked as fixed.
 */
const route = useRoute()
const router = useRouter()

const PAGE_SIZES = [5, 10, 20, 50]
const showFixed = computed(() => route.query.show === 'fixed')
const pageNo = computed(() => Math.max(1, Number(route.query.page) || 1))
const pageSize = computed(() => {
  const n = Number(route.query.size)
  return PAGE_SIZES.includes(n) ? n : 20
})

const list = ref<ErrorReportList | null>(null)
const loading = ref(true)
const error = ref('')

async function load() {
  loading.value = true
  try {
    const params = {
      status: showFixed.value ? 'resolved' : 'open',
      page: pageNo.value,
      pageSize: pageSize.value,
    }
    list.value = (await api.get<ErrorReportList>('/owner/errors', { params })).data
    error.value = ''
  } catch (err) {
    error.value = errorMessage(err)
  } finally {
    loading.value = false
  }
}
onMounted(load)
watch(() => [route.query.show, route.query.page, route.query.size], load)

function setQuery(changes: Record<string, string | undefined>) {
  void router.replace({ query: { ...route.query, ...changes } })
}

const columns: TableColumn[] = [
  { key: 'message', label: 'Error', sticky: true, class: 'min-w-72' },
  { key: 'source', label: 'Kind' },
  { key: 'client', label: 'Client' },
  { key: 'count', label: 'Times', align: 'right' },
  { key: 'lastSeenAt', label: 'Last seen' },
]

const tab = (active: boolean) => [
  'rounded-md px-3 py-1.5 text-theme-sm font-medium transition-colors',
  active
    ? 'bg-white text-gray-900 shadow-theme-xs dark:bg-gray-800 dark:text-white'
    : 'text-gray-500 hover:text-gray-900 dark:text-gray-400 dark:hover:text-white',
]
</script>

<template>
  <div>
    <UiAlert v-if="error" class="mb-4">{{ error }}</UiAlert>
    <UiCard
      :level="1"
      title="Server errors"
      subtitle="Unexpected errors on the live server. Each new one is also emailed to the team."
      :icon="Bug"
    >
      <template #header>
        <div
          class="inline-flex rounded-lg bg-gray-100 p-0.5 dark:bg-gray-900"
          role="group"
          aria-label="Show"
        >
          <button
            type="button"
            :class="tab(!showFixed)"
            :aria-pressed="!showFixed"
            @click="setQuery({ show: undefined, page: undefined })"
          >
            Open<template v-if="list?.openCount"> · {{ list.openCount }}</template>
          </button>
          <button
            type="button"
            :class="tab(showFixed)"
            :aria-pressed="showFixed"
            @click="setQuery({ show: 'fixed', page: undefined })"
          >
            Fixed
          </button>
        </div>
      </template>

      <DataTable
        :columns="columns"
        :rows="list?.items ?? []"
        :loading="loading && !list"
        loading-text="Loading errors..."
      >
        <template #cell-message="{ row }">
          <RouterLink
            :to="`/errors/${row.id}`"
            class="block text-sm font-medium break-words text-gray-800 hover:text-brand-600 dark:text-white/90"
          >
            {{ row.message }}
          </RouterLink>
          <p class="text-xs break-words text-gray-500 dark:text-gray-400">
            {{ row.name }} · {{ row.where }}
          </p>
        </template>
        <template #cell-source="{ row }">
          <UiBadge :color="SOURCE_LABEL[row.source].color">{{
            SOURCE_LABEL[row.source].label
          }}</UiBadge>
        </template>
        <template #cell-client="{ row }">
          <RouterLink
            v-if="row.organization"
            :to="`/organizations/${row.organization.id}`"
            class="text-sm whitespace-nowrap text-brand-500 hover:text-brand-600"
          >
            {{ row.organization.name }}
          </RouterLink>
          <span v-else class="text-sm text-gray-400">—</span>
        </template>
        <template #cell-count="{ row }">
          <span class="text-sm tabular-nums">{{ row.count.toLocaleString('en-IN') }}</span>
        </template>
        <template #cell-lastSeenAt="{ row }">
          <p class="text-sm whitespace-nowrap" :title="formatDateTime(row.lastSeenAt)">
            {{ timeAgo(row.lastSeenAt) }}
          </p>
          <p class="text-xs whitespace-nowrap text-gray-500">v{{ row.version }}</p>
        </template>
        <template #actions="{ row }">
          <IconButton
            :icon="ACTION_ICONS.view"
            :label="`Open the error: ${row.message}`"
            @click="router.push(`/errors/${row.id}`)"
          />
        </template>
        <template #empty>
          <EmptyState
            :icon="showFixed ? Bug : CheckCircle2"
            :title="showFixed ? 'Nothing marked as fixed yet' : 'No open errors'"
            :description="
              showFixed
                ? 'Errors you mark as fixed are listed here. One that happens again moves back to Open.'
                : 'The server has not hit any unexpected errors. New ones show up here and are emailed to the team.'
            "
          />
        </template>
      </DataTable>

      <template v-if="list && list.total > 0" #footer>
        <UiPagination
          :page="list.page"
          :page-size="list.pageSize"
          :total="list.total"
          :shown="list.items.length"
          noun="errors"
          :page-sizes="PAGE_SIZES"
          @change="(p) => setQuery({ page: p > 1 ? String(p) : undefined })"
          @page-size="(s) => setQuery({ size: String(s), page: undefined })"
        />
      </template>
    </UiCard>
  </div>
</template>
