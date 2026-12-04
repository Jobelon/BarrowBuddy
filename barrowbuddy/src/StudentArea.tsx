import { useEffect, useRef, useState } from 'react'
import type { MouseEvent } from 'react'
import type { SupabaseClient, User } from '@supabase/supabase-js'
import type { ProfileDetails } from './auth'
import { Browse, Home, MyListings, Post } from './StudentListings'
import { BorrowRequestsPage, StudentConversations } from './StudentInbox'
import { StudentProfile } from './StudentProfile'
import { RatingPage } from './Rating'
import { ChatDock } from './ChatDock'
import { DarkModeToggle } from './DarkModeToggle'
import { SignOutButton } from './SignOutButton'
import { AdminWarnings } from './AdminWarnings'
import { NotificationsProvider, UnreadBadge } from './notifications'
import { useProfilePicture } from './profilePicture'
import './StudentArea.css'

function ProfileAvatar({ initial, pictureUrl }: { initial: string; pictureUrl: string | null }) {
  return <a className="student-initial" href="/profile" aria-label="Open your profile">
    {pictureUrl ? <img src={pictureUrl} alt="" /> : initial}
  </a>
}

const pages = [
  { name: 'Home', path: '/home', icon: 'M3 10 12 3l9 7v10H3z M9 20v-7h6v7' },
  { name: 'Browse', path: '/browse', icon: 'M4 4h6v6H4z M14 4h6v6h-6z M4 14h6v6H4z M14 14h6v6h-6z' },
  { name: 'Post', path: '/post', icon: 'M12 5v14M5 12h14' },
  { name: 'My listings', short: 'Listings', path: '/my-listings', icon: 'M20 7 12 3 4 7v10l8 4 8-4z M4 7l8 4 8-4 M12 11v10' },
  { name: 'Conversations', short: 'Chats', path: '/messages', icon: 'M4 4h16v12H9l-5 4z M8 9h8 M8 12h5' },
  { name: 'Borrow requests', short: 'Requests', path: '/inbox', icon: 'M5 5h14v15H5z M8 9h8 M8 13h8 M8 17h5' },
  { name: 'Profile', path: '/profile', icon: 'M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2 M12 3a4 4 0 1 1 0 8 4 4 0 0 1 0-8' },
  { name: 'My Rating', short: 'Rating', path: '/rating', icon: 'M12 2l2.9 6 6.6 1-4.8 4.7 1.1 6.6L12 17.2l-5.8 3.1 1.1-6.6L2.5 9l6.6-1z' },
] as const

type StudentPage = (typeof pages)[number]
const primaryPages = pages.filter((entry) => !['/my-listings', '/profile', '/rating'].includes(entry.path))
const controlPages = pages.filter((entry) => ['/my-listings', '/profile', '/rating'].includes(entry.path))

function currentStudentPage() {
  const path = window.location.pathname.replace(/\/$/, '')
  if (path === '/credit') return pages.find((entry) => entry.path === '/rating') ?? pages[0]
  return pages.find((entry) => entry.path === path) ?? pages[0]
}

function BorrowNotifications({ count, active }: { count: number; active: boolean }) {
  return <a className="student-notification" href="/inbox" aria-current={active ? 'page' : undefined}
    aria-label={`${count} pending ${count === 1 ? 'borrow request' : 'borrow requests'}`}>
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M18 8a6 6 0 0 0-12 0c0 7-3 8-3 9h18c0-1-3-2-3-9M10 21h4" />
    </svg>
    {count > 0 && <span className="student-notification-count" aria-hidden="true">{count > 99 ? '99+' : count}</span>}
  </a>
}

