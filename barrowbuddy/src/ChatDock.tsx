import { useEffect, useRef, useState } from 'react'
import { ConversationSearch, MessageThread } from './ListingMessages'
import { searchConversations, useDebounced } from './conversationSearch'
import type { Thread } from './ListingMessages'
import { threadKey, useNotifications } from './notificationContext'
import type { Chat } from './notificationContext'
import type { SupabaseClient } from '@supabase/supabase-js'
import { RowSkeleton } from './Skeleton'
import { ItemPreview } from './StudentListings'
import { Avatar } from './Avatar'
import { ReportButton } from './Reports'

const isPhone = () => window.matchMedia('(max-width: 760px)').matches

/** On phones the open chat is a full-screen page, so Back (on screen or on the device) returns to the list. */
function leavePhoneChat(closeAll: () => void) {
  if ((window.history.state as { chat?: string } | null)?.chat) window.history.back()
  else closeAll()
}

function ChatWindow({ chat, client, studentId, front }: { chat: Chat; client: SupabaseClient; studentId: string; front: boolean }) {
  const { unread, chats, toggleChat, closeChat } = useNotifications()
  const { thread } = chat
  const name = thread.other_name ?? 'CIT student'
  const otherId = (studentId === thread.borrower_id ? thread.item?.owner_id : thread.borrower_id) ?? ''
  const count = unread[chat.key] ?? 0
  const [viewingItem, setViewingItem] = useState(false)
  return (
    <section className={front ? 'chat-window front' : 'chat-window'} aria-label={`Chat with ${name}`}>
      <header>
        <button type="button" className="chat-window-back" aria-label="Back to conversations"
          onClick={() => leavePhoneChat(() => chats.forEach((open) => closeChat(open.key)))}>←</button>
        <div className="chat-window-title">
          <Avatar client={client} userId={otherId} name={name} />
          <span><strong>{name}</strong><small>{thread.item?.name ?? 'Listing conversation'}</small></span>
          {count > 0 && <span className="unread-badge" role="status" aria-label={`${count} unread messages`}>{count}</span>}
        </div>
        <button type="button" className="chat-window-item" aria-haspopup="dialog"
          aria-label={`View ${thread.item?.name ?? 'the listed item'}`} title="View item"
          onClick={() => setViewingItem(true)}>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"
            strokeLinejoin="round" aria-hidden="true"><path d="M20 7 12 3 4 7v10l8 4 8-4z M4 7l8 4 8-4 M12 11v10" /></svg>
        </button>
        <ReportButton client={client} variant="icon" subject={name} userId={otherId || undefined}
          itemId={studentId === thread.borrower_id ? thread.item_id : undefined} />
        <button type="button" className="chat-window-minimize"
          aria-label={`${chat.minimized ? 'Restore' : 'Minimize'} chat with ${name}`}
          title={`${chat.minimized ? 'Restore' : 'Minimize'} chat`}
          aria-expanded={!chat.minimized} onClick={() => toggleChat(chat.key)}>
          <span aria-hidden="true">{chat.minimized ? '□' : '−'}</span>
        </button>
        <button type="button" className="chat-window-close" aria-label={`Close chat with ${name}`} onClick={() => closeChat(chat.key)}>×</button>
      </header>
      {!chat.minimized && <MessageThread client={client} studentId={studentId}
        itemId={thread.item_id} borrowerId={thread.borrower_id} />}
      {viewingItem && <ItemPreview client={client} studentId={studentId} itemId={thread.item_id}
        onClose={() => setViewingItem(false)}
        other={{ id: otherId, name }} />}
    </section>
  )
}

