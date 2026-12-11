import { useEffect, useState } from 'react'
import type { SupabaseClient } from '@supabase/supabase-js'
import { Avatar } from './Avatar'
import { ConversationSearch } from './ListingMessages'
import { useDebounced } from './conversationSearch'
import { RowSkeleton } from './Skeleton'
import { ItemPreview, ListingPicture, pictureBucket } from './StudentListings'
import { adminErrorMessage, formatDate } from './adminShared'
import { ReasonDialog } from './AdminReasonDialog'
import { MotionButton } from './MotionButton'

const pageSize = 25

type Account = {
  id: string; full_name: string; email: string; student_id_number: string; program: string
  role: 'student' | 'admin'; created_at: string; last_sign_in_at: string | null
  suspended_at: string | null; suspended_reason: string | null
  listing_count: number; active_loans: number; open_reports: number; total_count: number
}

type AdminListing = {
  id: string; name: string; category: string; image_path: string | null; is_available: boolean
  archived_at: string | null; created_at: string; owner_id: string; owner_name: string
  owner_suspended: boolean; on_loan: boolean; open_reports: number; total_count: number
}

function FilterTabs<T extends string>({ label, options, value, onChange }: {
  label: string; options: readonly (readonly [T, string])[]; value: T; onChange: (value: T) => void
}) {
  return <div className="inbox-filters" role="group" aria-label={label}>
    {options.map(([option, text]) => <button type="button" key={option} aria-pressed={value === option}
      onClick={() => onChange(option)}>{text}</button>)}
  </div>
}

/** Loads one filtered, searchable list from an admin RPC, a page at a time. */
function useAdminList<T extends { total_count: number }>(client: SupabaseClient, rpc: string, search: string,
  filter: string, revision: number) {
  const key = [rpc, search, filter, revision].join('\u0000')
  const [page, setPage] = useState({ key, offset: 0 })
  const offset = page.key === key ? page.offset : 0
  const [result, setResult] = useState<{ key: string; offset: number; rows: T[] | string } | null>(null)

  useEffect(() => {
    let active = true
    void client.rpc(rpc, { p_search: search, p_filter: filter, p_offset: offset, p_limit: pageSize }).then(({ data, error }) => {
      if (!active) return
      setResult((current) => {
        if (error || !Array.isArray(data)) return { key, offset, rows: adminErrorMessage(error, 'Couldn’t load this list.') }
        const previous = offset > 0 && current?.key === key && Array.isArray(current.rows) ? current.rows : []
        return { key, offset, rows: [...previous, ...data as T[]] }
      })
    })
    return () => { active = false }
  }, [client, rpc, search, filter, key, offset])

  // While a new search loads, keep showing the previous results instead of flashing a skeleton.
  const rows: T[] | string = result ? result.rows : 'loading'
  const fresh = result?.key === key
  const total = Array.isArray(rows) ? rows[0]?.total_count ?? 0 : 0
  const loaded = Array.isArray(rows) ? rows.length : 0
  return {
    rows, total, hasMore: fresh && loaded < total, loadingMore: fresh && result.offset < offset,
    loadMore: () => setPage({ key, offset: loaded }),
  }
}

const accountFilters = [['all', 'All'], ['students', 'Students'], ['admins', 'Admins'], ['suspended', 'Deactivated']] as const

