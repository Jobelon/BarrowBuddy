import { useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import type { SupabaseClient } from '@supabase/supabase-js'
import { ListingConversations } from './ListingMessages'
import { ListingPicture, pictureBucket } from './StudentListings'
import { RowSkeleton } from './Skeleton'
import { ReportButton } from './Reports'
import { useNotifications } from './notificationContext'
import { Avatar } from './Avatar'
import { ProfileRatingLine, RatingPanel } from './Ratings'
import type { RatingKind } from './Ratings'

type BorrowRequest = {
  id: string
  borrower_id: string
  created_at: string
  item_id: string
  accepted_at: string | null
  returned_at: string | null
  due_at: string | null
  requested_start_at: string | null
  requested_end_at: string | null
  meetup_spot: string | null
  borrower_note: string | null
  status: 'pending' | 'accepted' | 'declined' | 'cancelled' | 'returned'
  item: {
    name: string; owner_id: string; description: string; category: string
    image_path: string | null; is_available: boolean
  } | null
}
type Action = 'accept' | 'decline' | 'cancel' | 'return'
const actionLabels: Record<Action, string> = {
  accept: 'Approve', decline: 'Decline', cancel: 'Cancel request', return: 'Mark returned',
}
const pageSize = 12

type StatusView = 'all' | 'pending' | 'active' | 'past'
const statusViews: Record<StatusView, { label: string; statuses: BorrowRequest['status'][] }> = {
  all: { label: 'All', statuses: [] },
  pending: { label: 'Pending', statuses: ['pending'] },
  active: { label: 'On loan', statuses: ['accepted'] },
  past: { label: 'Past', statuses: ['returned', 'declined', 'cancelled'] },
}
const statusLabels: Record<BorrowRequest['status'], string> = {
  pending: 'Pending', accepted: 'On loan', declined: 'Declined', cancelled: 'Cancelled', returned: 'Returned',
}

function emptyMessage(direction: 'received' | 'sent', view: StatusView) {
  if (view === 'pending') return direction === 'received' ? 'No requests waiting for you.' : 'None of your requests are waiting.'
  if (view === 'active') return direction === 'received' ? 'None of your items are on loan.' : 'You aren’t borrowing anything right now.'
  if (view === 'past') return 'No past requests yet.'
  return direction === 'received' ? 'No one has asked to borrow your items yet.' : 'You haven’t requested anything yet.'
}

const sameYear = (date: Date) => date.getFullYear() === new Date().getFullYear()
function shortDate(value: string) {
  const date = new Date(value)
  return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric', ...(sameYear(date) ? {} : { year: 'numeric' }) })
}
function dueDate(value: string) {
  const date = new Date(value)
  return date.toLocaleString(undefined, { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })
}
function borrowPeriod(startValue: string, endValue: string) {
  const start = new Date(startValue)
  const end = new Date(endValue)
  const days = Math.max(1, Math.round((new Date(end.toDateString()).getTime() - new Date(start.toDateString()).getTime()) / 86_400_000) + 1)
  return `${shortDate(startValue)} – ${shortDate(endValue)} · ${days} ${days === 1 ? 'day' : 'days'}`
}

export function StudentConversations({ client, studentId }: {
  client: SupabaseClient; studentId: string
}) {
  return (
    <>
      <div className="student-page-heading">
        <p className="student-eyebrow">Your activity</p>
        <h1>Conversations</h1>
        <p>Chat privately with other CIT students about listings and pickup details.</p>
      </div>
      <ListingConversations client={client} studentId={studentId} />
    </>
  )
}

export function BorrowRequestsPage({ client, studentId }: { client: SupabaseClient; studentId: string }) {
  return <>
    <div className="student-page-heading">
      <p className="student-eyebrow">Your activity</p>
      <h1>Borrow requests</h1>
      <p>Review and manage requests you’ve sent or received.</p>
    </div>
    <BorrowRequests client={client} studentId={studentId} />
  </>
}

function BorrowRequests({ client, studentId }: { client: SupabaseClient; studentId: string }) {
  const [direction, setDirection] = useState<'received' | 'sent'>('received')
  const [view, setView] = useState<StatusView>('all')
  const [page, setPage] = useState(0)
  const [revision, setRevision] = useState(0)
  const [result, setResult] = useState<BorrowRequest[] | 'loading' | 'error'>('loading')
  const [names, setNames] = useState<Record<string, string>>({})
  const [pictures, setPictures] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [open, setOpen] = useState<BorrowRequest | null>(null)
  const [currentTime, setCurrentTime] = useState(() => Date.now())
  // Which ratings this student has already given for the returned requests on screen. It belongs to one
  // loaded list, so it reads as "not loaded yet" (null) whenever the list changes.
  const [ratedFor, setRatedFor] = useState<{ source: BorrowRequest[]; kinds: Record<string, RatingKind[]> } | null>(null)
  const [ratingRevision, setRatingRevision] = useState(0)
  const rated = Array.isArray(result) && ratedFor?.source === result ? ratedFor.kinds : null
  const received = direction === 'received'

  useEffect(() => {
    const timer = window.setInterval(() => setCurrentTime(Date.now()), 60_000)
    return () => window.clearInterval(timer)
  }, [])

  useEffect(() => {
    let active = true
    async function load() {
      setResult('loading')
      const start = page * pageSize
      let query = client.from('borrow_requests').select('id, item_id, borrower_id, created_at, accepted_at, returned_at, due_at, requested_start_at, requested_end_at, meetup_spot, borrower_note, status, item:items(name, owner_id, description, category, image_path, is_available)')
        .order('created_at', { ascending: false }).order('id').range(start, start + pageSize)
      if (view !== 'all') query = query.in('status', statusViews[view].statuses)
      try {
        const { data, error } = await (received ? query.neq('borrower_id', studentId) : query.eq('borrower_id', studentId))
          .overrideTypes<BorrowRequest[], { merge: false }>()
        if (!active) return
        setResult(error || !data ? 'error' : data)
        if (!data?.length) return
        const paths = [...new Set(data.flatMap((request) => request.item?.image_path ? [request.item.image_path] : []))]
        if (paths.length) void client.storage.from(pictureBucket).createSignedUrls(paths, 3600).then(({ data: signed }) => {
          if (active && signed) setPictures(Object.fromEntries(signed.flatMap((entry) =>
            entry.path && entry.signedUrl ? [[entry.path, entry.signedUrl]] : [])))
        }, () => {})
        const ids = new Set(data.slice(0, pageSize).map((request) => received ? request.borrower_id : request.item?.owner_id))
        ids.delete(undefined)
        const results = await Promise.allSettled([...ids].map(async (id) => {
          const { data: name } = await client.rpc('get_profile_name', { p_profile_id: id })
          return [id, name] as const
        }))
        if (active) {
          const resolved: Record<string, string> = {}
          for (const lookup of results) {
            if (lookup.status !== 'fulfilled') continue
            const [id, name] = lookup.value
            if (id && typeof name === 'string') resolved[id] = name
          }
          setNames(resolved)
        }
      } catch {
        if (active) setResult('error')
      }
    }
    void load()
    return () => { active = false }
  }, [client, studentId, received, revision, page, view])

  useEffect(() => {
    if (!Array.isArray(result)) return
    const ids = result.slice(0, pageSize).filter((request) => request.status === 'returned').map((request) => request.id)
    if (!ids.length) return
    let active = true
    void client.from('ratings').select('request_id, kind').in('request_id', ids)
      .overrideTypes<{ request_id: string; kind: RatingKind }[], { merge: false }>()
      .then(({ data, error }) => {
        if (!active || error || !data) return
        const next: Record<string, RatingKind[]> = {}
        for (const row of data) (next[row.request_id] ??= []).push(row.kind)
        setRatedFor({ source: result, kinds: next })
      }, () => {})
    return () => { active = false }
  }, [client, result, ratingRevision])

  async function updateRequest(request: BorrowRequest, action: Action, extra: ActionExtra = {}) {
    if (busy) return
    setBusy(true)
    setError('')
    setMessage('')
    try {
      const { error } = action === 'accept'
        ? await client.rpc('accept_borrow_request', { p_request_id: request.id, p_due_at: extra.dueAt ?? null })
        : await client.rpc('update_borrow_request', { p_request_id: request.id, p_action: action })
      if (error) throw error
      window.dispatchEvent(new Event('borrow-requests-changed'))
      const notice = noticeFor(request, action, extra)
      if (!notice) { setMessage('Request updated.'); return }
      const { error: noticeError } = await client.rpc('send_listing_message', {
        p_item_id: request.item_id, p_borrower_id: request.borrower_id,
        p_message_id: crypto.randomUUID(), p_body: notice,
      })
      setMessage(noticeError ? 'Request updated, but we couldn’t message the borrower. Let them know in Conversations.'
        : 'Request updated. The borrower was notified in Conversations.')
    } catch {
      setError('Couldn’t update this request. Check its current status and try again.')
    } finally {
      setRevision((value) => value + 1)
      setBusy(false)
    }
  }

  return (
    <div>
      {open && <RequestDetails request={open} received={received} client={client}
        name={names[received ? open.borrower_id : open.item?.owner_id ?? ''] ?? ''} busy={busy}
        actions={actionsFor(open, received)} onAction={(action, extra) => { setOpen(null); void updateRequest(open, action, extra) }}
        onRated={() => setRatingRevision((value) => value + 1)} onClose={() => setOpen(null)} />}
      <div className="request-toolbar">
        <div className="inbox-filters" aria-label="Request direction" role="group">
          {(['received', 'sent'] as const).map((option) => (
            <button type="button" key={option} aria-pressed={direction === option} disabled={busy} onClick={() => {
              setDirection(option)
              setPage(0)
              setError('')
              setMessage('')
            }}>{option === 'received' ? 'Received' : 'Sent'}</button>
          ))}
        </div>
        <div className="listing-filters request-status-filters" role="group" aria-label="Request status">
          {(Object.keys(statusViews) as StatusView[]).map((option) => (
            <button type="button" key={option} className="student-secondary" aria-pressed={view === option} disabled={busy}
              onClick={() => { setView(option); setPage(0) }}>{statusViews[option].label}</button>
          ))}
        </div>
      </div>
      {error && <p className="form-error" role="alert">{error}</p>}
      {message && <p className="student-feedback" role="status">{message}</p>}
      {result === 'loading' && <RowSkeleton label="Loading requests…" avatar={false} count={3} />}
      {result === 'error' && <div className="student-empty" role="alert">
        <p>Couldn’t load requests.</p>
        <button className="student-secondary" onClick={() => setRevision(revision + 1)}>Try again</button>
      </div>}
      {Array.isArray(result) && <>
        {!result.length && <div className="student-empty">
          <p>{emptyMessage(direction, view)}</p>
          {direction === 'sent' && view === 'all' && <a className="student-primary" href="/browse">Browse items</a>}
        </div>}
        <div className="request-list">
          {result.slice(0, pageSize).map((request) => {
            const otherStudent = received ? request.borrower_id : request.item?.owner_id
            const name = otherStudent && names[otherStudent]
            const actions = actionsFor(request, received)
            const overdue = request.status === 'accepted' && request.due_at && new Date(request.due_at).getTime() < currentTime
            return (
              <article className={`student-panel request-row${request.status === 'pending' && received ? ' needs-action' : ''}`} key={request.id}>
                <span className="request-thumb" aria-hidden="true">
                  <ListingPicture key={request.item?.image_path ?? 'none'}
                    url={request.item?.image_path ? pictures[request.item.image_path] : undefined} name="" />
                </span>
                <button type="button" className="request-open" aria-haspopup="dialog" onClick={() => setOpen(request)}>
                  <span className="request-title">
                    <h2>{request.item?.name ?? 'Borrow request'}</h2>
                    <span className="student-pill" data-status={overdue ? 'declined' : request.status}>
                      {overdue ? 'Overdue' : statusLabels[request.status]}</span>
                  </span>
                  <span className="request-person">
                    {name ? `${received ? 'From' : 'To'} ${name} · ` : ''}Requested {shortDate(request.created_at)}
                  </span>
                  {request.status === 'accepted' && request.due_at
                    ? <span className={overdue ? 'request-deadline overdue' : 'request-deadline'}>Return by {dueDate(request.due_at)}</span>
                    : request.status === 'returned' && request.returned_at
                      ? <span className="request-deadline">Returned {shortDate(request.returned_at)}</span>
                      : request.requested_start_at && request.requested_end_at &&
                        <span className="request-deadline">{borrowPeriod(request.requested_start_at, request.requested_end_at)}</span>}
                  {request.meetup_spot && request.status !== 'returned' &&
                    <span className="request-deadline request-meetup">Meetup: {request.meetup_spot}</span>}
                </button>
                {actions.length > 0 && <div className="student-actions request-row-actions">
                  <RequestActions request={request} actions={actions} busy={busy} onReview={() => setOpen(request)}
                    onAction={(action, extra) => void updateRequest(request, action, extra)} />
                </div>}
                {request.status === 'returned' && needsRating(request.id, received, rated) &&
                  <div className="student-actions request-row-actions">
                    <button type="button" className="student-secondary" aria-haspopup="dialog"
                      onClick={() => setOpen(request)}>Leave a rating</button>
                  </div>}
              </article>
            )
          })}
        </div>
        {(page > 0 || result.length > pageSize) && <div className="student-actions student-pagination">
          <button className="student-secondary" disabled={page === 0 || busy} onClick={() => setPage(page - 1)}>Previous</button>
          <span>Page {page + 1}</span>
          <button className="student-secondary" disabled={result.length <= pageSize || busy} onClick={() => setPage(page + 1)}>Next</button>
        </div>}
      </>}
    </div>
  )
}

/** The owner rates the borrower; the borrower rates the owner and the item. */
function needsRating(requestId: string, received: boolean, rated: Record<string, RatingKind[]> | null) {
  if (!rated) return false
  const expected: RatingKind[] = received ? ['borrower'] : ['lender', 'item']
  return expected.some((kind) => !rated[requestId]?.includes(kind))
}

function actionsFor(request: BorrowRequest, received: boolean): Action[] {
  if (request.status === 'pending') return received ? ['accept', 'decline'] : ['cancel']
  return received && request.status === 'accepted' ? ['return'] : []
}

type ActionExtra = { dueAt?: string; note?: string }

function noticeFor(request: BorrowRequest, action: Action, extra: ActionExtra) {
  const item = request.item?.name ?? 'this item'
  if (action === 'decline') {
    const note = extra.note?.trim()
    return `Your borrow request for ${item} was declined.${note ? `\n\nNote from the owner: ${note}` : ''}`.slice(0, 1000)
  }
  if (action === 'accept') {
    const due = extra.dueAt ?? request.requested_end_at
    return `Your borrow request for ${item} was accepted.${due
      ? ` Please return it by ${new Date(due).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}.` : ''}${
      request.meetup_spot ? ` Meetup: ${request.meetup_spot}.` : ''}`
  }
  return null
}

function RequestActions({ request, actions, busy, onAction, onReview }: {
  request: BorrowRequest; actions: Action[]; busy: boolean; onAction: (action: Action, extra?: ActionExtra) => void
  /** In the list, approving first opens the full request so the owner reviews it. */
  onReview?: () => void
}) {
  return <>{actions.map((action) => action === 'accept' && onReview
    ? <button key={action} type="button" className="student-primary" disabled={busy} aria-haspopup="dialog"
      onClick={onReview}>Review request</button>
    : action === 'accept'
    ? <AcceptRequestForm key={action} request={request} busy={busy} onAccept={(dueAt) => onAction('accept', { dueAt })} />
    : action === 'decline'
      ? <DeclineRequestForm key={action} busy={busy} onDecline={(note) => onAction('decline', { note })} />
      : <button key={action} type="button" disabled={busy}
        className={action === 'return' ? 'student-primary' : 'student-secondary'}
        onClick={() => onAction(action)}>{actionLabels[action]}</button>)}</>
}

function DeclineRequestForm({ busy, onDecline }: { busy: boolean; onDecline: (note: string) => void }) {
  const [open, setOpen] = useState(false)
  if (!open) return <button type="button" className="student-secondary is-danger" disabled={busy}
    aria-expanded={false} onClick={() => setOpen(true)}>{actionLabels.decline}</button>
  return <form className="request-decline" onSubmit={(event) => {
    event.preventDefault()
    onDecline(String(new FormData(event.currentTarget).get('note') ?? ''))
  }}>
    <label><span>Note to the borrower <span className="student-muted">(optional)</span></span>
      <textarea name="note" rows={2} maxLength={500} autoFocus disabled={busy}
        placeholder="e.g. Sorry, I need it that week. Try again next month!" /></label>
    <div className="student-actions">
      <button type="submit" className="student-danger" disabled={busy}>Decline request</button>
      <button type="button" className="student-secondary" disabled={busy} onClick={() => setOpen(false)}>Keep it</button>
    </div>
  </form>
}

const statusNotes: Record<'received' | 'sent', Record<BorrowRequest['status'], string>> = {
  received: {
    pending: 'Check the details below, then approve with a return deadline or decline.',
    accepted: 'On loan. Mark it returned once you get the item back.',
    declined: 'You declined this request.', cancelled: 'The borrower cancelled this request.',
    returned: 'The item has been returned.',
  },
  sent: {
    pending: 'Waiting for the owner to respond.', accepted: 'Approved. Message the owner to arrange pickup.',
    declined: 'The owner declined this request.', cancelled: 'You cancelled this request.',
    returned: 'You returned this item. Thanks!',
  },
}

function RequestDetails({ request, received, client, name, busy, actions, onAction, onRated, onClose }: {
  request: BorrowRequest; received: boolean; client: SupabaseClient; name: string
  busy: boolean; actions: Action[]; onAction: (action: Action, extra?: ActionExtra) => void
  onRated: () => void; onClose: () => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const { openChat } = useNotifications()
  const [imageUrl, setImageUrl] = useState<string>()
  const item = request.item
  const person = name || 'CIT student'
  const date = (value: string) => new Date(value).toLocaleDateString(undefined, { dateStyle: 'medium' })
  const period = request.requested_start_at && request.requested_end_at
    ? borrowPeriod(request.requested_start_at, request.requested_end_at) : null

  useEffect(() => { dialog.current?.showModal() }, [])
  useEffect(() => {
    const path = item?.image_path
    if (!path) return
    let active = true
    client.storage.from(pictureBucket).createSignedUrl(path, 3600)
      .then(({ data }) => { if (active && data) setImageUrl(data.signedUrl) }, () => {})
    return () => { active = false }
  }, [client, item?.image_path])

  return (
    <dialog ref={dialog} className="listing-dialog" aria-labelledby="request-detail-title" onClose={onClose}
      onClick={(event) => { if (event.target === event.currentTarget) dialog.current?.close() }}>
      <div className="listing-dialog-inner">
        <button className="listing-dialog-close" type="button" aria-label="Close request details"
          onClick={() => dialog.current?.close()}>×</button>
        <ListingPicture key={imageUrl} url={imageUrl} name={item?.name ?? 'Item'} />
        <div className="listing-detail">
          <div className="listing-tags">
            {item && <span className="student-pill">{item.category}</span>}
            <span className="student-pill" data-status={request.status}>{request.status}</span>
          </div>
          <h2 id="request-detail-title">{item?.name ?? 'Borrow request'}</h2>
          <p className="listing-detail-description">{item?.description || 'No description provided.'}</p>
          <p className="student-muted">{statusNotes[received ? 'received' : 'sent'][request.status]}</p>
          <section className="borrow-review request-review" aria-labelledby="request-review-title">
            <h3 id="request-review-title">{received && request.status === 'pending' ? 'Review this request' : 'Request details'}</h3>
            <div className="listing-detail-owner">
              <Avatar client={client} userId={received ? request.borrower_id : item?.owner_id} name={person} />
              <div>
                <strong>{person}</strong>
                <p className="student-muted">{received ? 'Wants to borrow your item' : 'Owner'} · Verified CIT student</p>
                <ProfileRatingLine client={client} profileId={received ? request.borrower_id : item?.owner_id}
                  role={received ? 'borrower' : 'lender'} />
              </div>
            </div>
            <dl>
              {period && <div><dt>{request.status === 'pending' ? 'Wants it' : 'Borrowing'}</dt><dd>{period}</dd></div>}
              {request.meetup_spot && <div><dt>Meetup</dt><dd>{request.meetup_spot}</dd></div>}
              {request.borrower_note && <div><dt>{received ? 'Their note' : 'Your note'}</dt><dd>{request.borrower_note}</dd></div>}
              <div><dt>Requested</dt><dd>{date(request.created_at)}</dd></div>
              {request.accepted_at && <div><dt>Approved</dt><dd>{date(request.accepted_at)}</dd></div>}
              {request.due_at && <div><dt>Return deadline</dt><dd>{date(request.due_at)}</dd></div>}
              {request.returned_at && <div><dt>Returned</dt><dd>{date(request.returned_at)}</dd></div>}
            </dl>
          </section>
          {request.status === 'returned' && <RatingPanel client={client} requestId={request.id} received={received}
            person={person} itemName={item?.name ?? 'this item'} onRated={onRated} />}
          <div className="student-actions listing-detail-actions">
            <RequestActions request={request} actions={actions} busy={busy} onAction={onAction} />
            {item && <button type="button" className="student-secondary" onClick={() => {
              openChat({
                id: `${request.item_id}:${request.borrower_id}`, item_id: request.item_id, borrower_id: request.borrower_id,
                item: { name: item.name, owner_id: item.owner_id, category: item.category, description: item.description, is_available: item.is_available },
                other_name: name || null, last_message: null, activity_at: request.created_at, total_count: 0,
              })
              dialog.current?.close()
            }}>Message {person.split(/\s+/)[0]}</button>}
          </div>
          <div className="listing-detail-report">
            <ReportButton client={client} itemId={received ? undefined : request.item_id}
              userId={received ? request.borrower_id : item?.owner_id} subject={person} />
          </div>
        </div>
      </div>
    </dialog>
  )
}

function localDateTimeInput(date: Date) {
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60_000)
  return local.toISOString().slice(0, 16)
}

/** The borrower's proposed return date, or one week from now at 5 PM when they didn't propose one. */
function suggestedDeadline(request: BorrowRequest) {
  const proposed = request.requested_end_at ? new Date(request.requested_end_at) : null
  if (proposed && proposed.getTime() > Date.now()) return proposed
  const fallback = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000)
  fallback.setHours(17, 0, 0, 0)
  return fallback
}

