import { useEffect, useState } from 'react'
import type { MouseEvent } from 'react'
import type { SupabaseClient, User } from '@supabase/supabase-js'
import type { ProfileDetails } from './auth'
import { AdminAccounts, AdminListings } from './AdminAccounts'
import { AdminReports } from './Reports'
import { Avatar } from './Avatar'
import { DarkModeToggle } from './DarkModeToggle'
import { SignOutButton } from './SignOutButton'
import { RowSkeleton } from './Skeleton'
import { adminErrorMessage, formatDate, relativeDays } from './adminShared'
import { usePageContent } from './usePageContent'
import './StudentArea.css'

const pages = [
  { name: 'Overview', path: '/admin', icon: 'M4 13h6V4H4z M14 20h6v-9h-6z M14 4h6v3h-6z M4 20h6v-3H4z' },
  { name: 'Accounts', path: '/admin/accounts', icon: 'M16 20v-1.5a3.5 3.5 0 0 0-3.5-3.5h-5A3.5 3.5 0 0 0 4 18.5V20 M10 4a3.5 3.5 0 1 1 0 7 3.5 3.5 0 0 1 0-7 M20 20v-1.5a3.5 3.5 0 0 0-2.5-3.4 M15.5 4.2a3.5 3.5 0 0 1 0 6.6' },
  { name: 'Listings', path: '/admin/listings', icon: 'M20 7 12 3 4 7v10l8 4 8-4z M4 7l8 4 8-4 M12 11v10' },
  { name: 'Reports', path: '/admin/reports', icon: 'M5 21V4 M5 4h11l-2 4 2 4H5' },
  { name: 'Activity log', short: 'Activity', path: '/admin/activity', icon: 'M12 7v5l3 2 M12 3a9 9 0 1 1 0 18 9 9 0 0 1 0-18' },
] as const
type Page = typeof pages[number]

function currentAdminPage(): Page {
  const path = window.location.pathname.replace(/\/$/, '')
  return pages.find((entry) => entry.path === path) ?? pages[0]
}

type Overview = {
  students: number; admins: number; suspended: number; new_this_week: number; active_listings: number
  on_loan: number; overdue: number; pending_requests: number; open_reports: number
}
type OverdueLoan = {
  request_id: string; item_id: string; item_name: string; borrower_id: string; borrower_name: string
  owner_id: string; owner_name: string; due_at: string
}
type AuditEntry = {
  id: number; action: string; details: string | null; created_at: string; admin_name: string | null
  target_profile_id: string | null; target_name: string | null; target_item_id: string | null; item_name: string | null
}

const actionLabels: Record<string, string> = {
  suspend_account: 'Deactivated account', restore_account: 'Reactivated account',
  warn_account: 'Warned student',
  grant_admin: 'Made administrator', revoke_admin: 'Removed administrator',
  remove_listing: 'Removed listing', resolved_report: 'Resolved report', dismissed_report: 'Dismissed report',
  reopen_report: 'Reopened report', resolve_report_remove_listing: 'Resolved report and removed listing',
}

function AuditList({ entries }: { entries: AuditEntry[] }) {
  return <ol className="admin-audit">{entries.map((entry) => <li key={entry.id}>
    <div>
      <strong>{actionLabels[entry.action] ?? entry.action.replaceAll('_', ' ')}</strong>
      {(entry.target_name || entry.item_name) && <span> · {[entry.target_name, entry.item_name && `“${entry.item_name}”`].filter(Boolean).join(', ')}</span>}
      {entry.details && <p className="student-muted">“{entry.details}”</p>}
    </div>
    <small className="student-muted">{entry.admin_name ?? 'Former admin'} · <time dateTime={entry.created_at}>{formatDate(entry.created_at, true)}</time></small>
  </li>)}</ol>
}

function useAudit(client: SupabaseClient, limit: number) {
  const [entries, setEntries] = useState<AuditEntry[] | 'loading' | string>('loading')
  const [revision, setRevision] = useState(0)
  useEffect(() => {
    let active = true
    void client.rpc('admin_audit_entries', { p_limit: limit }).then(({ data, error }) => {
      if (!active) return
      setEntries(error || !Array.isArray(data) ? adminErrorMessage(error, 'Couldn’t load the activity log.') : data as AuditEntry[])
    })
    return () => { active = false }
  }, [client, limit, revision])
  return { entries, retry: () => { setEntries('loading'); setRevision((value) => value + 1) } }
}

