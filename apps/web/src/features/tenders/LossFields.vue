<script lang="ts">
import { LOSS_REASON_LABELS, LOSS_REASONS, type LossReason } from '@tdm/shared'

/** What is typed in the loss boxes; amounts stay text until sent. */
export interface LossForm {
  lossReason: LossReason | ''
  winnerName: string
  winningAmount: string
  ourBidAmount: string
}

export const emptyLoss = (): LossForm => ({
  lossReason: '',
  winnerName: '',
  winningAmount: '',
  ourBidAmount: '',
})

const toAmount = (v: string) => {
  const s = v.replace(/,/g, '').trim()
  return s === '' ? null : Number(s)
}

/**
 * Checks the boxes and returns what to send, or the messages to show.
 * The reason is required; winner and prices are optional.
 */
export function lossPayload(
  f: LossForm,
  withWinner: boolean,
): { ok: true; body: Record<string, unknown> } | { ok: false; errors: Record<string, string> } {
  const errors: Record<string, string> = {}
  if (!f.lossReason) errors.lossReason = 'Choose why the bid was lost'
  const winning = toAmount(f.winningAmount)
  const ours = toAmount(f.ourBidAmount)
  if (withWinner && winning !== null && !(winning >= 0)) errors.winningAmount = 'Enter an amount'
  if (withWinner && ours !== null && !(ours >= 0)) errors.ourBidAmount = 'Enter an amount'
  if (Object.keys(errors).length) return { ok: false, errors }
  return {
    ok: true,
    body: {
      lossReason: f.lossReason,
      ...(withWinner && {
        winnerName: f.winnerName.trim() || undefined,
        winningAmount: winning ?? undefined,
        ourBidAmount: ours ?? undefined,
      }),
    },
  }
}

export const LOSS_REASON_OPTIONS = LOSS_REASONS.map((r) => ({
  value: r,
  label: LOSS_REASON_LABELS[r],
}))
</script>

<script setup lang="ts">
import { onMounted, ref, useId } from 'vue'
import UiInput from '@/components/ui/UiInput.vue'
import UiSelect from '@/components/ui/UiSelect.vue'
import { api } from '@/services/api'

/**
 * The boxes asked for when a bid is lost: why, and (when known) who won at
 * what price and what we quoted. Winners typed before are suggested.
 */
const form = defineModel<LossForm>({ required: true })
const props = defineProps<{
  errors: Record<string, string>
  /** Off for several tenders at once: the winner differs per tender. */
  withWinner?: boolean
}>()

const listId = `competitors-${useId()}`
const competitors = ref<string[]>([])
onMounted(async () => {
  if (!props.withWinner) return
  try {
    competitors.value = (await api.get<string[]>('/tenders/competitors')).data
  } catch {
    // Suggestions only; typing still works.
  }
})
</script>

<template>
  <div class="space-y-4">
    <UiSelect
      v-model="form.lossReason"
      label="Why was the bid lost?"
      :options="LOSS_REASON_OPTIONS"
      placeholder="-- Choose a reason --"
      :error="form.lossReason ? undefined : errors.lossReason"
      required
    />
    <template v-if="withWinner">
      <UiInput
        v-model="form.winnerName"
        label="Won by"
        :list="listId"
        :error="errors.winnerName"
        placeholder="Company that won, if known"
        autocomplete="off"
      />
      <datalist :id="listId">
        <option v-for="c in competitors" :key="c" :value="c" />
      </datalist>
      <div class="grid gap-4 sm:grid-cols-2">
        <UiInput
          v-model="form.winningAmount"
          label="Winning price (₹)"
          inputmode="decimal"
          :error="errors.winningAmount"
        />
        <UiInput
          v-model="form.ourBidAmount"
          label="Our price (₹)"
          inputmode="decimal"
          :error="errors.ourBidAmount"
        />
      </div>
      <p class="-mt-2 text-theme-xs text-gray-500 dark:text-gray-400">
        Winner and prices are optional. Add them later on the tender if the result is not out yet.
      </p>
    </template>
  </div>
</template>
