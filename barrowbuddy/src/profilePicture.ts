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

// Other students' pictures, fetched in batches and cached for a little less than the signed URL lifetime.
const avatarLifetime = 3600
const avatarCache = new Map<string, { url: Promise<string | null>; expires: number }>()
let avatarQueue = new Map<string, (url: string | null) => void>()

async function flushAvatarQueue(client: SupabaseClient) {
  const batch = avatarQueue
  avatarQueue = new Map()
  const ids = [...batch.keys()]
  const { data } = await client.storage.from(profilePictureBucket)
    .createSignedUrls(ids.map((id) => `${id}/avatar`), avatarLifetime)
    .catch(() => ({ data: null }))
  const urls = new Map((data ?? []).map((entry) => [entry.path, entry.signedUrl || null]))
  ids.forEach((id) => batch.get(id)?.(urls.get(`${id}/avatar`) ?? null))
}

function avatarUrl(client: SupabaseClient, id: string) {
  const cached = avatarCache.get(id)
  if (cached && cached.expires > Date.now()) return cached.url
  const url = new Promise<string | null>((resolve) => {
    avatarQueue.set(id, resolve)
    if (avatarQueue.size === 1) window.setTimeout(() => void flushAvatarQueue(client), 0)
  })
  avatarCache.set(id, { url, expires: Date.now() + (avatarLifetime - 600) * 1000 })
  return url
}

if (typeof window !== 'undefined') window.addEventListener(changedEvent, () => avatarCache.clear())

/** A signed URL for any student's profile picture, or null when they have none. */
export function useAvatarUrl(client: SupabaseClient, userId: string | null | undefined) {
  const [loaded, setLoaded] = useState<{ id: string; url: string | null } | null>(null)
  useEffect(() => {
    if (!userId) return
    let active = true
    void avatarUrl(client, userId).then((url) => { if (active) setLoaded({ id: userId, url }) })
    return () => { active = false }
  }, [client, userId])
  return loaded && loaded.id === userId ? loaded.url : null
}