export function AdminAccounts({ client, adminId }: { client: SupabaseClient; adminId: string }) {
  const [query, setQuery] = useState('')
  const search = useDebounced(query.trim(), 300)
  const [filter, setFilter] = useState<typeof accountFilters[number][0]>('all')
  const [revision, setRevision] = useState(0)
  const [message, setMessage] = useState('')
  const [messageError, setMessageError] = useState(false)
  const [busy, setBusy] = useState<string | null>(null)
  const [acting, setActing] = useState<'restore' | 'grant' | 'revoke' | null>(null)
  const [suspending, setSuspending] = useState<Account | null>(null)
  const [warning, setWarning] = useState<Account | null>(null)
  const list = useAdminList<Account>(client, 'admin_list_accounts', search, filter, revision)

  async function run(account: Account, rpc: string, args: Record<string, unknown>, done: string) {
    setBusy(account.id)
    setMessage('')
    setMessageError(false)
    try {
      const { error } = await client.rpc(rpc, args)
      if (error) return adminErrorMessage(error, 'Couldn’t update this account.')
      setMessage(done)
      setRevision((value) => value + 1)
      return null
    } catch {
      return 'Couldn’t reach Barrow Buddy. Try again.'
    } finally {
      setBusy(null)
    }
  }

  async function act(account: Account, action: 'restore' | 'grant' | 'revoke') {
    const first = account.full_name.split(/\s+/)[0]
    const prompts = {
      restore: `Reactivate ${account.full_name}'s access? Their listings will show again.`,
      grant: `Make ${account.full_name} a system administrator? They will lose the student pages and get this console.`,
      revoke: `Remove administrator access from ${account.full_name}? They will go back to the student pages.`,
    }
    if (!window.confirm(prompts[action])) return
    setActing(action)
    const failure = action === 'restore'
      ? await run(account, 'admin_set_suspended', { p_profile_id: account.id, p_suspend: false, p_reason: null }, `${first}'s access is reactivated.`)
      : await run(account, 'admin_set_role', { p_profile_id: account.id, p_role: action === 'grant' ? 'admin' : 'student' },
        action === 'grant' ? `${first} is now a system administrator.` : `${first} is a student again.`)
    if (failure) { setMessage(failure); setMessageError(true) }
    setActing(null)
  }

  return <>
    <div className="student-page-heading">
      <p className="student-eyebrow">System administrator</p>
      <h1>Accounts</h1>
      <p>Find CIT accounts, issue rule warnings, deactivate or reactivate access, and manage administrators.</p>
    </div>
    <div className="admin-toolbar">
      <ConversationSearch value={query} onChange={setQuery} label="Search accounts" placeholder="Search name, email, or ID" />
      <FilterTabs label="Account type" options={accountFilters} value={filter} onChange={setFilter} />
    </div>
    {message && <p className={messageError ? 'form-error' : 'student-feedback'}
      role={messageError ? 'alert' : 'status'}>{message}</p>}
    {list.rows === 'loading' && <RowSkeleton label="Loading accounts…" count={4} />}
    {typeof list.rows === 'string' && list.rows !== 'loading' && <div className="student-empty" role="alert">
      <p>{list.rows}</p>
      <button type="button" className="student-secondary" onClick={() => setRevision(revision + 1)}>Try again</button>
    </div>}
    {Array.isArray(list.rows) && (list.rows.length === 0
      ? <p className="student-empty">{search ? 'No accounts match your search.' : 'No accounts here yet.'}</p>
      : <>
        <p className="admin-count student-muted">{list.total} {list.total === 1 ? 'account' : 'accounts'}</p>
        <div className="admin-list">{list.rows.map((account) => {
          const self = account.id === adminId
          return <article className="student-panel admin-row" key={account.id}>
            <Avatar client={client} userId={account.id} name={account.full_name} />
            <div className="admin-row-main">
              <h2>{account.full_name}
                {account.role === 'admin' && <span className="student-pill" data-status="accepted">Admin</span>}
                {account.suspended_at && <span className="student-pill" data-status="declined">Deactivated</span>}
                {self && <span className="student-pill">You</span>}
              </h2>
              <p className="admin-row-sub"><span className="admin-row-email">{account.email}</span>
                <span><span className="admin-nowrap">ID {account.student_id_number}</span> · {account.program}</span></p>
              <p className="admin-row-meta">
                <span>Joined {formatDate(account.created_at)}</span>
                <span>Last sign-in {account.last_sign_in_at ? formatDate(account.last_sign_in_at) : 'never'}</span>
                <span>{account.listing_count} {Number(account.listing_count) === 1 ? 'listing' : 'listings'}</span>
                <span>{account.active_loans} borrowed now</span>
                {Number(account.open_reports) > 0 && <span className="admin-flag">{account.open_reports} open {Number(account.open_reports) === 1 ? 'report' : 'reports'}</span>}
              </p>
              {account.suspended_at && <p className="request-note"><strong>Deactivated {formatDate(account.suspended_at)}:</strong>{' '}
                {account.suspended_reason || 'No reason recorded.'}</p>}
            </div>
            {!self && <div className="admin-row-actions">
              {account.suspended_at
                ? <MotionButton type="button" className="student-primary"
                    busy={busy === account.id && acting === 'restore'} disabled={busy === account.id}
                    busyLabel="Reactivating…" onClick={() => void act(account, 'restore')}>Reactivate</MotionButton>
                : account.role === 'admin'
                  ? <MotionButton type="button" className="student-secondary"
                      busy={busy === account.id && acting === 'revoke'} disabled={busy === account.id}
                      busyLabel="Updating…" onClick={() => void act(account, 'revoke')}>Remove admin</MotionButton>
                  : <>
                    <MotionButton type="button" className="student-secondary"
                      busy={busy === account.id && acting === 'grant'} disabled={busy === account.id}
                      busyLabel="Updating…" onClick={() => void act(account, 'grant')}>Make admin</MotionButton>
                    <button type="button" className="student-secondary" disabled={busy === account.id} onClick={() => setWarning(account)}>Warn</button>
                    <button type="button" className="student-secondary is-danger" disabled={busy === account.id} onClick={() => setSuspending(account)}>Deactivate</button>
                  </>}
            </div>}
          </article>
        })}</div>
        {list.hasMore && <button type="button" className="student-secondary admin-more" disabled={list.loadingMore}
          onClick={list.loadMore}>{list.loadingMore ? 'Loading…' : 'Load more'}</button>}
      </>)}
    {suspending && <ReasonDialog title={`Deactivate ${suspending.full_name}?`} required confirmLabel="Deactivate account"
      body="They won’t be able to borrow, lend, or message, and their listings will be hidden. Their pending requests are cancelled and pending requests for their items are declined. You can reactivate access later."
      onClose={() => setSuspending(null)}
      onConfirm={(reason) => run(suspending, 'admin_set_suspended', { p_profile_id: suspending.id, p_suspend: true, p_reason: reason },
        `${suspending.full_name.split(/\s+/)[0]}'s account is deactivated.`)} />}
    {warning && <ReasonDialog title={`Warn ${warning.full_name}?`} required danger={false} confirmLabel="Issue warning"
      body="Describe the rule violation clearly. The student will see this warning in BarrowBuddy and can acknowledge it. The action will be recorded in the admin activity log."
      onClose={() => setWarning(null)}
      onConfirm={(reason) => run(warning, 'admin_issue_warning', { p_profile_id: warning.id, p_reason: reason },
        `Warning issued to ${warning.full_name}.`)} />}
  </>
}

