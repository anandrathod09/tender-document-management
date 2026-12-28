/**
 * Series colours for the dashboards, the same as the Reports chart (blue,
 * orange, green, then grey), so a colour means the same thing on every page.
 * The values are CSS variables set in dashboard.css for light and dark.
 */
export const SERIES = {
  awaiting: 'var(--series-1)',
  won: 'var(--series-2)',
  lost: 'var(--series-3)',
  missed: 'var(--series-4)',
  left: 'var(--series-track)',
} as const
