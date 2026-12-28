<script setup lang="ts">
import { computed, nextTick, ref, useId } from 'vue'
import type { NotePerson } from '@tdm/shared'

/**
 * A text box where typing @ offers the people who can be named. Picking one
 * writes "@Full Name" into the text and remembers who it was (v-model:picked).
 * Arrow keys move through the list, Enter or Tab picks, Esc closes it.
 */
const model = defineModel<string>({ default: '' })
const picked = defineModel<string[]>('picked', { default: () => [] })
const props = defineProps<{
  people: NotePerson[]
  label: string
  placeholder?: string
  rows?: number
  maxlength?: number
  disabled?: boolean
}>()
const emit = defineEmits<{ submit: [] }>()

const id = useId()
const box = ref<HTMLTextAreaElement | null>(null)
/** The "@ra" being typed: where it starts and what follows the @. */
const query = ref<{ start: number; text: string } | null>(null)
const active = ref(0)

const matches = computed(() => {
  const q = query.value
  if (!q) return []
  const text = q.text.toLowerCase()
  return props.people
    .filter(
      (p) =>
        p.name
          .toLowerCase()
          .split(/\s+/)
          .some((word) => word.startsWith(text)) || p.name.toLowerCase().startsWith(text),
    )
    .slice(0, 6)
})

function findQuery() {
  const el = box.value
  if (!el) return
  const before = model.value.slice(0, el.selectionStart ?? 0)
  // An @ at the start or after a space, then up to two words without another @.
  const m = /(^|\s)@([^\s@]*(?: [^\s@]*)?)$/u.exec(before)
  query.value = m ? { start: before.length - m[2]!.length - 1, text: m[2]! } : null
  active.value = 0
}

async function pick(person: NotePerson) {
  const q = query.value
  const el = box.value
  if (!q || !el) return
  const end = el.selectionStart ?? model.value.length
  const insert = `@${person.name} `
  model.value = model.value.slice(0, q.start) + insert + model.value.slice(end)
  if (!picked.value.includes(person.id)) picked.value = [...picked.value, person.id]
  query.value = null
  await nextTick()
  const caret = q.start + insert.length
  el.focus()
  el.setSelectionRange(caret, caret)
}

function onKeydown(e: KeyboardEvent) {
  if (matches.value.length) {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      const n = matches.value.length
      active.value = (active.value + (e.key === 'ArrowDown' ? 1 : n - 1)) % n
      return
    }
    if (e.key === 'Enter' || e.key === 'Tab') {
      e.preventDefault()
      void pick(matches.value[active.value]!)
      return
    }
    if (e.key === 'Escape') {
      e.preventDefault()
      query.value = null
      return
    }
  }
  if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
    e.preventDefault()
    emit('submit')
  }
}

defineExpose({ focus: () => box.value?.focus() })
</script>

<template>
  <div class="relative">
    <label :for="id" class="sr-only">{{ label }}</label>
    <textarea
      :id="id"
      ref="box"
      v-model="model"
      :rows="rows ?? 3"
      :maxlength="maxlength"
      :placeholder="placeholder"
      :disabled="disabled"
      class="form-field h-auto"
      role="combobox"
      aria-autocomplete="list"
      :aria-expanded="matches.length > 0"
      :aria-controls="`${id}-people`"
      :aria-activedescendant="matches.length ? `${id}-p${active}` : undefined"
      @input="findQuery"
      @click="findQuery"
      @keydown="onKeydown"
      @blur="query = null"
    />
    <ul
      v-if="matches.length"
      :id="`${id}-people`"
      role="listbox"
      class="absolute left-0 z-20 mt-1 max-h-60 w-64 max-w-full overflow-auto rounded-lg border border-gray-200 bg-white py-1 shadow-theme-lg dark:border-gray-800 dark:bg-gray-900"
    >
      <li
        v-for="(p, i) in matches"
        :id="`${id}-p${i}`"
        :key="p.id"
        role="option"
        :aria-selected="i === active"
        :class="[
          'flex cursor-pointer items-center gap-2 px-3 py-2 text-sm',
          i === active
            ? 'bg-blue-50 text-blue-700 dark:bg-blue-500/15 dark:text-blue-300'
            : 'text-gray-700 dark:text-gray-300',
        ]"
        @mousedown.prevent="pick(p)"
        @mouseenter="active = i"
      >
        <span
          class="flex size-6 shrink-0 items-center justify-center rounded-full bg-gray-100 text-xs font-medium text-gray-600 dark:bg-white/10 dark:text-gray-300"
          aria-hidden="true"
          >{{ p.name.charAt(0).toUpperCase() }}</span
        >
        <span class="truncate">{{ p.name }}</span>
      </li>
    </ul>
  </div>
</template>
