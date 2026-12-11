import { useEffect, useRef, useState } from 'react'
import type { MouseEvent } from 'react'
import type { SupabaseClient, User } from '@supabase/supabase-js'
import type { ProfileDetails } from './auth'
import { Browse, Home, MyListings, Post } from './StudentListings'
import { BorrowRequestsPage, StudentConversations } from './StudentInbox'
import { StudentProfile } from './StudentProfile'
import { RatingPage } from './Rating'
import { History } from './History'
import { Leaderboard } from './Leaderboard'
import { ChatDock } from './ChatDock'
import { DarkModeToggle } from './DarkModeToggle'
import { SignOutButton } from './SignOutButton'
import { AdminWarnings } from './AdminWarnings'
import { BorrowNotifications } from './BorrowNotifications'
import { NotificationsProvider, UnreadBadge } from './notifications'
import { useProfilePicture } from './profilePicture'
import { usePageContent } from './usePageContent'
import { HandoffConfirmDialog } from './Handoff'
import { readHandoffToken } from './handoffCodes'
import './StudentArea.css'

const pages = [
  { name: 'Home', path: '/home', icon: 'M3 10 12 3l9 7v10H3z M9 20v-7h6v7' },
  { name: 'Browse', path: '/browse', icon: 'M4 4h6v6H4z M14 4h6v6h-6z M4 14h6v6H4z M14 14h6v6h-6z' },
  { name: 'Post', path: '/post', icon: 'M12 5v14M5 12h14' },
  { name: 'My listings', short: 'Listings', path: '/my-listings', icon: 'M20 7 12 3 4 7v10l8 4 8-4z M4 7l8 4 8-4 M12 11v10' },
  { name: 'Conversations', short: 'Chats', path: '/messages', icon: 'M4 4h16v12H9l-5 4z M8 9h8 M8 12h5' },
  { name: 'Borrow requests', short: 'Requests', path: '/inbox', icon: 'M5 5h14v15H5z M8 9h8 M8 13h8 M8 17h5' },
  { name: 'Profile', path: '/profile', icon: 'M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2 M12 3a4 4 0 1 1 0 8 4 4 0 0 1 0-8' },
  { name: 'History', path: '/history', icon: 'M3 12a9 9 0 1 0 3-6.7 M3 4v5h5 M12 7v5l3 2' },
  { name: 'My Rating', short: 'Rating', path: '/rating', icon: 'M12 2l2.9 6 6.6 1-4.8 4.7 1.1 6.6L12 17.2l-5.8 3.1 1.1-6.6L2.5 9l6.6-1z' },
  { name: 'Leaderboards', path: '/leaderboard', icon: 'M8 21h8 M12 17v4 M7 4h10v5a5 5 0 0 1-10 0z M17 5h3v2a3 3 0 0 1-3 3 M7 5H4v2a3 3 0 0 0 3 3' },
] as const

type StudentPage = (typeof pages)[number]
const controls = ['/my-listings', '/profile', '/history', '/rating', '/leaderboard']
const primaryPages = pages.filter((entry) => !controls.includes(entry.path))
const controlPages = pages.filter((entry) => controls.includes(entry.path))

function currentStudentPage() {
  const path = window.location.pathname.replace(/\/$/, '')
  if (path === '/credit') return pages.find((entry) => entry.path === '/rating') ?? pages[0]
  return pages.find((entry) => entry.path === path) ?? pages[0]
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

function ControlsMenu({ page }: { page: StudentPage }) {
  const details = useRef<HTMLDetailsElement>(null)

  useEffect(() => {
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
  }, [])

  return <details ref={details} className="student-controls-menu">
    <summary aria-label="Controls menu" title="Controls">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"
        strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M4 6h16M4 12h16M4 18h16" />
      </svg>
    </summary>
    <div className="student-controls-list" aria-label="Controls">
      <strong>Controls</strong>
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
  // Read a scanned /handoff link before the page effect replaces the URL with a known page.
  const [handoffToken, setHandoffToken] = useState(readHandoffToken)
  const [page, setPage] = useState(currentStudentPage)
  const { main, skipToContent } = usePageContent(page.path, page.name)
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
    if (url.origin !== window.location.origin || url.hash) return
    const next = pages.find((entry) => entry.path === url.pathname)
    if (!next) return

    event.preventDefault()
    if (next.path === page.path && url.search === window.location.search) return
    window.history.pushState(null, '', `${url.pathname}${url.search}`)
    setPage(next)
    window.scrollTo(0, 0)
  }

  return (
    <NotificationsProvider client={client} studentId={user.id}>
    <div className="student-shell" onClick={navigate}>
      <a className="student-skip" href="#student-main" onClick={skipToContent}>Skip to content</a>
      <aside className="student-rail">
        <a className="student-brand student-sidebar-header" href="/home">
          <img src="/favicon.svg" width="32" height="32" alt="" />
          <span>Barrow Buddy<small>CAMPUS EXCHANGE</small></span>
        </a>
        <div className="student-rail-navigation">
          <nav className="student-nav" aria-label="Student pages">
            {primaryPages.map((entry) => <PageLink key={entry.path} entry={entry}
              active={page.path === entry.path} pendingRequestCount={pendingRequestCount} />)}
          </nav>
          <nav className="student-nav student-tools-nav" aria-label="Student tools">
            {controlPages.map((entry) => <PageLink key={entry.path} entry={entry}
              active={page.path === entry.path} pendingRequestCount={pendingRequestCount} />)}
          </nav>
        </div>
        <a className="student-account-tools student-profile-shortcut" href="/profile"
          aria-label={`Open profile for ${profile.full_name}`} title={profile.full_name}>
          <span className="student-initial" aria-hidden="true">
            {pictureUrl ? <img src={pictureUrl} alt="" /> : initial}
          </span>
          <span className="student-identity-copy">
            <span>{profile.full_name}</span><small>CIT student</small>
          </span>
        </a>
      </aside>
      <header className="student-mobile-header">
        <div className="student-mobile-leading">
          <ControlsMenu page={page} />
          <a className="student-brand" href="/home"><img src="/favicon.svg" width="32" height="32" alt="" /><span>Barrow Buddy</span></a>
        </div>
        <div className="student-mobile-actions">
          <DarkModeToggle />
          <BorrowNotifications client={client} studentId={user.id} count={pendingRequestCount} />
          <SignOutButton busy={signingOut} onSignOut={onSignOut} />
        </div>
        {signOutError && <p className="form-error student-mobile-signout-error" role="alert">{signOutError}</p>}
      </header>
      <main ref={main} className="student-main" id="student-main" tabIndex={-1}>
        <div className="student-top-actions">
          <DarkModeToggle />
          <BorrowNotifications client={client} studentId={user.id} count={pendingRequestCount} />
          <SignOutButton busy={signingOut} onSignOut={onSignOut} />
        </div>
        {signOutError && <p className="form-error student-desktop-signout-error" role="alert">{signOutError}</p>}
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
        {page.path === '/history' && <History client={client} studentId={user.id} />}
        {page.path === '/leaderboard' && <Leaderboard client={client} studentId={user.id} />}
      </main>
      <ChatDock client={client} studentId={user.id} />
      {handoffToken && <HandoffConfirmDialog client={client} token={handoffToken} onClose={() => setHandoffToken(null)} />}
    </div>
    </NotificationsProvider>
  )
}