function ChatLauncher({ client, studentId }: { client: SupabaseClient; studentId: string }) {
  const { total, unread, tick, openChat } = useNotifications()
  const [open, setOpen] = useState(false)
  const [threads, setThreads] = useState<Thread[] | 'loading' | 'error'>('loading')
  const [query, setQuery] = useState('')
  const search = useDebounced(query.trim())
  const root = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    let active = true
    const request = search
      ? searchConversations(client, search)
      : client.rpc('list_listing_conversations', { p_offset: 0, p_limit: 8 }).then(({ data, error }) => {
        if (error || !Array.isArray(data)) throw error ?? new Error('Unexpected conversations response')
        return data as Thread[]
      })
    request.then(
      (found) => { if (active) setThreads(found) },
      () => { if (active) setThreads('error') },
    )
    return () => { active = false }
  }, [client, open, tick, search])

  useEffect(() => {
    if (!open) return
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') setOpen(false) }
    const onPointer = (event: PointerEvent) => {
      if (root.current && !root.current.contains(event.target as Node)) setOpen(false)
    }
    window.addEventListener('keydown', onKey)
    window.addEventListener('pointerdown', onPointer)
    return () => {
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('pointerdown', onPointer)
    }
  }, [open])

  return <div className="chat-launcher" ref={root}>
    {open && <section className="chat-launcher-panel" id="chat-launcher-panel" aria-label="Recent chats">
      <header><h2>Chats</h2><a href="/messages" onClick={() => setOpen(false)}>See all</a></header>
      <ConversationSearch value={query} onChange={setQuery} label="Search chats" />
      {threads === 'loading' && <RowSkeleton label="Loading chats…" count={3} compact />}
      {threads === 'error' && <p className="chat-launcher-note" role="alert">Couldn’t load chats.</p>}
      {Array.isArray(threads) && (threads.length === 0
        ? <p className="chat-launcher-note">{search ? 'No chats match your search.'
          : 'No conversations yet. Message an owner from a listing to start one.'}</p>
        : <ul>{threads.map((thread) => {
          const name = thread.other_name ?? 'CIT student'
          const count = unread[threadKey(thread.item_id, thread.borrower_id)] ?? 0
          return <li key={thread.id}>
            <button type="button" className={count ? 'chat-launcher-row unread' : 'chat-launcher-row'}
              onClick={() => { openChat(thread); setOpen(false) }}>
              <Avatar client={client} userId={studentId === thread.borrower_id ? thread.item?.owner_id : thread.borrower_id} name={name} />
              <span className="chat-launcher-copy">
                <strong>{name}</strong>
                <small>{thread.item?.name ?? 'Listing conversation'}{thread.last_message ? ` · ${thread.last_message}` : ''}</small>
              </span>
              {count > 0 && <span className="unread-badge" aria-label={`${count} unread`}>{count}</span>}
            </button>
          </li>
        })}</ul>)}
    </section>}
    <button type="button" className="chat-launcher-button" aria-expanded={open} aria-controls="chat-launcher-panel"
      aria-label={total ? `Chats, ${total} unread` : 'Chats'} title="Chats" onClick={() => setOpen((value) => !value)}>
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round"
        strokeLinejoin="round" aria-hidden="true">
        {open ? <path d="M6 6l12 12M18 6 6 18" /> : <path d="M4 5h16v11H9l-5 4z M8 9.5h8 M8 12.5h5" />}
      </svg>
      <span className="chat-launcher-label" aria-hidden="true">{open ? 'Close' : 'Chats'}</span>
      {total > 0 && !open && <span className="chat-launcher-count" aria-hidden="true">{total > 99 ? '99+' : total}</span>}
    </button>
  </div>
}

export function ChatDock({ client, studentId }: { client: SupabaseClient; studentId: string }) {
  const { chats, closeChat } = useNotifications()
  const front = chats.findLast((chat) => !chat.minimized)?.key

  useEffect(() => {
    if (!front || !isPhone()) return
    const state = window.history.state as Record<string, unknown> | null
    if (state?.chat !== front) window.history.pushState({ ...state, chat: front }, '')
  }, [front])

  useEffect(() => {
    const onPopState = () => {
      if (isPhone() && !(window.history.state as { chat?: string } | null)?.chat) {
        chats.forEach((chat) => closeChat(chat.key))
      }
    }
    window.addEventListener('popstate', onPopState)
    return () => window.removeEventListener('popstate', onPopState)
  }, [chats, closeChat])

  return <>
    {chats.length > 0 && <div className="chat-dock">
      {chats.map((chat) => <ChatWindow key={threadKey(chat.thread.item_id, chat.thread.borrower_id)}
        chat={chat} client={client} studentId={studentId} front={chat.key === front} />)}
    </div>}
    <ChatLauncher client={client} studentId={studentId} />
  </>
}