function AdminOverview({ client, firstName }: { client: SupabaseClient; firstName: string }) {
  const [stats, setStats] = useState<Overview | 'loading' | string>('loading')
  const [overdue, setOverdue] = useState<OverdueLoan[]>([])
  const audit = useAudit(client, 6)

  useEffect(() => {
    let active = true
    void Promise.all([client.rpc('admin_overview'), client.rpc('admin_overdue_loans')]).then(([summary, loans]) => {
      if (!active) return
      const row = Array.isArray(summary.data) ? summary.data[0] as Overview | undefined : undefined
      setStats(summary.error || !row ? adminErrorMessage(summary.error, 'Couldn’t load the overview.') : row)
      if (Array.isArray(loans.data)) setOverdue(loans.data as OverdueLoan[])
    })
    return () => { active = false }
  }, [client])

  const cards = typeof stats === 'object' ? [
    { label: 'Active students', value: stats.students, note: `${stats.new_this_week} new this week`, href: '/admin/accounts' },
    { label: 'Deactivated', value: stats.suspended, note: `${stats.admins} ${Number(stats.admins) === 1 ? 'administrator' : 'administrators'}`, href: '/admin/accounts', alert: Number(stats.suspended) > 0 },
    { label: 'Active listings', value: stats.active_listings, note: `${stats.pending_requests} pending requests`, href: '/admin/listings' },
    { label: 'On loan', value: stats.on_loan, note: `${stats.overdue} overdue`, href: '/admin', alert: Number(stats.overdue) > 0 },
    { label: 'Open reports', value: stats.open_reports, note: Number(stats.open_reports) ? 'Waiting for review' : 'All caught up', href: '/admin/reports', alert: Number(stats.open_reports) > 0 },
  ] : []

  return <>
    <div className="student-page-heading">
      <p className="student-eyebrow">System administrator</p>
      <h1>Hi, {firstName}</h1>
      <p>Here’s how Barrow Buddy is doing today.</p>
    </div>
    {stats === 'loading' && <RowSkeleton label="Loading overview…" avatar={false} count={2} />}
    {typeof stats === 'string' && stats !== 'loading' && <div className="student-empty" role="alert"><p>{stats}</p></div>}
    {cards.length > 0 && <div className="admin-stats">{cards.map((card) => <a key={card.label} href={card.href}
      className={card.alert ? 'student-panel admin-stat alert' : 'student-panel admin-stat'}>
      <span>{card.label}</span>
      <strong>{Number(card.value).toLocaleString()}</strong>
      <small>{card.note}</small>
    </a>)}</div>}
    {typeof stats === 'object' && <div className="admin-overview-grid">
      <section className="student-panel admin-section" aria-labelledby="overdue-title">
        <h2 id="overdue-title">Overdue loans</h2>
        {overdue.length === 0 ? <p className="student-muted">No overdue loans. Nice.</p>
          : <ul className="admin-overdue">{overdue.map((loan) => <li key={loan.request_id}>
            <div><strong>{loan.item_name}</strong>
              <p className="student-muted">{loan.borrower_name} borrowed from {loan.owner_name}</p></div>
            <span className="request-deadline overdue">{relativeDays(loan.due_at)} late</span>
          </li>)}</ul>}
      </section>
      <section className="student-panel admin-section" aria-labelledby="recent-title">
        <div className="admin-section-head">
          <h2 id="recent-title">Recent admin activity</h2>
          <a href="/admin/activity">View all</a>
        </div>
        {audit.entries === 'loading' ? <RowSkeleton label="Loading activity…" avatar={false} count={2} compact />
          : typeof audit.entries === 'string' ? <p className="student-muted" role="alert">{audit.entries}</p>
            : audit.entries.length === 0 ? <p className="student-muted">No admin actions yet.</p>
              : <AuditList entries={audit.entries} />}
      </section>
    </div>}
  </>
}

function AdminActivity({ client }: { client: SupabaseClient }) {
  const audit = useAudit(client, 200)
  return <>
    <div className="student-page-heading">
      <p className="student-eyebrow">System administrator</p>
      <h1>Activity log</h1>
      <p>Every suspension, role change, listing removal, and report review, newest first.</p>
    </div>
    {audit.entries === 'loading' && <RowSkeleton label="Loading activity…" avatar={false} count={4} />}
    {typeof audit.entries === 'string' && audit.entries !== 'loading' && <div className="student-empty" role="alert">
      <p>{audit.entries}</p>
      <button type="button" className="student-secondary" onClick={audit.retry}>Try again</button>
    </div>}
    {Array.isArray(audit.entries) && (audit.entries.length === 0
      ? <p className="student-empty">No admin actions yet.</p>
      : <section className="student-panel admin-section"><AuditList entries={audit.entries} /></section>)}
  </>
}

