<script setup lang="ts">
import { PERMISSIONS } from '@tdm/shared/permissions'
import { useAuthStore } from '@/stores/auth'
import AgentDashboard from './AgentDashboard.vue'
import EngineerDashboard from './EngineerDashboard.vue'
import OverviewDashboard from './OverviewDashboard.vue'

/**
 * Each role has its own dashboard, as in the original TMS: admins and viewers
 * see the whole workspace, agents their own tenders, engineers their own sites.
 */
const auth = useAuthStore()
const engineerView =
  auth.can(PERMISSIONS.INSTALLATION_OWN) &&
  !auth.can(PERMISSIONS.INSTALLATION_MANAGE) &&
  !auth.can(PERMISSIONS.TENDER_VIEW_ALL) &&
  !auth.can(PERMISSIONS.TENDER_MOVE_STAGE)
const view = engineerView
  ? 'engineer'
  : auth.can(PERMISSIONS.TENDER_VIEW_ALL)
    ? 'overview'
    : 'agent'
</script>

<template>
  <EngineerDashboard v-if="view === 'engineer'" />
  <OverviewDashboard v-else-if="view === 'overview'" />
  <AgentDashboard v-else />
</template>
