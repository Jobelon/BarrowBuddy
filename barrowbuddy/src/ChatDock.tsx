import { useEffect, useRef, useState } from 'react'
import { MessageThread } from './ListingMessages'
import type { Thread } from './ListingMessages'
import { threadKey, useNotifications } from './notificationContext'
import type { Chat } from './notificationContext'
import type { SupabaseClient } from '@supabase/supabase-js'
import { RowSkeleton } from './Skeleton'

function ChatWindow({ chat, client, studentId }: { chat: Chat; client: SupabaseClient; studentId: string }) {
  const { unread, toggleChat, closeChat } = useNotifications()
  const { thread } = chat
  const name = thread.other_name ?? 'CIT student'
  const count = unread[chat.key] ?? 0
  return (
    <section className="chat-window" aria-label={`Chat with ${name}`}>
      <header>
        <div className="chat-window-title">
          <span className="student-initial" aria-hidden="true">{name.charAt(0).toUpperCase()}</span>
          <span><strong>{name}</strong><small>{thread.item?.name ?? 'Listing conversation'}</small></span>
          {count > 0 && <span className="unread-badge" role="status" aria-label={`${count} unread messages`}>{count}</span>}
        </div>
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
    </section>
  )
}

function ChatLauncher({ client }: { client: SupabaseClient }) {
  const { total, unread, tick, openChat } = useNotifications()
  const [open, setOpen] = useState(false)
  const [threads, setThreads] = useState<Thread[] | 'loading' | 'error'>('loading')
  const root = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    let active = true
    client.rpc('list_listing_conversations', { p_offset: 0, p_limit: 8 }).then(
      ({ data, error }) => { if (active) setThreads(error || !Array.isArray(data) ? 'error' : data as Thread[]) },
      () => { if (active) setThreads('error') },
    )
    return () => { active = false }
  }, [client, open, tick])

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
      {threads === 'loading' && <RowSkeleton label="Loading chats…" count={3} compact />}
      {threads === 'error' && <p className="chat-launcher-note" role="alert">Couldn’t load chats.</p>}
      {Array.isArray(threads) && (threads.length === 0
        ? <p className="chat-launcher-note">No conversations yet. Message an owner from a listing to start one.</p>
        : <ul>{threads.map((thread) => {
          const name = thread.other_name ?? 'CIT student'
          const count = unread[threadKey(thread.item_id, thread.borrower_id)] ?? 0
          return <li key={thread.id}>
            <button type="button" className={count ? 'chat-launcher-row unread' : 'chat-launcher-row'}
              onClick={() => { openChat(thread); setOpen(false) }}>
              <span className="student-initial" aria-hidden="true">{name.charAt(0).toUpperCase()}</span>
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
        {open ? <path d="M6 6l12 12M18 6 6 18" />
          : <path d="M12 3.5c-4.9 0-8.5 3.5-8.5 7.9 0 2.4 1.1 4.5 2.9 5.9V21l3.1-1.7c.8.2 1.6.3 2.5.3 4.9 0 8.5-3.5 8.5-7.9S16.9 3.5 12 3.5Z M7.8 13.2l2.8-3 2.1 2 3.1-2.9" />}
      </svg>
      {total > 0 && !open && <span className="unread-badge" aria-hidden="true">{total > 99 ? '99+' : total}</span>}
    </button>
  </div>
}

export function ChatDock({ client, studentId }: { client: SupabaseClient; studentId: string }) {
  const { chats } = useNotifications()
  return <>
    {chats.length > 0 && <div className="chat-dock">
      {chats.map((chat) => <ChatWindow key={threadKey(chat.thread.item_id, chat.thread.borrower_id)}
        chat={chat} client={client} studentId={studentId} />)}
    </div>}
    <ChatLauncher client={client} />
  </>
}