type AdminConsoleProps = {
  client: SupabaseClient
  user: User
  profile: ProfileDetails
  signingOut: boolean
  signOutError: string
  onSignOut: () => void
}

/** The system administrator's workspace: accounts, listings, reports, and the audit log. No borrowing. */
export function AdminConsole({ client, user, profile, signingOut, signOutError, onSignOut }: AdminConsoleProps) {
  const [page, setPage] = useState(currentAdminPage)
  const { main, skipToContent } = usePageContent(page.path, `${page.name} | Admin`)
  const [openReportCount, setOpenReportCount] = useState(0)
  const firstName = profile.full_name.split(/\s+/)[0]

  useEffect(() => {
    let active = true
    async function loadReports() {
      const { count, error } = await client.from('reports').select('id', { count: 'exact', head: true }).eq('status', 'open')
      if (active && !error) setOpenReportCount(count ?? 0)
    }
    const refresh = () => { void loadReports().catch(() => {}) }
    refresh()
    const timer = window.setInterval(refresh, 30_000)
    window.addEventListener('focus', refresh)
    window.addEventListener('admin-reports-changed', refresh)
    return () => {
      active = false
      window.clearInterval(timer)
      window.removeEventListener('focus', refresh)
      window.removeEventListener('admin-reports-changed', refresh)
    }
  }, [client])

  useEffect(() => {
    if (window.location.pathname !== currentAdminPage().path) {
      window.history.replaceState(window.history.state, '', currentAdminPage().path)
    }
    const onPopState = () => setPage(currentAdminPage())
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
    if (next.path === page.path) return
    window.history.pushState(null, '', next.path)
    setPage(next)
    window.scrollTo(0, 0)
  }

  return <div className="student-shell admin-shell" onClick={navigate}>
    <a className="student-skip" href="#admin-main" onClick={skipToContent}>Skip to content</a>
    <aside className="student-rail">
      <a className="student-brand" href="/admin">
        <img src="/favicon.svg" width="38" height="38" alt="" />
        <span>Barrow Buddy<small>ADMIN CONSOLE</small></span>
      </a>
      <nav className="student-nav" aria-label="Admin pages">
        {pages.map((entry) => <a href={entry.path} key={entry.path} aria-current={page.path === entry.path ? 'page' : undefined}
          aria-label={entry.path === '/admin/reports' && openReportCount
            ? `${entry.name}, ${openReportCount} open` : entry.name}>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.65"
            strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={entry.icon} /></svg>
          <span className="nav-label" aria-hidden="true">{entry.name}</span>
          <span className="nav-label-short" aria-hidden="true">{'short' in entry ? entry.short : entry.name}</span>
          {entry.path === '/admin/reports' && openReportCount > 0 && <span className="unread-badge" aria-hidden="true">
            {openReportCount > 99 ? '99+' : openReportCount}</span>}
        </a>)}
      </nav>
      <div className="student-account-tools student-profile-shortcut" title={`${profile.full_name}, system administrator`}>
        <Avatar client={client} userId={user.id} name={firstName} />
        <span className="student-identity-copy">
          <span>{profile.full_name}</span><small>Administrator</small>
        </span>
      </div>
    </aside>
    <header className="student-mobile-header">
      <a className="student-brand" href="/admin"><img src="/favicon.svg" width="32" height="32" alt="" />Admin console</a>
      <div className="student-mobile-actions">
        <DarkModeToggle />
        <SignOutButton busy={signingOut} onSignOut={onSignOut} />
      </div>
    </header>
    <main ref={main} className="student-main" id="admin-main" tabIndex={-1}>
      <div className="student-top-actions">
        <DarkModeToggle />
        <SignOutButton busy={signingOut} onSignOut={onSignOut} />
      </div>
      {signOutError && <p className="form-error" role="alert">{signOutError}</p>}
      {page.path === '/admin' && <AdminOverview client={client} firstName={firstName} />}
      {page.path === '/admin/accounts' && <AdminAccounts client={client} adminId={user.id} />}
      {page.path === '/admin/listings' && <AdminListings client={client} adminId={user.id} />}
      {page.path === '/admin/reports' && <AdminReports client={client} adminId={user.id} />}
      {page.path === '/admin/activity' && <AdminActivity client={client} />}
    </main>
  </div>
}
