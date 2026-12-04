import { MessageThread } from './ListingMessages'
import { threadKey, useNotifications } from './notificationContext'
import type { Chat } from './notificationContext'
import type { SupabaseClient } from '@supabase/supabase-js'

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

export function ChatDock({ client, studentId }: { client: SupabaseClient; studentId: string }) {
  const { chats } = useNotifications()
  if (!chats.length) return null
  return <div className="chat-dock">
    {chats.map((chat) => <ChatWindow key={threadKey(chat.thread.item_id, chat.thread.borrower_id)}
      chat={chat} client={client} studentId={studentId} />)}
  </div>
}