function PageLink({ entry, active, pendingRequestCount, onClick }: {
  entry: StudentPage; active: boolean; pendingRequestCount: number; onClick?: () => void
}) {
  return <a href={entry.path} aria-current={active ? 'page' : undefined} onClick={onClick}
    aria-label={entry.path === '/inbox' && pendingRequestCount
      ? `${entry.name}, ${pendingRequestCount} pending` : entry.name}>
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.65"
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={entry.icon} /></svg>
    <span className="nav-label" aria-hidden="true">{entry.name}</span>
    <span className="nav-label-short" aria-hidden="true">{'short' in entry ? entry.short : entry.name}</span>
    {entry.path === '/messages' && <UnreadBadge />}
    {entry.path === '/inbox' && pendingRequestCount > 0 && <span className="unread-badge nav-pending" aria-hidden="true">
      {pendingRequestCount > 99 ? '99+' : pendingRequestCount}</span>}
  </a>
}

function ControlsMenu({ page, initial, pictureUrl, mobile = false }: {
  page: StudentPage; initial: string; pictureUrl: string | null; mobile?: boolean
}) {
  const details = useRef<HTMLDetailsElement>(null)

  useEffect(() => {
    if (!mobile && controlPages.some((entry) => entry.path === page.path) && details.current) {
      details.current.open = true
    }
  }, [mobile, page.path])

  useEffect(() => {
    if (!mobile) return
    const closeOutside = (event: PointerEvent) => {
      if (details.current && !details.current.contains(event.target as Node)) details.current.open = false
    }
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && details.current?.open) {
        details.current.open = false
        details.current.querySelector('summary')?.focus()
      }
    }
    document.addEventListener('pointerdown', closeOutside)
    document.addEventListener('keydown', closeOnEscape)
    return () => {
      document.removeEventListener('pointerdown', closeOutside)
      document.removeEventListener('keydown', closeOnEscape)
    }
  }, [mobile])

  return <details ref={details} className={`student-controls ${mobile ? 'student-controls-mobile' : 'student-controls-sidebar'}`}>
    {mobile ? <summary className="student-initial" aria-label="Controls menu">
      {pictureUrl ? <img src={pictureUrl} alt="" /> : initial}
    </summary> : <summary>
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.65"
        strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M12 3v3m0 12v3M3 12h3m12 0h3M5.6 5.6l2.1 2.1m8.6 8.6 2.1 2.1M18.4 5.6l-2.1 2.1m-8.6 8.6-2.1 2.1M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8" />
      </svg>
      <span>Controls</span>
      <span className="student-controls-chevron" aria-hidden="true">⌄</span>
    </summary>}
    <div className="student-controls-list" aria-label="Controls">
      {mobile && <strong>Controls</strong>}
      {controlPages.map((entry) => <PageLink key={entry.path} entry={entry} active={page.path === entry.path}
        pendingRequestCount={0} onClick={() => { if (details.current) details.current.open = false }} />)}
    </div>
  </details>
}

type StudentAreaProps = {
  client: SupabaseClient
  user: User
  profile: ProfileDetails
  signingOut: boolean
  signOutError: string
  onSignOut: () => void
  onProfileSaved: (profile: ProfileDetails) => void
}

