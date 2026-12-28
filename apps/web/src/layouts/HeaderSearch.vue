<script setup lang="ts">
import { ArrowLeft, FileText, LifeBuoy, LoaderCircle, Monitor, Search, X } from 'lucide-vue-next'
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { SEARCH_MIN, TICKET_STATUS_LABELS, WARRANTY_LABELS, type SearchResults } from '@tdm/shared'
import StageBadge from '@/components/StageBadge.vue'
import { ticketNo } from '@/features/tickets/ticketUi'
import { api, errorMessage } from '@/services/api'
import { formatDeadline } from '@/utils/tenders'

/**
 * One box for tenders (reference, T247 ID, title, buyer), installed units
 * (serial numbers) and service tickets (number, title, customer). It shows
 * only what the person may open. Ctrl+K or "/" jumps to it.
 * On a phone it is an icon that opens the search over the page.
 */
const router = useRouter()
const q = ref('')
const results = ref<SearchResults | null>(null)
const loading = ref(false)
const error = ref('')
const open = ref(false)
/** Phone: the search covers the top of the page. */
const phoneOpen = ref(false)
const active = ref(-1)
const root = ref<HTMLElement | null>(null)
const input = ref<HTMLInputElement | null>(null)

interface Option {
  id: string
  to: string
  kind: 'tender' | 'asset' | 'ticket' | 'all'
}

/** Every row that can be chosen, in screen order, for the arrow keys. */
const options = computed<Option[]>(() => {
  const r = results.value
  if (!r) return []
  const list: Option[] = []
  for (const t of r.tenders?.items ?? [])
    list.push({ id: `t-${t.id}`, to: `/tenders/${t.id}`, kind: 'tender' })
  if (r.tenders && r.tenders.total > r.tenders.items.length)
    list.push({ id: 'all-tenders', to: `/tenders?q=${encodeURIComponent(r.q)}`, kind: 'all' })
  for (const a of r.assets?.items ?? [])
    list.push({
      id: `a-${a.id}`,
      to: `/assets?q=${encodeURIComponent(a.serial ?? a.itemName)}`,
      kind: 'asset',
    })
  if (r.assets && r.assets.total > r.assets.items.length)
    list.push({ id: 'all-assets', to: `/assets?q=${encodeURIComponent(r.q)}`, kind: 'all' })
  for (const t of r.tickets?.items ?? [])
    list.push({ id: `k-${t.id}`, to: `/tickets/${t.id}`, kind: 'ticket' })
  if (r.tickets && r.tickets.total > r.tickets.items.length)
    list.push({ id: 'all-tickets', to: `/tickets?q=${encodeURIComponent(r.q)}`, kind: 'all' })
  return list
})
const indexOf = (id: string) => options.value.findIndex((o) => o.id === id)
const activeId = computed(() =>
  active.value >= 0 ? `search-${options.value[active.value]?.id}` : undefined,
)

const nothing = computed(() => {
  const r = results.value
  return !!r && !r.tenders?.total && !r.assets?.total && !r.tickets?.total
})
const tooShort = computed(() => q.value.trim().length < SEARCH_MIN)

// Only the latest answer counts, when someone types faster than the server replies.
let asked = 0
let timer: ReturnType<typeof setTimeout> | undefined
watch(q, (value) => {
  clearTimeout(timer)
  const term = value.trim()
  active.value = -1
  if (term.length < SEARCH_MIN) {
    results.value = null
    loading.value = false
    error.value = ''
    return
  }
  loading.value = true
  timer = setTimeout(async () => {
    const mine = ++asked
    try {
      const data = (await api.get<SearchResults>('/search', { params: { q: term } })).data
      if (mine !== asked) return
      results.value = data
      error.value = ''
    } catch (err) {
      if (mine === asked) error.value = errorMessage(err)
    } finally {
      if (mine === asked) loading.value = false
    }
  }, 250)
})

function go(to: string) {
  close()
  q.value = ''
  void router.push(to)
}

function clear() {
  q.value = ''
  input.value?.focus()
}

function close() {
  open.value = false
  phoneOpen.value = false
  active.value = -1
  input.value?.blur()
}

function onKeydown(e: KeyboardEvent) {
  const n = options.value.length
  if (e.key === 'ArrowDown' && n) {
    e.preventDefault()
    open.value = true
    active.value = (active.value + 1) % n
  } else if (e.key === 'ArrowUp' && n) {
    e.preventDefault()
    active.value = active.value <= 0 ? n - 1 : active.value - 1
  } else if (e.key === 'Enter') {
    const chosen = options.value[active.value] ?? options.value[0]
    if (chosen) {
      e.preventDefault()
      go(chosen.to)
    }
  } else if (e.key === 'Escape') {
    if (q.value) q.value = ''
    else close()
  }
}

