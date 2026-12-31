<script setup lang="ts">
import AppFooter from '@/components/AppFooter.vue'
import AppToasts from '@/components/AppToasts.vue'
import { provideSidebar } from '@/composables/useSidebar'
import { useAuthStore } from '@/stores/auth'
import AppHeader from './AppHeader.vue'
import AppSidebar from './AppSidebar.vue'
import LiveNotices from './LiveNotices.vue'
import MailSetupBanner from './MailSetupBanner.vue'
import PlanBanner from './PlanBanner.vue'

const auth = useAuthStore()
const { isExpanded, isHovered, isMobileOpen, closeMobile } = provideSidebar()
</script>

<template>
  <div class="min-h-screen xl:flex">
    <AppSidebar />
    <div
      v-if="isMobileOpen"
      class="fixed inset-0 z-9999 bg-gray-900/50 lg:hidden"
      @click="closeMobile"
    />
    <div
      :class="[
        'flex min-h-screen min-w-0 flex-1 flex-col transition-all duration-300 ease-in-out',
        isExpanded || isHovered ? 'lg:ml-(--sidebar-max)' : 'lg:ml-(--sidebar-min)',
      ]"
    >
      <AppHeader />
      <main class="mx-auto w-full max-w-(--breakpoint-2xl) flex-1 p-4 md:p-6">
        <PlanBanner />
        <MailSetupBanner />
        <!-- A new id (another tender, another ticket) opens the page afresh. -->
        <RouterView :key="String($route.params.id ?? '')" />
      </main>
      <!-- New notices that arrive while the app is open. -->
      <LiveNotices v-if="auth.tenant" />
      <!-- "Saved." messages that float over the page instead of pushing it down. -->
      <AppToasts />
      <AppFooter
        class="mx-auto w-full max-w-(--breakpoint-2xl) border-t border-gray-200 px-4 py-4 md:px-6 dark:border-gray-800"
      />
    </div>
  </div>
</template>