export function StudentArea({ client, user, profile, signingOut, signOutError, onSignOut, onProfileSaved }: StudentAreaProps) {
  const [page, setPage] = useState(currentStudentPage)
  const [pendingRequestCount, setPendingRequestCount] = useState(0)
  const firstName = profile.full_name.split(/\s+/)[0]
  const initial = firstName.slice(0, 1).toUpperCase()
  const pictureUrl = useProfilePicture(client, user.id)

  useEffect(() => {
    let active = true
    async function loadPendingRequests() {
      const { count, error } = await client.from('borrow_requests')
        .select('id', { count: 'exact', head: true })
        .eq('status', 'pending').neq('borrower_id', user.id)
      if (active && !error) setPendingRequestCount(count ?? 0)
    }
    const refresh = () => { void loadPendingRequests().catch(() => {}) }
    refresh()
    const timer = window.setInterval(refresh, 15_000)
    window.addEventListener('focus', refresh)
    window.addEventListener('borrow-requests-changed', refresh)
    return () => {
      active = false
      window.clearInterval(timer)
      window.removeEventListener('focus', refresh)
      window.removeEventListener('borrow-requests-changed', refresh)
    }
  }, [client, user.id])

  useEffect(() => {
    if (window.location.pathname !== currentStudentPage().path) {
      window.history.replaceState(window.history.state, '', currentStudentPage().path)
    }
    const onPopState = () => setPage(currentStudentPage())
    window.addEventListener('popstate', onPopState)
    return () => window.removeEventListener('popstate', onPopState)
  }, [])

  function navigate(event: MouseEvent<HTMLDivElement>) {
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey ||
      event.shiftKey || event.altKey || !(event.target instanceof Element)) return

    const link = event.target.closest<HTMLAnchorElement>('a[href]')
    if (!link || (link.target && link.target !== '_self') || link.hasAttribute('download')) return
    const url = new URL(link.href)
    const next = pages.find((entry) => entry.path === url.pathname)
    if (!next) return

    event.preventDefault()
    if (next.path === page.path && url.search === window.location.search) return
    window.history.pushState(null, '', `${url.pathname}${url.search}${url.hash}`)
    setPage(next)
    window.scrollTo(0, 0)
  }

  return (
    <NotificationsProvider client={client} studentId={user.id}>
    <div className="student-shell" onClick={navigate}>
      <a className="student-skip" href="#student-main">Skip to content</a>
      <aside className="student-rail">
        <a className="student-brand" href="/home">
          <img src="/favicon.svg" width="38" height="38" alt="" />
          <span>Barrow Buddy<small>CAMPUS EXCHANGE</small></span>
        </a>
        <nav className="student-nav" aria-label="Student pages">
          {primaryPages.map((entry) => <PageLink key={entry.path} entry={entry}
            active={page.path === entry.path} pendingRequestCount={pendingRequestCount} />)}
          <ControlsMenu page={page} initial={initial} pictureUrl={pictureUrl} />
        </nav>
        <div className="student-account-tools">
          <ProfileAvatar initial={initial} pictureUrl={pictureUrl} />
          <a className="student-identity-copy" href="/profile" title={profile.full_name}>
            <span>{profile.full_name}</span><small>CIT student</small>
          </a>
        </div>
      </aside>
      <header className="student-mobile-header">
        <a className="student-brand" href="/home"><img src="/favicon.svg" width="32" height="32" alt="" />Barrow Buddy</a>
        <div className="student-mobile-actions">
          <ControlsMenu page={page} initial={initial} pictureUrl={pictureUrl} mobile />
          <DarkModeToggle />
          <BorrowNotifications count={pendingRequestCount} active={page.path === '/inbox'} />
          <SignOutButton busy={signingOut} onSignOut={onSignOut} />
        </div>
      </header>
      <main className="student-main" id="student-main" tabIndex={-1}>
        <div className="student-top-actions">
          <DarkModeToggle />
          <BorrowNotifications count={pendingRequestCount} active={page.path === '/inbox'} />
          <SignOutButton busy={signingOut} onSignOut={onSignOut} />
        </div>
        {signOutError && <p className="form-error" role="alert">{signOutError}</p>}
        <AdminWarnings client={client} studentId={user.id} />
        {page.path === '/home' && <Home client={client} firstName={firstName} studentId={user.id} />}
        {page.path === '/browse' && <Browse client={client} studentId={user.id} />}
        {page.path === '/post' && <Post client={client} studentId={user.id} />}
        {page.path === '/my-listings' && <MyListings client={client} studentId={user.id} />}
        {page.path === '/messages' && <StudentConversations client={client} studentId={user.id} />}
        {page.path === '/inbox' && <BorrowRequestsPage client={client} studentId={user.id} />}
        {page.path === '/profile' && <StudentProfile client={client} user={user} profile={profile}
          onProfileSaved={onProfileSaved} signingOut={signingOut} />}
        {page.path === '/rating' && <RatingPage client={client} studentId={user.id} />}
      </main>
      <ChatDock client={client} studentId={user.id} />
    </div>
    </NotificationsProvider>
  )
}