// Keeps the highlighted row in view while moving with the arrow keys.
watch(active, async () => {
  await nextTick()
  if (activeId.value) document.getElementById(activeId.value)?.scrollIntoView({ block: 'nearest' })
})

async function openPhone() {
  phoneOpen.value = true
  open.value = true
  await nextTick()
  input.value?.focus()
}

/** Ctrl+K (⌘K on a Mac) or "/" outside a text field jumps to the search. */
function onGlobalKey(e: KeyboardEvent) {
  const target = e.target as HTMLElement | null
  const typing =
    !!target && (/^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName) || target.isContentEditable)
  if ((e.key === 'k' && (e.ctrlKey || e.metaKey)) || (e.key === '/' && !typing)) {
    e.preventDefault()
    if (window.matchMedia('(min-width: 640px)').matches) {
      open.value = true
      input.value?.focus()
      input.value?.select()
    } else void openPhone()
  }
}

function onClickOutside(e: MouseEvent) {
  if (root.value && !e.composedPath().includes(root.value)) {
    open.value = false
    phoneOpen.value = false
  }
}

onMounted(() => {
  document.addEventListener('keydown', onGlobalKey)
  document.addEventListener('click', onClickOutside)
})
onBeforeUnmount(() => {
  document.removeEventListener('keydown', onGlobalKey)
  document.removeEventListener('click', onClickOutside)
  clearTimeout(timer)
})

const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform)

/** Splits text so the part that matches the search can be shown in bold. */
function parts(text: string | null | undefined): { text: string; hit: boolean }[] {
  const value = text ?? ''
  const term = (results.value?.q ?? '').trim()
  if (!term) return [{ text: value, hit: false }]
  const at = value.toLowerCase().indexOf(term.toLowerCase())
  if (at < 0) return [{ text: value, hit: false }]
  return [
    { text: value.slice(0, at), hit: false },
    { text: value.slice(at, at + term.length), hit: true },
    { text: value.slice(at + term.length), hit: false },
  ].filter((p) => p.text)
}

const row = (id: string) => [
  'flex w-full items-start gap-3 px-4 py-2.5 text-left',
  indexOf(id) === active.value
    ? 'bg-gray-100 dark:bg-white/10'
    : 'hover:bg-gray-50 dark:hover:bg-white/5',
]
const heading =
  'px-4 pt-3 pb-1 text-theme-xs font-semibold tracking-wide text-gray-500 uppercase dark:text-gray-400'
const seeAll = (id: string) => [
  'block w-full px-4 py-2 text-left text-theme-xs font-medium text-brand-500 hover:text-brand-600',
  indexOf(id) === active.value ? 'bg-gray-100 dark:bg-white/10' : '',
]
</script>

