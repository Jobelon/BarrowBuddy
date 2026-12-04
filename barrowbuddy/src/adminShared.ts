import type { PostgrestError } from '@supabase/supabase-js'

/** True when the admin console migration has not been applied to the database yet. */
export function isMissingSetup(error: PostgrestError | null) {
  return Boolean(error && (error.code === 'PGRST202' || error.code === '42883' || error.code === 'PGRST205'))
}

export function adminErrorMessage(error: PostgrestError | null, fallback: string) {
  if (isMissingSetup(error)) return 'The admin console isn’t set up on the database yet. Apply the admin console migration.'
  return error?.message || fallback
}

export function formatDate(value: string | null, withTime = false) {
  if (!value) return '—'
  return new Date(value).toLocaleString(undefined, withTime
    ? { dateStyle: 'medium', timeStyle: 'short' } : { dateStyle: 'medium' })
}

export function relativeDays(value: string) {
  const days = Math.floor((Date.now() - new Date(value).getTime()) / 86_400_000)
  if (days <= 0) return 'today'
  return days === 1 ? '1 day' : `${days} days`
}
