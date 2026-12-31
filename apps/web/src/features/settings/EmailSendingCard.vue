<script setup lang="ts">
import { BookOpen, CircleCheck, Mail, Send } from 'lucide-vue-next'
import { computed, onMounted, ref, watch } from 'vue'
import type { MailSettings, MailSettingsInput, MailTestResult } from '@tdm/shared'
import UiAlert from '@/components/ui/UiAlert.vue'
import UiButton from '@/components/ui/UiButton.vue'
import UiCard from '@/components/ui/UiCard.vue'
import UiInput from '@/components/ui/UiInput.vue'
import UiSelect from '@/components/ui/UiSelect.vue'
import { useToast } from '@/composables/useToast'
import { api, errorMessage, fieldErrors } from '@/services/api'
import { formatDateTime } from '@/utils/format'
import {
  GUIDE_URL,
  isLoginRefused,
  PROVIDERS,
  providerFor,
  type MailProvider,
  type ProviderId,
} from './mailProviders'
import ProviderLinks from './ProviderLinks.vue'

/**
 * How this company's emails are sent: through the shared sender (with
 * replies to the company's address), or from the company's own mailbox,
 * like the old system. Saving signs in to the mail server first. Step-by-step
 * help for each provider comes from mailProviders.ts.
 */
const emit = defineEmits<{ loaded: [] }>()

const settings = ref<MailSettings | null>(null)
const error = ref('')
/** Messages for single boxes, from the server's checks. */
const errors = ref<Record<string, string>>({})
const toast = useToast()
const testResult = ref<MailTestResult | null>(null)
const saving = ref(false)
const testing = ref(false)

const form = ref({
  replyTo: '',
  ownEnabled: false,
  host: '',
  port: 587,
  username: '',
  password: '',
  fromEmail: '',
})

const PORTS = [
  { value: 587, label: '587 · STARTTLS (most mail servers)' },
  { value: 465, label: '465 · SSL' },
  { value: 2525, label: '2525' },
  { value: 25, label: '25' },
]

/** The provider button last pressed, for a company server that has no address yet. */
const chosen = ref<ProviderId | null>(null)

/** The provider the steps are shown for: from the mail server, else the button pressed. */
const provider = computed<MailProvider | null>(
  () => providerFor(form.value.host) ?? PROVIDERS.find((p) => p.id === chosen.value) ?? null,
)

/** The provider's own help when a message says the login was refused. */
const loginHelp = (message: string | null | undefined) =>
  isLoginRefused(message) ? provider.value : null

function fill(s: MailSettings) {
  chosen.value = null
  form.value = {
    replyTo: s.replyTo ?? '',
    ownEnabled: s.ownEnabled,
    host: s.host,
    port: s.port,
    username: s.username,
    password: '',
    fromEmail: s.fromEmail,
  }
}

onMounted(async () => {
  try {
    settings.value = (await api.get<MailSettings>('/workspace/settings/mail')).data
    fill(settings.value)
  } catch (err) {
    error.value = errorMessage(err)
  } finally {
    emit('loaded')
  }
})

function usePreset(p: MailProvider) {
  chosen.value = p.id
  if (p.host) {
    form.value.host = p.host
    form.value.port = p.port ?? 587
  } else if (providerFor(form.value.host)?.id !== 'company') {
    // A company's own server: clear another provider's address so it can be typed in.
    form.value.host = ''
  }
}

// The login is usually the sending address: "Send from" follows it until changed by hand.
watch(
  () => form.value.username,
  (now, before) => {
    const f = form.value
    if ((!f.fromEmail || f.fromEmail === before) && now.includes('@')) f.fromEmail = now.trim()
  },
)

const dirty = computed(() => {
  const s = settings.value
  if (!s) return false
  const f = form.value
  return (
    f.replyTo.trim().toLowerCase() !== (s.replyTo ?? '') ||
    f.ownEnabled !== s.ownEnabled ||
    f.host.trim().toLowerCase() !== s.host ||
    f.port !== s.port ||
    f.username.trim() !== s.username ||
    f.fromEmail.trim().toLowerCase() !== s.fromEmail ||
    f.password !== ''
  )
})

async function save() {
  error.value = ''
  testResult.value = null
  errors.value = {}
  saving.value = true
  const f = form.value
  const body: MailSettingsInput = {
    replyTo: f.replyTo.trim() || null,
    ownEnabled: f.ownEnabled,
    host: f.host.trim(),
    port: f.port,
    secure: f.port === 465,
    username: f.username.trim(),
    fromEmail: f.fromEmail.trim(),
    ...(f.password && { password: f.password }),
  }
  try {
    const { data } = await api.put<MailSettings>('/workspace/settings/mail', body)
    settings.value = data
    fill(data)
    toast.success(
      data.ownEnabled
        ? `Saved. Signed in to ${data.host}; emails now go from ${data.fromEmail}. Send a test email to check.`
        : data.replyTo
          ? `Saved. Emails go through the shared sender, and replies come to ${data.replyTo}.`
          : 'Saved. Emails go through the shared sender.',
    )
  } catch (err) {
    errors.value = fieldErrors(err)
    error.value = errorMessage(err)
  } finally {
    saving.value = false
  }
}

