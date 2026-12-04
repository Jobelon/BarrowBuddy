import { useState } from 'react'
import type { SupabaseClient } from '@supabase/supabase-js'
import { useAvatarUrl } from './profilePicture'

/** A student's profile picture, or the first letter of their name when they have none. */
export function Avatar({ client, userId, name }: { client: SupabaseClient; userId: string | null | undefined; name: string }) {
  const url = useAvatarUrl(client, userId)
  const [failed, setFailed] = useState<string | null>(null)
  return <span className="student-initial" aria-hidden="true">
    {url && url !== failed ? <img src={url} alt="" onError={() => setFailed(url)} /> : name.charAt(0).toUpperCase() || 'C'}
  </span>
}
