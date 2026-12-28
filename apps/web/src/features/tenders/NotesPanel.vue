<script setup lang="ts">
import { MessageSquare } from 'lucide-vue-next'
import { computed, onMounted, ref } from 'vue'
import {
  NOTE_MAX_LENGTH,
  splitMentions,
  type NotePerson,
  type TenderNote,
  type TenderNotes,
} from '@tdm/shared'
import { PERMISSIONS } from '@tdm/shared/permissions'
import MentionTextarea from '@/components/MentionTextarea.vue'
import { ACTION_ICONS } from '@/components/ui/actions'
import IconButton from '@/components/ui/IconButton.vue'
import UiAlert from '@/components/ui/UiAlert.vue'
import UiButton from '@/components/ui/UiButton.vue'
import UiCard from '@/components/ui/UiCard.vue'
import { api, errorMessage } from '@/services/api'
import { useAuthStore } from '@/stores/auth'
import { formatDateTime } from '@/utils/format'

/**
 * Notes the team leaves on a tender. Typing @ names someone who can see the
 * tender; they get a notification (and an email, unless they turned it off).
 */
const props = defineProps<{ tenderId: string }>()
const auth = useAuthStore()

const canWrite = auth.can(PERMISSIONS.TENDER_DOCUMENTS)
const notes = ref<TenderNote[]>([])
const people = ref<NotePerson[]>([])
const loaded = ref(false)
const error = ref('')
const showAll = ref(false)
const SHOWN = 5

const draft = ref('')
const draftPicked = ref<string[]>([])
const saving = ref(false)

const editingId = ref<string | null>(null)
const editText = ref('')
const editPicked = ref<string[]>([])
const editSaving = ref(false)

async function load() {
  try {
    const res = (await api.get<TenderNotes>(`/tenders/${props.tenderId}/notes`)).data
    notes.value = res.items
    people.value = res.mentionable
  } catch (err) {
    error.value = errorMessage(err)
  } finally {
    loaded.value = true
  }
}
onMounted(load)

/** The people picked from the list whose @name is still in the text. */
const stillNamed = (text: string, ids: string[]) =>
  ids.filter((id) => {
    const name = people.value.find((p) => p.id === id)?.name
    return !!name && text.includes(`@${name}`)
  })

async function add() {
  const body = draft.value.trim()
  if (!body || saving.value) return
  error.value = ''
  saving.value = true
  try {
    const note = (
      await api.post<TenderNote>(`/tenders/${props.tenderId}/notes`, {
        body,
        mentions: stillNamed(body, draftPicked.value),
      })
    ).data
    notes.value = [note, ...notes.value]
    draft.value = ''
    draftPicked.value = []
  } catch (err) {
    error.value = errorMessage(err)
  } finally {
    saving.value = false
  }
}

function startEdit(n: TenderNote) {
  editingId.value = n.id
  editText.value = n.body
  editPicked.value = n.mentions.map((m) => m.id)
}

async function saveEdit(n: TenderNote) {
  const body = editText.value.trim()
  if (!body || editSaving.value) return
  error.value = ''
  editSaving.value = true
  try {
    const saved = (
      await api.patch<TenderNote>(`/tenders/${props.tenderId}/notes/${n.id}`, {
        body,
        mentions: stillNamed(body, editPicked.value),
      })
    ).data
    notes.value = notes.value.map((x) => (x.id === n.id ? saved : x))
    editingId.value = null
  } catch (err) {
    error.value = errorMessage(err)
  } finally {
    editSaving.value = false
  }
}

async function remove(n: TenderNote) {
  if (!confirm('Delete this note?')) return
  error.value = ''
  try {
    await api.delete(`/tenders/${props.tenderId}/notes/${n.id}`)
    notes.value = notes.value.filter((x) => x.id !== n.id)
  } catch (err) {
    error.value = errorMessage(err)
  }
}

const shown = computed(() => (showAll.value ? notes.value : notes.value.slice(0, SHOWN)))
const parts = (n: TenderNote) => splitMentions(n.body, n.mentions)
const initial = (name: string | undefined) => (name ?? '?').charAt(0).toUpperCase()
</script>