function AcceptRequestForm({ request, busy, onAccept }: {
  request: BorrowRequest; busy: boolean; onAccept: (dueAt: string) => void
}) {
  const [error, setError] = useState('')
  const [limits] = useState(() => ({
    suggested: localDateTimeInput(suggestedDeadline(request)),
    min: localDateTimeInput(new Date()),
    max: localDateTimeInput(new Date(Date.now() + 90 * 24 * 60 * 60 * 1000)),
  }))

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const value = String(new FormData(event.currentTarget).get('due_at') ?? '')
    const deadline = new Date(value)
    setError('')
    if (!value || !Number.isFinite(deadline.getTime()) || deadline.getTime() <= Date.now() ||
      deadline.getTime() > Date.now() + 90 * 24 * 60 * 60 * 1000) {
      setError('Choose a return deadline within the next 90 days.')
      return
    }
    onAccept(deadline.toISOString())
  }

  return <form className="request-approval" onSubmit={submit}>
    <label><span>Return deadline <span className="student-muted">{request.requested_end_at
      ? '(the borrower’s proposed date)' : '(suggested: one week)'}</span></span>
      <input name="due_at" type="datetime-local" required disabled={busy} defaultValue={limits.suggested}
        min={limits.min} max={limits.max} /></label>
    <button type="submit" className="student-primary" disabled={busy}>Approve request</button>
    {error && <p className="form-error" role="alert">{error}</p>}
  </form>
}
