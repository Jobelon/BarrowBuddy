import { useEffect, useState } from 'react'
import type { SupabaseClient } from '@supabase/supabase-js'

export const profilePictureBucket = 'profile-pictures'
const changedEvent = 'profile-picture-changed'

/** Tell every mounted useProfilePicture hook that the signed-in student's picture changed. */
export function announceProfilePicture(picture: Blob | null) {
  window.dispatchEvent(new CustomEvent<Blob | null>(changedEvent, { detail: picture }))
}

/** Load the student's profile picture and keep it in sync with uploads made elsewhere in the app. */
export function useProfilePicture(client: SupabaseClient, userId: string) {
  const [url, setUrl] = useState<string | null>(null)

  useEffect(() => {
    let active = true
    let changed = false
    let current: string | null = null
    const setPicture = (picture: Blob | null) => {
      if (current) URL.revokeObjectURL(current)
      current = picture ? URL.createObjectURL(picture) : null
      setUrl(current)
    }
    const onChange = (event: Event) => {
      changed = true
      setPicture((event as CustomEvent<Blob | null>).detail)
    }
    window.addEventListener(changedEvent, onChange)

    async function load() {
      const { data } = await client.from('profiles').select('avatar_path').eq('id', userId).maybeSingle()
      if (!active || changed || !data?.avatar_path) return
      const { data: blob } = await client.storage.from(profilePictureBucket).download(data.avatar_path)
      if (active && !changed && blob) setPicture(blob)
    }
    void load().catch(() => {})

    return () => {
      active = false
      window.removeEventListener(changedEvent, onChange)
      if (current) URL.revokeObjectURL(current)
    }
  }, [client, userId])

  return url
}
