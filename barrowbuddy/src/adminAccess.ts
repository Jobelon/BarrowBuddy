import { useEffect, useState } from 'react'
import type { SupabaseClient } from '@supabase/supabase-js'

/** Whether the signed-in account is a system administrator. False until the reports migration is applied. */
export function useIsAdmin(client: SupabaseClient, userId: string) {
  const [admin, setAdmin] = useState(false)
  useEffect(() => {
    let active = true
    client.rpc('is_admin').then(({ data }) => { if (active) setAdmin(data === true) }, () => {})
    return () => { active = false }
  }, [client, userId])
  return admin
}