const listingFilters = [['active', 'Active'], ['reported', 'Reported'], ['removed', 'Removed'], ['all', 'All']] as const

export function AdminListings({ client, adminId }: { client: SupabaseClient; adminId: string }) {
  const [query, setQuery] = useState('')
  const search = useDebounced(query.trim(), 300)
  const [filter, setFilter] = useState<typeof listingFilters[number][0]>('active')
  const [revision, setRevision] = useState(0)
  const [message, setMessage] = useState('')
  const [removing, setRemoving] = useState<AdminListing | null>(null)
  const [viewing, setViewing] = useState<string | null>(null)
  const [pictures, setPictures] = useState<Record<string, string>>({})
  const list = useAdminList<AdminListing>(client, 'admin_list_listings', search, filter, revision)

  useEffect(() => {
    if (!Array.isArray(list.rows)) return
    const paths = list.rows.flatMap((row) => row.image_path && !(row.image_path in pictures) ? [row.image_path] : [])
    if (!paths.length) return
    let active = true
    void client.storage.from(pictureBucket).createSignedUrls(paths, 3600).then(({ data }) => {
      if (!active || !data) return
      const signed = new Map(data.map((entry) => [entry.path, entry.signedUrl]))
      // Record misses too, so a missing picture is not requested again on every render.
      setPictures((current) => ({ ...current, ...Object.fromEntries(paths.map((path) => [path, signed.get(path) || ''])) }))
    })
    return () => { active = false }
  }, [client, list.rows, pictures])

  async function remove(listing: AdminListing, reason: string) {
    setMessage('')
    const { error } = await client.rpc('admin_remove_listing', { p_item_id: listing.id, p_reason: reason || null })
    if (error) return adminErrorMessage(error, 'Couldn’t remove this listing.')
    setMessage(`“${listing.name}” was removed.`)
    setRevision((value) => value + 1)
    return null
  }

  return <>
    <div className="student-page-heading">
      <p className="student-eyebrow">System administrator</p>
      <h1>Listings</h1>
      <p>Every listing on Barrow Buddy, including removed ones. Remove anything that breaks the rules.</p>
    </div>
    <div className="admin-toolbar">
      <ConversationSearch value={query} onChange={setQuery} label="Search listings" placeholder="Search item or owner" />
      <FilterTabs label="Listing status" options={listingFilters} value={filter} onChange={setFilter} />
    </div>
    {message && <p className="student-feedback" role="status">{message}</p>}
    {list.rows === 'loading' && <RowSkeleton label="Loading listings…" avatar={false} count={4} />}
    {typeof list.rows === 'string' && list.rows !== 'loading' && <div className="student-empty" role="alert">
      <p>{list.rows}</p>
      <button type="button" className="student-secondary" onClick={() => setRevision(revision + 1)}>Try again</button>
    </div>}
    {Array.isArray(list.rows) && (list.rows.length === 0
      ? <p className="student-empty">{search ? 'No listings match your search.' : 'No listings here.'}</p>
      : <>
        <p className="admin-count student-muted">{list.total} {list.total === 1 ? 'listing' : 'listings'}</p>
        <div className="admin-list">{list.rows.map((listing) => <article className="student-panel admin-row" key={listing.id}>
          <span className="request-thumb" aria-hidden="true">
            <ListingPicture key={listing.image_path ?? 'none'} name=""
              url={listing.image_path ? pictures[listing.image_path] || undefined : undefined} />
          </span>
          <div className="admin-row-main">
            <h2>{listing.name}
              {listing.archived_at ? <span className="student-pill" data-status="declined">Removed</span>
                : listing.on_loan ? <span className="student-pill" data-status="pending">On loan</span>
                  : <span className="student-pill" data-status={listing.is_available ? 'available' : 'pending'}>
                    {listing.is_available ? 'Available' : 'Unavailable'}</span>}
            </h2>
            <p className="admin-row-sub">{listing.category} · by {listing.owner_name}
              {listing.owner_suspended && <span className="admin-flag"> (suspended)</span>}</p>
            <p className="admin-row-meta">
              <span>Listed {formatDate(listing.created_at)}</span>
              {listing.archived_at && <span>Removed {formatDate(listing.archived_at)}</span>}
              {Number(listing.open_reports) > 0 && <span className="admin-flag">{listing.open_reports} open {Number(listing.open_reports) === 1 ? 'report' : 'reports'}</span>}
            </p>
          </div>
          <div className="admin-row-actions">
            <button type="button" className="student-secondary" onClick={() => setViewing(listing.id)}>View</button>
            {!listing.archived_at && <button type="button" className="student-secondary is-danger" disabled={listing.on_loan}
              title={listing.on_loan ? 'Wait until the item is returned' : undefined}
              onClick={() => setRemoving(listing)}>Remove</button>}
          </div>
        </article>)}</div>
        {list.hasMore && <button type="button" className="student-secondary admin-more" disabled={list.loadingMore}
          onClick={list.loadMore}>{list.loadingMore ? 'Loading…' : 'Load more'}</button>}
      </>)}
    {removing && <ReasonDialog title={`Remove “${removing.name}”?`} required={false} confirmLabel="Remove listing"
      body="The listing disappears for everyone and pending requests for it are declined. The owner keeps their account."
      onClose={() => setRemoving(null)} onConfirm={(reason) => remove(removing, reason)} />}
    {viewing && <ItemPreview client={client} studentId={adminId} itemId={viewing} admin onClose={() => setViewing(null)} />}
  </>
}
