import { createContext, useContext } from 'react'
import type { Thread } from './ListingMessages'

export type Chat = { key: string; thread: Thread; minimized: boolean }
export type Notifications = {
  unread: Record<string, number>
  total: number
  tick: number
  chats: Chat[]
  openChat: (thread: Thread) => void
  watch: (itemId: string, borrowerId: string) => () => void
  markRead: (itemId: string, borrowerId: string) => void
  toggleChat: (key: string) => void
  closeChat: (key: string) => void
}

const noop = () => {}
const fallback: Notifications = {
  unread: {}, total: 0, tick: 0, chats: [], openChat: noop, watch: () => noop,
  markRead: noop, toggleChat: noop, closeChat: noop,
}
export const NotificationsContext = createContext<Notifications>(fallback)
export const threadKey = (itemId: string, borrowerId: string) => `${itemId}:${borrowerId}`
export const useNotifications = () => useContext(NotificationsContext)

