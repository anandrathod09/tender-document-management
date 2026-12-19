<script setup lang="ts">
import { ArrowDown, ArrowUp, GripVertical, RotateCcw } from 'lucide-vue-next'
import { computed, ref, watch } from 'vue'
import type {
  CompanySummary,
  CompliancePartKind,
  CompliancePackSummary,
  FileSummary,
  LetterLibrary,
  TenderDetail,
} from '@tdm/shared'
import { COMPLIANCE_LETTERS } from '@tdm/shared'
import { PERMISSIONS } from '@tdm/shared/permissions'
import IconButton from '@/components/ui/IconButton.vue'
import UiAlert from '@/components/ui/UiAlert.vue'
import UiButton from '@/components/ui/UiButton.vue'
import UiModal from '@/components/ui/UiModal.vue'
import UiSelect from '@/components/ui/UiSelect.vue'
import { api, errorMessage } from '@/services/api'
import { useAuthStore } from '@/stores/auth'

const props = defineProps<{
  open: boolean
  tender: TenderDetail
  companies: CompanySummary[]
  tenderDocs: FileSummary[]
}>()
const emit = defineEmits<{ close: []; requested: [pack: CompliancePackSummary] }>()

const companyId = ref('')
const departmentAddress = ref('')
const letters = ref<string[]>([])
/** The client's own letters (letter templates) chosen. */
const templateIds = ref<string[]>([])
const letterLibrary = ref<LetterLibrary | null>(null)
const canManageLetters = useAuthStore().can(PERMISSIONS.COMPANY_MANAGE)
const libraryIds = ref<string[]>([])
const tenderIds = ref<string[]>([])
const library = ref<FileSummary[]>([])
const error = ref('')
const saving = ref(false)
/** Step 1: choose what goes in. Step 2: put it in order. */
const step = ref<'choose' | 'arrange'>('choose')
interface Part {
  kind: CompliancePartKind
  id: string
  title: string
}
/** The chosen letters and documents in the order they will be printed. */
const arranged = ref<Part[]>([])

const activeCompanies = computed(() => props.companies.filter((c) => c.isActive))
const company = computed(() => activeCompanies.value.find((c) => c.id === companyId.value))
// Library documents shared by all companies, plus those of the chosen company.
const libraryForCompany = computed(() =>
  library.value.filter((d) => !d.companyId || d.companyId === companyId.value),
)
const mergeable = (d: FileSummary) =>
  d.mimeType === 'application/pdf' || d.mimeType.startsWith('image/')
// Built-in letters the client has not hidden, and their own letters for this company.
const builtins = computed(() =>
  letterLibrary.value
    ? letterLibrary.value.builtins.filter((b) => !b.hidden)
    : COMPLIANCE_LETTERS.map((l) => ({ key: l.key as string, title: l.title, hidden: false })),
)
const ownLetters = computed(() =>
  (letterLibrary.value?.templates ?? []).filter(
    (t) => t.isActive && (!t.company || t.company.id === companyId.value),
  ),
)
watch(companyId, () => {
  const allowed = new Set(ownLetters.value.map((t) => t.id))
  templateIds.value = templateIds.value.filter((id) => allowed.has(id))
})
const letterCount = computed(() => builtins.value.length + ownLetters.value.length)
const total = computed(
  () =>
    letters.value.length +
    templateIds.value.length +
    libraryIds.value.length +
    tenderIds.value.length,
)

watch(
  () => props.open,
  async (open) => {
    if (!open) return
    companyId.value = props.tender.biddingCompany?.id ?? activeCompanies.value[0]?.id ?? ''
    departmentAddress.value = ''
    letters.value = ['tender_acceptance']
    templateIds.value = []
    libraryIds.value = []
    tenderIds.value = []
    error.value = ''
    step.value = 'choose'
    arranged.value = []
    touched.value = new Set()
    try {
      const [lib, lettersRes] = await Promise.all([
        api.get<FileSummary[]>('/library'),
        api.get<LetterLibrary>('/letter-templates'),
      ])
      library.value = lib.data
      letterLibrary.value = lettersRes.data
      if (!builtins.value.some((b) => b.key === 'tender_acceptance')) letters.value = []
    } catch (err) {
      error.value = errorMessage(err)
    }
  },
)

