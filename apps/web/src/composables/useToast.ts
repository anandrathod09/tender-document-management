import { readonly, ref } from 'vue'

/**
 * Short messages that float over the page ("Saved."), so confirming a
 * change never pushes the page content up or down. Shown by AppToasts in
 * the main layout; each goes away by itself.
 */
export interface Toast {
  id: number
  kind: 'success' | 'error'
  text: string
}

const toasts = ref<Toast[]>([])
const timers = new Map<number, ReturnType<typeof setTimeout>>()
let next = 1

function dismiss(id: number) {
  clearTimeout(timers.get(id))
  timers.delete(id)
  toasts.value = toasts.value.filter((t) => t.id !== id)
}

function show(kind: Toast['kind'], text: string) {
  const id = next++
  // A new confirmation replaces the last one (several quick changes show one
  // message); errors stay until they time out. Newest on top, at most three.
  const kept = toasts.value.filter((t) => t.kind === 'error' || kind === 'error')
  for (const t of toasts.value) if (!kept.includes(t)) dismiss(t.id)
  toasts.value = [{ id, kind, text }, ...kept].slice(0, 3)
  // Errors stay a little longer, so there is time to read them.
  timers.set(
    id,
    setTimeout(() => dismiss(id), kind === 'error' ? 8000 : 4000),
  )
}

export function useToast() {
  return {
    toasts: readonly(toasts),
    success: (text: string) => show('success', text),
    error: (text: string) => show('error', text),
    dismiss,
  }
}