<template>
  <UiCard id="notes" title="Notes" :icon="MessageSquare">
    <UiAlert v-if="error" class="mb-3">{{ error }}</UiAlert>

    <form v-if="canWrite" class="mb-5 space-y-2" @submit.prevent="add">
      <MentionTextarea
        v-model="draft"
        v-model:picked="draftPicked"
        :people="people"
        label="Write a note"
        placeholder="Write a note… type @ to mention someone"
        :maxlength="NOTE_MAX_LENGTH"
        @submit="add"
      />
      <div class="flex flex-wrap items-center justify-between gap-2">
        <p class="text-theme-xs text-gray-500 dark:text-gray-400">
          People you mention get a notification.
        </p>
        <UiButton type="submit" size="sm" :loading="saving" :disabled="!draft.trim()">
          Add Note
        </UiButton>
      </div>
    </form>

    <ol v-if="notes.length" class="space-y-4">
      <li v-for="n in shown" :key="n.id" class="flex gap-3">
        <span
          class="flex size-8 shrink-0 items-center justify-center rounded-full bg-blue-100 text-sm font-medium text-blue-700 dark:bg-blue-500/15 dark:text-blue-300"
          aria-hidden="true"
          >{{ initial(n.author?.name) }}</span
        >
        <div class="min-w-0 flex-1">
          <div class="flex items-start justify-between gap-2">
            <p class="min-w-0 text-theme-xs text-gray-500 dark:text-gray-400">
              <span class="text-sm font-medium text-gray-800 dark:text-white/90">{{
                n.author?.name ?? 'A removed user'
              }}</span>
              · {{ formatDateTime(n.createdAt) }}
              <template v-if="n.editedAt"> · edited</template>
            </p>
            <div v-if="editingId !== n.id" class="flex shrink-0 gap-1.5">
              <IconButton
                v-if="n.canEdit && canWrite"
                :icon="ACTION_ICONS.edit"
                label="Change note"
                @click="startEdit(n)"
              />
              <IconButton
                v-if="n.canDelete"
                :icon="ACTION_ICONS.delete"
                label="Delete note"
                variant="danger"
                @click="remove(n)"
              />
            </div>
          </div>

          <form v-if="editingId === n.id" class="mt-2 space-y-2" @submit.prevent="saveEdit(n)">
            <MentionTextarea
              v-model="editText"
              v-model:picked="editPicked"
              :people="people"
              label="Change the note"
              :maxlength="NOTE_MAX_LENGTH"
              @submit="saveEdit(n)"
            />
            <div class="flex justify-end gap-2">
              <UiButton size="sm" variant="secondary" @click="editingId = null">Cancel</UiButton>
              <UiButton type="submit" size="sm" :loading="editSaving" :disabled="!editText.trim()">
                Save
              </UiButton>
            </div>
          </form>
          <p
            v-else
            class="mt-1 rounded-md bg-gray-50 p-2.5 text-sm break-words whitespace-pre-line text-gray-700 dark:bg-white/5 dark:text-gray-300"
          >
            <template v-for="(part, i) in parts(n)" :key="i"
              ><span
                v-if="part.person"
                :class="[
                  'font-medium whitespace-nowrap text-blue-600 dark:text-blue-400',
                  part.person.id === auth.user?.id &&
                    'rounded bg-blue-100 px-0.5 dark:bg-blue-500/20',
                ]"
                >{{ part.text }}</span
              ><template v-else>{{ part.text }}</template></template
            >
          </p>
        </div>
      </li>
    </ol>
    <p v-else-if="loaded" class="text-theme-sm text-gray-500 dark:text-gray-400">
      {{
        canWrite
          ? 'No notes yet. Leave one for the team: what is pending, what was paid, who to call.'
          : 'No notes yet.'
      }}
    </p>

    <button
      v-if="notes.length > SHOWN"
      type="button"
      class="mt-4 text-sm font-medium text-blue-600 hover:underline dark:text-blue-400"
      @click="showAll = !showAll"
    >
      {{ showAll ? 'Show fewer notes' : `Show all ${notes.length} notes` }}
    </button>
  </UiCard>
</template>