async function sendTest() {
  error.value = ''
  testResult.value = null
  testing.value = true
  try {
    testResult.value = (await api.post<MailTestResult>('/workspace/settings/mail/test')).data
    // The test may have cleared an old error.
    settings.value = (await api.get<MailSettings>('/workspace/settings/mail')).data
  } catch (err) {
    error.value = errorMessage(err)
  } finally {
    testing.value = false
  }
}

const choice = (own: boolean) => [
  'flex cursor-pointer gap-3 rounded-lg border p-4 transition',
  form.value.ownEnabled === own
    ? 'border-blue-500 bg-blue-50/60 dark:border-blue-400 dark:bg-blue-500/10'
    : 'border-gray-200 hover:border-gray-300 dark:border-gray-800 dark:hover:border-gray-700',
]
</script>

<template>
  <UiCard
    id="email"
    :level="1"
    title="Email sending"
    subtitle="How emails to your team and customers are sent: invitations, assignments, reminders and support requests."
    :icon="Mail"
  >
    <div v-if="settings" class="max-w-3xl space-y-5">
      <UiAlert v-if="error">
        <p>{{ error }}</p>
        <template v-if="form.ownEnabled && loginHelp(error)">
          <p class="mt-2 font-medium">{{ loginHelp(error)!.loginRefused }}</p>
          <ProviderLinks class="mt-3" :links="loginHelp(error)!.links" />
        </template>
      </UiAlert>
      <UiAlert v-if="testResult" :variant="testResult.ok ? 'success' : 'error'">
        <p>
          {{
            testResult.ok
              ? testResult.message
              : `The test email could not be sent. ${testResult.message}`
          }}
        </p>
        <template v-if="!testResult.ok && loginHelp(testResult.message)">
          <p class="mt-2 font-medium">{{ loginHelp(testResult.message)!.loginRefused }}</p>
          <ProviderLinks class="mt-3" :links="loginHelp(testResult.message)!.links" />
        </template>
      </UiAlert>

      <p class="text-theme-sm text-gray-600 dark:text-gray-400">
        <span class="font-medium text-gray-800 dark:text-white/90"
          >We recommend your own mailbox:</span
        >
        emails come from your company address and replies come straight back to you. It takes about
        10 minutes, with the steps for your provider below. No time now? Keep the Shared sender and
        enter your email under Replies go to.
      </p>

      <fieldset class="grid gap-3 md:grid-cols-2">
        <legend class="sr-only">Send emails</legend>
        <label :class="choice(false)">
          <input
            v-model="form.ownEnabled"
            type="radio"
            name="mail-mode"
            :value="false"
            class="mt-1 size-4 accent-blue-600"
          />
          <span>
            <span class="block text-sm font-medium text-gray-800 dark:text-white/90">
              Shared sender
            </span>
            <span class="mt-1 block text-theme-xs text-gray-500 dark:text-gray-400">
              Sent from {{ settings.sharedFromEmail }} with your company name. Nothing to set up.
            </span>
          </span>
        </label>
        <label :class="choice(true)">
          <input
            v-model="form.ownEnabled"
            type="radio"
            name="mail-mode"
            :value="true"
            class="mt-1 size-4 accent-blue-600"
          />
          <span>
            <span class="block text-sm font-medium text-gray-800 dark:text-white/90">
              Your own mailbox
              <span
                class="ml-1.5 rounded-full bg-green-100 px-2 py-0.5 align-middle text-[11px] font-medium text-green-700 dark:bg-green-500/15 dark:text-green-400"
              >
                Recommended
              </span>
            </span>
            <span class="mt-1 block text-theme-xs text-gray-500 dark:text-gray-400">
              Sent from your company address through your mail server, and replies come back to it.
            </span>
          </span>
        </label>
      </fieldset>

      <UiInput
        v-if="!form.ownEnabled"
        v-model="form.replyTo"
        type="email"
        label="Replies go to"
        :error="errors.replyTo"
        placeholder="office@yourcompany.com"
        hint="When someone presses Reply, the email comes to this address. Leave empty if you don't want replies."
      />

      <template v-else>
        <div>
          <p class="mb-2 text-sm font-medium text-gray-700 dark:text-gray-400">Fill in for</p>
          <div class="flex flex-wrap gap-2">
            <button
              v-for="p in PROVIDERS"
              :key="p.id"
              type="button"
              :aria-pressed="provider?.id === p.id"
              :class="[
                'rounded-full border px-3 py-1 text-theme-xs transition',
                provider?.id === p.id
                  ? 'border-blue-500 bg-blue-50 text-blue-700 dark:border-blue-400 dark:bg-blue-500/10 dark:text-blue-300'
                  : 'border-gray-300 text-gray-700 hover:border-blue-500 hover:text-blue-600 dark:border-gray-700 dark:text-gray-300 dark:hover:text-blue-400',
              ]"
              @click="usePreset(p)"
            >
              {{ p.name }}
            </button>
          </div>
        </div>

        <section
          v-if="provider"
          class="rounded-lg border border-gray-200 bg-gray-50 p-4 dark:border-gray-800 dark:bg-white/[0.03]"
          aria-labelledby="mail-provider-steps"
        >
          <h4 id="mail-provider-steps" class="text-sm font-medium text-gray-800 dark:text-white/90">
            Setting up: {{ provider.name }}
          </h4>
          <UiAlert v-if="provider.caution" variant="warning" class="mt-3">
            {{ provider.caution }}
          </UiAlert>
          <ol class="mt-3 space-y-2 text-theme-sm text-gray-600 dark:text-gray-400">
            <li v-for="(step, i) in provider.steps" :key="i" class="flex gap-3">
              <span
                class="flex size-5 shrink-0 items-center justify-center rounded-full bg-blue-500 text-[11px] font-medium text-white"
                aria-hidden="true"
              >
                {{ i + 1 }}
              </span>
              <span class="min-w-0">{{ step }}</span>
            </li>
          </ol>
          <ProviderLinks class="mt-4" :links="provider.links" />
        </section>
        <div class="grid gap-4 md:grid-cols-2">
          <UiInput
            v-model="form.host"
            label="Mail server (SMTP)"
            :error="errors.host"
            placeholder="mail.yourcompany.com"
            autocomplete="off"
            required
          />
          <UiSelect v-model="form.port" label="Port" :options="PORTS" :error="errors.port" />
          <UiInput
            v-model="form.username"
            label="Login"
            placeholder="tenders@yourcompany.com"
            autocomplete="off"
            required
            :error="errors.username"
          />
          <UiInput
            v-model="form.password"
            type="password"
            label="Password"
            :error="errors.password"
            autocomplete="new-password"
            :placeholder="settings.hasPassword ? 'Saved. Leave empty to keep it' : ''"
            :required="!settings.hasPassword"
            :hint="`${provider?.passwordHint ?? 'Gmail, Outlook and Zoho need an app password.'} It is stored encrypted and never shown again.`"
          />
          <UiInput
            v-model="form.fromEmail"
            type="email"
            label="Send from"
            :error="errors.fromEmail"
            placeholder="tenders@yourcompany.com"
            required
            hint="Usually the same as the login."
          />
        </div>

        <p
          v-if="settings.ownEnabled && settings.verifiedAt && !settings.lastError"
          class="flex items-center gap-1.5 text-theme-sm text-green-600 dark:text-green-400"
        >
          <CircleCheck class="size-4" aria-hidden="true" />
          Working. Last checked {{ formatDateTime(settings.verifiedAt) }}.
        </p>
        <UiAlert v-if="settings.ownEnabled && settings.lastError" variant="warning">
          <p class="font-medium">Sending failed on {{ formatDateTime(settings.lastErrorAt) }}</p>
          <p class="mt-1">{{ settings.lastError }}</p>
          <template v-if="loginHelp(settings.lastError)">
            <p class="mt-2 font-medium">{{ loginHelp(settings.lastError)!.loginRefused }}</p>
            <ProviderLinks class="mt-3" :links="loginHelp(settings.lastError)!.links" />
          </template>
          <p class="mt-1">
            Emails are tried again for a while. If your mailbox still fails, they go through the
            shared sender so they are not lost. Fix the settings and save, then send a test email.
          </p>
        </UiAlert>
      </template>

      <div
        class="flex flex-wrap items-center gap-3 border-t border-gray-100 pt-5 dark:border-gray-800"
      >
        <UiButton :loading="saving" :disabled="!dirty || testing" @click="save">
          {{ form.ownEnabled && dirty ? 'Check and Save' : 'Save' }}
        </UiButton>
        <UiButton
          variant="secondary"
          :loading="testing"
          :disabled="dirty || saving"
          @click="sendTest"
        >
          <Send v-if="!testing" class="size-4" aria-hidden="true" /> Send test email
        </UiButton>
        <p v-if="dirty" class="text-theme-xs text-gray-500 dark:text-gray-400">
          Save first, then send a test email.
        </p>
        <a
          :href="GUIDE_URL"
          target="_blank"
          rel="noopener"
          class="inline-flex items-center gap-1.5 text-theme-sm text-blue-600 hover:underline sm:ml-auto dark:text-blue-400"
        >
          <BookOpen class="size-4" aria-hidden="true" />
          Full guide (PDF, section 13 "Setting up email")
        </a>
      </div>
    </div>
  </UiCard>
</template>