const missing = computed(() => {
  const c = company.value
  if (!c) return []
  return [!c.logoFileId && 'logo', !c.signatureFileId && 'signature'].filter(Boolean) as string[]
})

const allLetters = computed(
  () => letters.value.length + templateIds.value.length === letterCount.value,
)
function toggleAllLetters() {
  const all = allLetters.value
  letters.value = all ? [] : builtins.value.map((b) => b.key)
  templateIds.value = all ? [] : ownLetters.value.map((t) => t.id)
}

/** What was ticked, in the order of the lists on screen (letters first). */
const chosenParts = computed<Part[]>(() => [
  ...builtins.value
    .filter((b) => letters.value.includes(b.key))
    .map((b) => ({ kind: 'letter' as const, id: b.key, title: b.title })),
  ...ownLetters.value
    .filter((t) => templateIds.value.includes(t.id))
    .map((t) => ({ kind: 'template' as const, id: t.id, title: t.title })),
  ...libraryForCompany.value
    .filter((d) => libraryIds.value.includes(d.id))
    .map((d) => ({ kind: 'library' as const, id: d.id, title: d.title })),
  ...props.tenderDocs
    .filter((d) => tenderIds.value.includes(d.id))
    .map((d) => ({ kind: 'tender' as const, id: d.id, title: d.title })),
])
const KIND_LABELS: Record<CompliancePartKind, string> = {
  letter: 'Letter',
  template: 'Your letter',
  library: 'Library document',
  tender: 'Tender document',
}
const keyOf = (p: Part) => `${p.kind}:${p.id}`

/**
 * Opens the order step. An order arranged before is kept for what is still
 * chosen; anything newly ticked goes at the end.
 */
function toArrange() {
  const chosen = chosenParts.value
  const still = new Set(chosen.map(keyOf))
  const kept = arranged.value.filter((p) => still.has(keyOf(p)))
  const have = new Set(kept.map(keyOf))
  arranged.value = [...kept, ...chosen.filter((p) => !have.has(keyOf(p)))]
  touched.value = new Set([...touched.value].filter((k) => still.has(k)))
  moved.value = null
  step.value = 'arrange'
}

/**
 * The row moved last: it stays highlighted with a note ("Moved to 5") until
 * the next move, so it is easy to find. `before` is what Undo goes back to
 * (none once undone).
 */
const moved = ref<{
  key: string
  note: string
  before: { order: Part[]; touched: Set<string> } | null
} | null>(null)
/** Every page the user moved themselves (not those that only shifted to make room). */
const touched = ref(new Set<string>())
const announce = ref('')
const reduceMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches

/** Where each page sits in the order it started in (the order of the lists). */
const startAt = computed(() => new Map(chosenParts.value.map((p, i) => [keyOf(p), i])))
/** A page the user moved that is not back at its starting number: "was 7". */
function wasAt(p: Part, i: number): number | null {
  const start = startAt.value.get(keyOf(p))
  return touched.value.has(keyOf(p)) && start !== undefined && start !== i ? start + 1 : null
}
const movedCount = computed(() => arranged.value.filter((p, i) => wasAt(p, i) !== null).length)
const orderChanged = computed(() =>
  arranged.value.some((p, i) => startAt.value.get(keyOf(p)) !== i),
)

function move(from: number, to: number) {
  if (to < 0 || to >= arranged.value.length || from === to) return
  const before = { order: arranged.value, touched: touched.value }
  const list = [...before.order]
  const [item] = list.splice(from, 1)
  const key = keyOf(item!)
  list.splice(to, 0, item!)
  arranged.value = list
  touched.value = new Set(before.touched).add(key)
  moved.value = { key, note: `Moved to ${to + 1}`, before }
  announce.value = `${item!.title} moved to position ${to + 1}`
  showRow(key)
}

function undo() {
  const last = moved.value
  if (!last?.before) return
  arranged.value = last.before.order
  touched.value = last.before.touched
  const at = last.before.order.findIndex((p) => keyOf(p) === last.key)
  moved.value = { key: last.key, note: `Back at ${at + 1}`, before: null }
  announce.value = `${last.before.order[at]!.title} moved back to position ${at + 1}`
  showRow(last.key)
}

