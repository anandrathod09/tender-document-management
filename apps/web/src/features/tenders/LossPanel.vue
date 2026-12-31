<script setup lang="ts">
import { TrendingDown } from 'lucide-vue-next'
import { computed, ref } from 'vue'
import { LOSS_REASON_LABELS, type TenderDetail } from '@tdm/shared'
import UiAlert from '@/components/ui/UiAlert.vue'
import UiButton from '@/components/ui/UiButton.vue'
import UiCard from '@/components/ui/UiCard.vue'
import { useToast } from '@/composables/useToast'
import { api, errorMessage, fieldErrors } from '@/services/api'
import { formatINR } from '@/utils/tenders'
import LossFields, { emptyLoss, lossPayload, type LossForm } from './LossFields.vue'

/**
 * Why a lost bid was lost, and who won it at what price. The winner is often
 * published weeks later, so people who move tenders can fill it in here.
 */
const props = defineProps<{ tender: TenderDetail; canEdit: boolean }>()
const emit = defineEmits<{ changed: [tender: TenderDetail] }>()
const toast = useToast()

const editing = ref(false)
const form = ref<LossForm>(emptyLoss())
const errors = ref<Record<string, string>>({})
const error = ref('')
const saving = ref(false)

const t = computed(() => props.tender)
/** How much higher our price was than the winner's. */
const gap = computed(() => {
  const { winningAmount: w, ourBidAmount: o } = t.value
  if (w === null || o === null || w <= 0) return null
  return (o - w) / w
})
const gapText = computed(() => {
  const g = gap.value
  if (g === null) return null
  const pct = Math.abs(g * 100)
    .toFixed(1)
    .replace(/\.0$/, '')
  return g > 0
    ? `${pct}% above the winner`
    : g < 0
      ? `${pct}% below the winner`
      : 'Same as the winner'
})

function edit() {
  const x = t.value
  form.value = {
    lossReason: x.lossReason ?? '',
    winnerName: x.winnerName ?? '',
    winningAmount: x.winningAmount === null ? '' : String(x.winningAmount),
    ourBidAmount: x.ourBidAmount === null ? '' : String(x.ourBidAmount),
  }
  errors.value = {}
  error.value = ''
  editing.value = true
}

async function save() {
  const checked = lossPayload(form.value, true)
  if (!checked.ok) {
    errors.value = checked.errors
    return
  }
  errors.value = {}
  error.value = ''
  saving.value = true
  try {
    // Empty boxes clear what was saved before.
    const { data } = await api.put<TenderDetail>(`/tenders/${t.value.id}/loss`, {
      winnerName: null,
      winningAmount: null,
      ourBidAmount: null,
      ...checked.body,
    })
    editing.value = false
    emit('changed', data)
    toast.success('Loss details saved.')
  } catch (err) {
    errors.value = fieldErrors(err)
    if (!Object.keys(errors.value).length) error.value = errorMessage(err)
  } finally {
    saving.value = false
  }
}

const row = 'flex items-start justify-between gap-4 py-2.5 text-sm'
const label = 'text-gray-500 dark:text-gray-400'
const value = 'text-right font-medium text-gray-800 dark:text-white/90'
</script>

<template>
  <UiCard title="Why it was lost" :icon="TrendingDown">
    <form v-if="editing" class="space-y-4" novalidate @submit.prevent="save">
      <UiAlert v-if="error">{{ error }}</UiAlert>
      <LossFields v-model="form" :errors="errors" with-winner />
      <div class="flex gap-3">
        <UiButton type="submit" :loading="saving">Save</UiButton>
        <UiButton variant="secondary" :disabled="saving" @click="editing = false">Cancel</UiButton>
      </div>
    </form>
    <template v-else>
      <dl class="divide-y divide-gray-100 dark:divide-gray-800">
        <div :class="row">
          <dt :class="label">Reason</dt>
          <dd :class="value">
            {{ t.lossReason ? LOSS_REASON_LABELS[t.lossReason] : 'Not given' }}
          </dd>
        </div>
        <div :class="row">
          <dt :class="label">Won by</dt>
          <dd :class="value">{{ t.winnerName ?? 'Not known yet' }}</dd>
        </div>
        <div v-if="t.winningAmount !== null" :class="row">
          <dt :class="label">Winning price</dt>
          <dd :class="value">{{ formatINR(t.winningAmount) }}</dd>
        </div>
        <div v-if="t.ourBidAmount !== null" :class="row">
          <dt :class="label">Our price</dt>
          <dd :class="value">
            {{ formatINR(t.ourBidAmount) }}
            <span
              v-if="gapText"
              class="block text-theme-xs font-normal text-gray-500 dark:text-gray-400"
            >
              {{ gapText }}
            </span>
          </dd>
        </div>
      </dl>
      <UiButton v-if="canEdit" variant="outline" size="sm" class="mt-4" block @click="edit">
        {{ t.winnerName ? 'Edit' : 'Add winner and prices' }}
      </UiButton>
    </template>
  </UiCard>
</template>
