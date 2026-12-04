import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Thread } from './ListingMessages'
import { NotificationsContext, threadKey, useNotifications } from './notificationContext'
import type { Chat } from './notificationContext'

const baseTitle = 'Barrow Buddy | Campus Exchange'
const maxChats = 3
const noop = () => {}

export function NotificationsProvider({ client, studentId, children }: {
  client: SupabaseClient; studentId: string; children: ReactNode
}) {
  const [unread, setUnread] = useState<Record<string, number>>({})
  const [tick, setTick] = useState(0)
  const [chats, setChats] = useState<Chat[]>([])
  const watching = useRef(new Map<string, number>())

  const loadCounts = useCallback(async () => {
    const { data, error } = await client.rpc('get_unread_message_counts')
    if (error || !Array.isArray(data)) return
    setUnread(Object.fromEntries((data as { item_id: string; borrower_id: string; unread: number }[])
      .map((row) => [threadKey(row.item_id, row.borrower_id), Number(row.unread)])))
  }, [client])

  useEffect(() => {
    const refresh = () => { void loadCounts().catch(() => {}) }
    refresh()
    const timer = window.setInterval(refresh, 30000) // backup in case live updates aren't available

    async function onMessage(row: { sender_id?: string; thread_id?: string }) {
      if (row.sender_id === studentId) return
      await loadCounts()
      setTick((value) => value + 1)
      const { data } = await client.rpc('list_listing_conversations', { p_offset: 0, p_limit: 50 })
      const thread = Array.isArray(data) ? (data as Thread[]).find((entry) => entry.id === row.thread_id) : undefined
      if (!thread) return
      const key = threadKey(thread.item_id, thread.borrower_id)
      if (watching.current.has(key)) return // already on screen
      setChats((current) => current.some((chat) => chat.key === key) ? current
        : [...current, { key, thread, minimized: false }].slice(-maxChats))
    }

    const channel = client.channel('listing-messages-' + studentId)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'listing_messages' },
        (payload) => { void onMessage(payload.new).catch(() => {}) })
      .subscribe()
    return () => {
      window.clearInterval(timer)
      void client.removeChannel(channel)
    }
  }, [client, studentId, loadCounts])

  const total = useMemo(() => Object.values(unread).reduce((sum, count) => sum + count, 0), [unread])
  useEffect(() => {
    document.title = total ? `(${total > 99 ? '99+' : total}) ${baseTitle}` : baseTitle
    return () => { document.title = baseTitle }
  }, [total])

  const watch = useCallback((itemId: string, borrowerId: string) => {
    const key = threadKey(itemId, borrowerId)
    watching.current.set(key, (watching.current.get(key) ?? 0) + 1)
    return () => {
      const left = (watching.current.get(key) ?? 1) - 1
      if (left > 0) watching.current.set(key, left)
      else watching.current.delete(key)
    }
  }, [])

  const markRead = useCallback((itemId: string, borrowerId: string) => {
    const key = threadKey(itemId, borrowerId)
    setUnread((current) => {
      if (!current[key]) return current
      const next = { ...current }
      delete next[key]
      return next
    })
    void client.rpc('mark_listing_thread_read', { p_item_id: itemId, p_borrower_id: borrowerId }).then(noop, noop)
  }, [client])

  const openChat = useCallback((thread: Thread) => {
    const key = threadKey(thread.item_id, thread.borrower_id)
    setChats((current) => [
      ...current.filter((chat) => chat.key !== key),
      { key, thread, minimized: false },
    ].slice(-maxChats))
  }, [])

  const toggleChat = useCallback((key: string) => setChats((current) =>
    current.map((chat) => chat.key === key ? { ...chat, minimized: !chat.minimized } : chat)), [])
  const closeChat = useCallback((key: string) => setChats((current) => current.filter((chat) => chat.key !== key)), [])

  const value = useMemo(() => ({ unread, total, tick, chats, openChat, watch, markRead, toggleChat, closeChat }),
    [unread, total, tick, chats, openChat, watch, markRead, toggleChat, closeChat])
  return <NotificationsContext.Provider value={value}>{children}</NotificationsContext.Provider>
}

export function UnreadBadge() {
  const { total } = useNotifications()
  if (!total) return null
  return <span className="unread-badge" role="status" aria-label={`${total} unread ${total === 1 ? 'message' : 'messages'}`}>
    {total > 99 ? '99+' : total}
  </span>
}