/** Back to the order the pages started in. */
function resetOrder() {
  arranged.value = [...chosenParts.value]
  touched.value = new Set()
  moved.value = null
  announce.value = 'Order reset'
}

/** Scrolls the moved row into view once it has slid into place. */
const listEl = ref<HTMLElement | null>(null)
function showRow(key: string) {
  const reduce = reduceMotion()
  setTimeout(
    () => {
      const row = listEl.value?.querySelector<HTMLElement>(`[data-key="${CSS.escape(key)}"]`)
      row?.scrollIntoView({ block: 'nearest', behavior: reduce ? 'auto' : 'smooth' })
    },
    reduce ? 0 : 260,
  )
}

// Dragging a row onto another moves it there.
const dragFrom = ref<number | null>(null)
const dragOver = ref<number | null>(null)
function drop(to: number) {
  if (dragFrom.value !== null) move(dragFrom.value, to)
  dragFrom.value = null
  dragOver.value = null
}
function dragEnd() {
  dragFrom.value = null
  dragOver.value = null
}

async function submit() {
  // More than one item: arrange the order first.
  if (step.value === 'choose' && total.value > 1) {
    toArrange()
    return
  }
  error.value = ''
  saving.value = true
  try {
    const { data } = await api.post<CompliancePackSummary>(
      `/tenders/${props.tender.id}/compliance-packs`,
      {
        companyId: companyId.value,
        departmentAddress: departmentAddress.value,
        // Keep the order shown on screen.
        letters: builtins.value.filter((b) => letters.value.includes(b.key)).map((b) => b.key),
        templateIds: ownLetters.value
          .filter((t) => templateIds.value.includes(t.id))
          .map((t) => t.id),
        libraryFileIds: libraryForCompany.value
          .filter((d) => libraryIds.value.includes(d.id))
          .map((d) => d.id),
        tenderFileIds: props.tenderDocs
          .filter((d) => tenderIds.value.includes(d.id))
          .map((d) => d.id),
        ...(step.value === 'arrange' && {
          order: arranged.value.map((p) => ({ kind: p.kind, id: p.id })),
        }),
      },
    )
    emit('requested', data)
  } catch (err) {
    error.value = errorMessage(err)
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <UiModal
    :open="open"
    :title="step === 'choose' ? 'Create compliance PDF' : 'Arrange the pages'"
    width="lg"
    @close="emit('close')"
  >
    <form id="compliance-form" class="space-y-5" @submit.prevent="submit">
      <UiAlert v-if="error">{{ error }}</UiAlert>

      <template v-if="step === 'arrange'">
        <p class="text-theme-sm text-gray-600 dark:text-gray-400">
          The PDF is printed from top to bottom. Drag a row, use the arrows, or pick its number.
        </p>
        <p class="sr-only" aria-live="polite">{{ announce }}</p>
        <div
          v-if="orderChanged"
          class="-mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-theme-xs text-gray-600 dark:text-gray-400"
        >
          <span>
            {{
              movedCount
                ? `${movedCount} ${movedCount === 1 ? 'page' : 'pages'} moved, marked below`
                : 'Order changed'
            }}
          </span>
          <button
            type="button"
            class="inline-flex items-center gap-1 font-medium text-brand-600 hover:text-brand-700 dark:text-brand-400"
            @click="resetOrder"
          >
            <RotateCcw class="size-3.5" aria-hidden="true" /> Reset order
          </button>
        </div>
        <div ref="listEl">
          <TransitionGroup tag="ol" name="reorder" class="space-y-2">
            <li
              v-for="(p, i) in arranged"
              :key="keyOf(p)"
              :data-key="keyOf(p)"
              draggable="true"
              :class="[
                'flex scroll-my-4 items-center gap-3 rounded-md border px-3 py-2 transition-colors',
                dragOver === i && dragFrom !== i
                  ? 'border-blue-400 bg-white ring-1 ring-blue-400 dark:bg-white/3'
                  : moved?.key === keyOf(p)
                    ? 'border-brand-500 bg-brand-50 ring-1 ring-brand-500 dark:bg-brand-500/10'
                    : wasAt(p, i) !== null
                      ? 'border-brand-200 bg-brand-50/40 dark:border-brand-500/30 dark:bg-brand-500/5'
                      : 'border-gray-200 bg-white dark:border-gray-800 dark:bg-white/3',
                dragFrom === i && 'opacity-50',
              ]"
              @dragstart="dragFrom = i"
              @dragover.prevent="dragOver = i"
              @drop.prevent="drop(i)"
              @dragend="dragEnd"
            >
              <GripVertical
                class="size-4 shrink-0 cursor-grab text-gray-400 max-sm:hidden"
                aria-hidden="true"
              />
              <select
                :value="i"
                :aria-label="`Position of ${p.title}`"
                class="form-field h-8! w-16! shrink-0 px-2! py-0! text-sm!"
                @change="move(i, Number(($event.target as HTMLSelectElement).value))"
              >
                <option v-for="(_, n) in arranged" :key="n" :value="n">{{ n + 1 }}</option>
              </select>
              <div class="min-w-0 flex-1">
                <p
                  class="line-clamp-2 text-theme-sm wrap-break-word text-gray-800 sm:truncate dark:text-white/90"
                  :title="p.title"
                >
                  {{ p.title }}
                </p>
                <p class="text-theme-xs text-gray-500 dark:text-gray-400">
                  {{ KIND_LABELS[p.kind] }}
                  <template v-if="moved?.key === keyOf(p)">
                    ·
                    <span
                      class="font-medium whitespace-nowrap text-brand-600 dark:text-brand-400"
                      >{{ moved.note }}</span
                    >
                    <template v-if="moved.before">
                      ·
                      <button
                        type="button"
                        class="font-medium text-brand-600 underline underline-offset-2 hover:text-brand-700 dark:text-brand-400"
                        @click="undo"
                      >
                        Undo
                      </button>
                    </template>
                  </template>
                  <template v-else-if="wasAt(p, i) !== null">
                    ·
                    <span class="whitespace-nowrap text-brand-600 dark:text-brand-400"
                      >Moved from {{ wasAt(p, i) }}</span
                    >
                  </template>
                </p>
              </div>
              <IconButton
                :icon="ArrowUp"
                :label="`Move ${p.title} up`"
                :disabled="i === 0"
                @click="move(i, i - 1)"
              />
              <IconButton
                :icon="ArrowDown"
                :label="`Move ${p.title} down`"
                :disabled="i === arranged.length - 1"
                @click="move(i, i + 1)"
              />
            </li>
          </TransitionGroup>
        </div>
      </template>

      <template v-else>
        <div class="grid gap-4 sm:grid-cols-2">
          <UiSelect
            v-model="companyId"
            label="Letterhead of"
            :options="activeCompanies.map((c) => ({ value: c.id, label: c.name }))"
            required
          />
          <div>
            <label
              for="dept-address"
              class="mb-1.5 block text-sm font-medium text-gray-700 dark:text-gray-400"
            >
              Department address
            </label>
            <textarea
              id="dept-address"
              v-model="departmentAddress"
              rows="2"
              maxlength="500"
              class="form-field h-auto"
              placeholder="Printed under the buyer's name in the To, block"
            />
          </div>
        </div>
        <UiAlert v-if="missing.length" variant="warning">
          {{ company?.name }} has no {{ missing.join(' or ') }} yet; letters will be printed without
          it.
        </UiAlert>

        <fieldset>
          <div class="mb-2 flex items-center justify-between">
            <legend class="text-sm font-medium text-gray-800 dark:text-white/90">
              Declaration letters
            </legend>
            <div class="flex items-center gap-4">
              <RouterLink
                v-if="canManageLetters"
                to="/settings/letters"
                class="text-theme-xs font-medium text-gray-500 hover:text-brand-500"
              >
                Manage letters
              </RouterLink>
              <button
                type="button"
                class="text-theme-xs font-medium text-brand-500"
                @click="toggleAllLetters"
              >
                {{ allLetters ? 'Clear all' : 'Select all' }}
              </button>
            </div>
          </div>
          <div class="grid gap-x-4 gap-y-2 sm:grid-cols-2">
            <label
              v-for="l in builtins"
              :key="l.key"
              class="flex items-start gap-2 text-theme-sm text-gray-700 dark:text-gray-300"
            >
              <input
                v-model="letters"
                type="checkbox"
                :value="l.key"
                class="mt-0.5 size-4 rounded border-gray-300 accent-brand-500"
              />
              {{ l.title }}
            </label>
          </div>
          <template v-if="ownLetters.length">
            <p class="mt-4 mb-2 text-theme-xs font-medium tracking-wider text-gray-500 uppercase">
              Your letters
            </p>
            <div class="grid gap-x-4 gap-y-2 sm:grid-cols-2">
              <label
                v-for="t in ownLetters"
                :key="t.id"
                class="flex items-start gap-2 text-theme-sm text-gray-700 dark:text-gray-300"
              >
                <input
                  v-model="templateIds"
                  type="checkbox"
                  :value="t.id"
                  class="mt-0.5 size-4 rounded border-gray-300 accent-brand-500"
                />
                <span>
                  {{ t.title }}
                  <span v-if="t.company" class="text-theme-xs text-gray-400">
                    · only {{ t.company.name }}
                  </span>
                </span>
              </label>
            </div>
          </template>
        </fieldset>

        <fieldset>
          <legend class="mb-2 text-sm font-medium text-gray-800 dark:text-white/90">
            From the document library
          </legend>
          <p
            v-if="!libraryForCompany.length"
            class="text-theme-sm text-gray-500 dark:text-gray-400"
          >
            Nothing in the library for this company yet.
          </p>
          <div class="custom-scrollbar max-h-44 space-y-2 overflow-y-auto">
            <label
              v-for="d in libraryForCompany"
              :key="d.id"
              :class="[
                'flex items-start gap-2 text-theme-sm',
                mergeable(d) ? 'text-gray-700 dark:text-gray-300' : 'text-gray-400',
              ]"
            >
              <input
                v-model="libraryIds"
                type="checkbox"
                :value="d.id"
                :disabled="!mergeable(d)"
                class="mt-0.5 size-4 rounded border-gray-300"
              />
              {{ d.title }}
              <span v-if="!mergeable(d)" class="text-theme-xs"
                >(only PDFs and images can be merged)</span
              >
            </label>
          </div>
        </fieldset>

        <fieldset v-if="tenderDocs.length">
          <legend class="mb-2 text-sm font-medium text-gray-800 dark:text-white/90">
            This tender's documents
          </legend>
          <div class="space-y-2">
            <label
              v-for="d in tenderDocs"
              :key="d.id"
              :class="[
                'flex items-start gap-2 text-theme-sm',
                mergeable(d) ? 'text-gray-700 dark:text-gray-300' : 'text-gray-400',
              ]"
            >
              <input
                v-model="tenderIds"
                type="checkbox"
                :value="d.id"
                :disabled="!mergeable(d)"
                class="mt-0.5 size-4 rounded border-gray-300"
              />
              {{ d.title }}
            </label>
          </div>
        </fieldset>
      </template>
    </form>
    <template #footer>
      <p class="mr-auto self-center text-theme-xs text-gray-500 dark:text-gray-400">
        <template v-if="total > 1">Step {{ step === 'choose' ? 1 : 2 }} of 2 · </template
        >{{ total }} selected
      </p>
      <UiButton v-if="step === 'arrange'" variant="secondary" @click="step = 'choose'">
        Back
      </UiButton>
      <UiButton v-else variant="secondary" @click="emit('close')">Cancel</UiButton>
      <UiButton
        type="submit"
        form="compliance-form"
        :disabled="!companyId || total === 0"
        :loading="saving"
      >
        {{ step === 'choose' && total > 1 ? 'Next: Page Order' : 'Build PDF' }}
      </UiButton>
    </template>
  </UiModal>
</template>

<style scoped>
/* A moved row slides to its new place, so the eye can follow it. */
.reorder-move {
  transition: transform 250ms ease;
}
@media (prefers-reduced-motion: reduce) {
  .reorder-move {
    transition: none;
  }
}
</style>
