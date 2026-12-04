import { useEffect, useState } from 'react'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Thread } from './ListingMessages'

const searchChunk = 50
const searchLimit = 500

export function threadMatches(thread: Thread, query: string) {
  const needle = query.trim().toLocaleLowerCase()
  if (!needle) return true
  return [thread.other_name, thread.item?.name, thread.item?.category, thread.last_message]
    .some((value) => value?.toLocaleLowerCase().includes(needle))
}

/** Loads conversations and filters them by name, item, or last message (no server-side search exists yet). */
export async function searchConversations(client: SupabaseClient, query: string) {
  const found: Thread[] = []
  for (let offset = 0; offset < searchLimit; offset += searchChunk) {
    const { data, error } = await client.rpc('list_listing_conversations', { p_offset: offset, p_limit: searchChunk })
    if (error || !Array.isArray(data)) throw error ?? new Error('Unexpected conversations response')
    const page = data as Thread[]
    found.push(...page.filter((thread) => threadMatches(thread, query)))
    if (page.length < searchChunk || offset + searchChunk >= (page[0]?.total_count ?? 0)) break
  }
  return found
}

/** Waits until typing pauses before returning the new value. */
export function useDebounced(value: string, delay = 250) {
  const [settled, setSettled] = useState(value)
  useEffect(() => {
    const timer = window.setTimeout(() => setSettled(value), delay)
    return () => window.clearTimeout(timer)
  }, [value, delay])
  return settled
}