<template>
  <div ref="root" class="sm:relative sm:min-w-0 sm:flex-1 sm:max-w-[430px]">
    <!-- Phone: an icon in the header -->
    <button
      type="button"
      class="flex size-10 items-center justify-center rounded-lg border border-gray-200 text-gray-500 sm:hidden dark:border-gray-800 dark:text-gray-400"
      aria-label="Search"
      @click="openPhone"
    >
      <Search class="size-5" aria-hidden="true" />
    </button>

    <div
      :class="[
        phoneOpen
          ? 'fixed inset-x-0 top-0 z-99999 flex items-center gap-2 border-b border-gray-200 bg-white px-3 py-3 dark:border-gray-800 dark:bg-gray-900'
          : 'hidden',
        'sm:static sm:flex sm:border-0 sm:bg-transparent sm:p-0 dark:sm:bg-transparent',
      ]"
    >
      <button
        type="button"
        class="flex size-10 shrink-0 items-center justify-center rounded-lg text-gray-500 sm:hidden dark:text-gray-400"
        aria-label="Close search"
        @click="close"
      >
        <ArrowLeft class="size-5" aria-hidden="true" />
      </button>
      <div class="relative min-w-0 flex-1">
        <Search
          class="pointer-events-none absolute top-1/2 left-4 size-5 -translate-y-1/2 text-gray-400"
          aria-hidden="true"
        />
        <input
          ref="input"
          v-model="q"
          type="search"
          role="combobox"
          autocomplete="off"
          spellcheck="false"
          maxlength="100"
          aria-label="Search tenders, serial numbers and tickets"
          aria-controls="header-search-results"
          aria-autocomplete="list"
          :aria-expanded="open && !tooShort"
          :aria-activedescendant="activeId"
          placeholder="Search tenders, serial numbers, tickets…"
          class="h-11 w-full rounded-lg border border-gray-200 bg-transparent py-2.5 pr-16 pl-12 text-sm text-gray-800 shadow-theme-xs placeholder:text-gray-400 focus:border-brand-300 focus:ring-3 focus:ring-brand-500/10 focus:outline-hidden dark:border-gray-800 dark:bg-gray-900 dark:bg-white/[0.03] dark:text-white/90 dark:placeholder:text-white/30 dark:focus:border-brand-800 [&::-webkit-search-cancel-button]:hidden"
          @focus="open = true"
          @keydown="onKeydown"
        />
        <LoaderCircle
          v-if="loading"
          class="absolute top-1/2 right-4 size-4 -translate-y-1/2 animate-spin text-gray-400"
          aria-hidden="true"
        />
        <button
          v-else-if="q"
          type="button"
          class="absolute top-1/2 right-2.5 flex size-7 -translate-y-1/2 items-center justify-center rounded-md text-gray-400 hover:bg-gray-100 hover:text-gray-600 dark:hover:bg-white/10"
          aria-label="Clear search"
          @click="clear"
        >
          <X class="size-4" aria-hidden="true" />
        </button>
        <kbd
          v-else
          class="pointer-events-none absolute top-1/2 right-2.5 hidden -translate-y-1/2 items-center gap-0.5 rounded-lg border border-gray-200 bg-gray-50 px-[7px] py-[4.5px] text-xs -tracking-[0.2px] text-gray-500 sm:inline-flex dark:border-gray-800 dark:bg-white/[0.03] dark:text-gray-400"
          >{{ isMac ? '⌘' : 'Ctrl' }} K</kbd
        >
      </div>
    </div>

    <!-- Results -->
    <div
      v-if="open && !tooShort"
      id="header-search-results"
      role="listbox"
      aria-label="Search results"
      class="custom-scrollbar fixed inset-x-0 top-[65px] z-99999 max-h-[calc(100dvh-65px)] overflow-y-auto border-b border-gray-200 bg-white pb-2 shadow-theme-lg sm:absolute sm:inset-x-0 sm:top-auto sm:mt-2 sm:max-h-[70vh] sm:rounded-2xl sm:border dark:border-gray-800 dark:bg-gray-900"
    >
      <p v-if="error" class="px-4 py-6 text-center text-sm text-error-600 dark:text-error-400">
        {{ error }}
      </p>
      <p v-else-if="!results" class="px-4 py-6 text-center text-sm text-gray-500">Searching…</p>
      <p v-else-if="nothing" class="px-4 py-6 text-center text-sm text-gray-500 dark:text-gray-400">
        Nothing found for “{{ results.q }}”.
      </p>
      <template v-else>
        <section v-if="results.tenders?.total" aria-label="Tenders">
          <p :class="heading">Tenders · {{ results.tenders.total }}</p>
          <button
            v-for="t in results.tenders.items"
            :id="`search-t-${t.id}`"
            :key="t.id"
            type="button"
            role="option"
            :aria-selected="indexOf(`t-${t.id}`) === active"
            :class="row(`t-${t.id}`)"
            @click="go(`/tenders/${t.id}`)"
          >
            <FileText class="mt-0.5 size-4 shrink-0 text-gray-400" aria-hidden="true" />
            <span class="min-w-0 flex-1">
              <span class="flex flex-wrap items-center gap-x-2 gap-y-1">
                <span class="text-theme-sm font-medium break-all text-gray-800 dark:text-white/90"
                  ><template v-for="(p, i) in parts(t.referenceNo)" :key="i"
                    ><mark
                      v-if="p.hit"
                      class="bg-transparent font-bold text-brand-600 dark:text-brand-400"
                      >{{ p.text }}</mark
                    ><template v-else>{{ p.text }}</template></template
                  ></span
                >
                <StageBadge :label="t.stage.label" :color="t.stage.color" />
              </span>
              <span class="line-clamp-1 block text-theme-xs text-gray-500 dark:text-gray-400"
                ><template
                  v-for="(p, i) in parts(
                    t.buyerOrganization ? `${t.buyerOrganization} · ${t.title}` : t.title,
                  )"
                  :key="i"
                  ><mark
                    v-if="p.hit"
                    class="bg-transparent font-semibold text-gray-700 dark:text-gray-200"
                    >{{ p.text }}</mark
                  ><template v-else>{{ p.text }}</template></template
                ></span
              >
              <span class="block text-theme-xs text-gray-400">
                <template v-if="t.sourceTenderId">T247 ID {{ t.sourceTenderId }} · </template
                >Deadline
                {{ formatDeadline(t.deadline) }}
              </span>
            </span>
          </button>
          <button
            v-if="results.tenders.total > results.tenders.items.length"
            id="search-all-tenders"
            type="button"
            role="option"
            :aria-selected="indexOf('all-tenders') === active"
            :class="seeAll('all-tenders')"
            @click="go(`/tenders?q=${encodeURIComponent(results.q)}`)"
          >
            See all {{ results.tenders.total }} tenders
          </button>
        </section>

        <section v-if="results.assets?.total" aria-label="Installed units">
          <p :class="heading">Installed units · {{ results.assets.total }}</p>
          <button
            v-for="a in results.assets.items"
            :id="`search-a-${a.id}`"
            :key="a.id"
            type="button"
            role="option"
            :aria-selected="indexOf(`a-${a.id}`) === active"
            :class="row(`a-${a.id}`)"
            @click="go(`/assets?q=${encodeURIComponent(a.serial ?? a.itemName)}`)"
          >
            <Monitor class="mt-0.5 size-4 shrink-0 text-gray-400" aria-hidden="true" />
            <span class="min-w-0 flex-1">
              <span
                class="block text-theme-sm font-medium break-all text-gray-800 dark:text-white/90"
                ><template v-for="(p, i) in parts(a.serial ?? 'No serial number')" :key="i"
                  ><mark
                    v-if="p.hit"
                    class="bg-transparent font-bold text-brand-600 dark:text-brand-400"
                    >{{ p.text }}</mark
                  ><template v-else>{{ p.text }}</template></template
                ></span
              >
              <span class="line-clamp-1 block text-theme-xs text-gray-500 dark:text-gray-400">
                {{ a.itemName.split('\n')[0] }} · {{ a.consigneeName }}
              </span>
              <span class="block text-theme-xs text-gray-400">
                {{ a.tender.referenceNo }} · Warranty: {{ WARRANTY_LABELS[a.warrantyStatus] }}
              </span>
            </span>
          </button>
          <button
            v-if="results.assets.total > results.assets.items.length"
            id="search-all-assets"
            type="button"
            role="option"
            :aria-selected="indexOf('all-assets') === active"
            :class="seeAll('all-assets')"
            @click="go(`/assets?q=${encodeURIComponent(results.q)}`)"
          >
            See all {{ results.assets.total }} units
          </button>
        </section>

        <section v-if="results.tickets?.total" aria-label="Service tickets">
          <p :class="heading">Service tickets · {{ results.tickets.total }}</p>
          <button
            v-for="t in results.tickets.items"
            :id="`search-k-${t.id}`"
            :key="t.id"
            type="button"
            role="option"
            :aria-selected="indexOf(`k-${t.id}`) === active"
            :class="row(`k-${t.id}`)"
            @click="go(`/tickets/${t.id}`)"
          >
            <LifeBuoy class="mt-0.5 size-4 shrink-0 text-gray-400" aria-hidden="true" />
            <span class="min-w-0 flex-1">
              <span class="block text-theme-sm font-medium text-gray-800 dark:text-white/90">
                {{ ticketNo(t.number) }} ·
                <template v-for="(p, i) in parts(t.title)" :key="i"
                  ><mark
                    v-if="p.hit"
                    class="bg-transparent font-bold text-brand-600 dark:text-brand-400"
                    >{{ p.text }}</mark
                  ><template v-else>{{ p.text }}</template></template
                >
              </span>
              <span class="block text-theme-xs text-gray-500 dark:text-gray-400">
                {{ t.customerName ?? 'No customer' }} · {{ TICKET_STATUS_LABELS[t.status] }}
              </span>
            </span>
          </button>
          <button
            v-if="results.tickets.total > results.tickets.items.length"
            id="search-all-tickets"
            type="button"
            role="option"
            :aria-selected="indexOf('all-tickets') === active"
            :class="seeAll('all-tickets')"
            @click="go(`/tickets?q=${encodeURIComponent(results.q)}`)"
          >
            See all {{ results.tickets.total }} tickets
          </button>
        </section>
      </template>
    </div>
  </div>
</template>
