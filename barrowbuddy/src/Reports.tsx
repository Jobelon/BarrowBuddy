import { useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import type { SupabaseClient } from '@supabase/supabase-js'
import { RowSkeleton } from './Skeleton'
import { ItemPreview } from './StudentListings'
import { ReasonDialog } from './AdminReasonDialog'
import { MotionButton } from './MotionButton'

const reasons = [
  ['scam', 'Scam or fraud'],
  ['inappropriate', 'Inappropriate content'],
  ['harassment', 'Harassment or rude behavior'],
  ['not_returned', 'Item not returned'],
  ['damaged', 'Item damaged or not as described'],
  ['spam', 'Spam or fake listing'],
  ['other', 'Something else'],
] as const
type Reason = typeof reasons[number][0]
const reasonLabel = Object.fromEntries(reasons) as Record<Reason, string>

type Report = {
  id: string; reporter_id: string; item_id: string | null; reported_user_id: string | null
  reason: Reason; details: string | null; status: 'open' | 'resolved' | 'dismissed'
  admin_note: string | null; created_at: string; reviewed_at: string | null
  item: { name: string; owner_id: string; archived_at: string | null } | null
}

/** A small "Report" button that opens a form for reporting a listing and/or a student. */
export function ReportButton({ client, itemId, userId, subject, variant = 'button' }: {
  client: SupabaseClient; itemId?: string; userId?: string; subject: string
  /** `icon` is a flag-only button for tight headers, such as a chat window's. */
  variant?: 'button' | 'icon'
}) {
  const [open, setOpen] = useState(false)
  if (!itemId && !userId) return null
  return <>
    {variant === 'icon' ? <button type="button" className="chat-window-item chat-window-report" aria-haspopup="dialog"
      aria-label={`Report ${subject}`} title="Report" onClick={() => setOpen(true)}>
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"
        strokeLinejoin="round" aria-hidden="true"><path d="M5 21V4 M5 4h11l-2 4 2 4H5" /></svg>
    </button> : <button type="button" className="report-button" aria-haspopup="dialog" onClick={() => setOpen(true)}>
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"
        strokeLinejoin="round" aria-hidden="true"><path d="M5 21V4 M5 4h11l-2 4 2 4H5" /></svg>
      Report
    </button>}
    {open && <ReportDialog client={client} itemId={itemId} userId={userId} subject={subject} onClose={() => setOpen(false)} />}
  </>
}

function ReportDialog({ client, itemId, userId, subject, onClose }: {
  client: SupabaseClient; itemId?: string; userId?: string; subject: string; onClose: () => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [target, setTarget] = useState<'item' | 'user'>(itemId ? 'item' : 'user')
  const [state, setState] = useState<'idle' | 'sending' | 'sent'>('idle')
  const [error, setError] = useState('')

  useEffect(() => { dialog.current?.showModal() }, [])

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (state !== 'idle') return
    const values = new FormData(event.currentTarget)
    const reason = String(values.get('reason') ?? '')
    const details = String(values.get('details') ?? '').trim()
    if (!reason) {
      setError('Choose a reason for the report.')
      return
    }
    setState('sending')
    setError('')
    try {
      const { error } = await client.from('reports').insert({
        item_id: target === 'item' ? itemId ?? null : null,
        reported_user_id: target === 'user' ? userId ?? null : null,
        reason, details: details || null,
      })
      if (!error || error.code === '23505') {
        setState('sent')
        return
      }
      setError(error.code === '42P01' || error.code === 'PGRST205'
        ? 'Reporting isn’t set up on the server yet. Please tell a system administrator.'
        : 'Couldn’t send the report. Try again.')
    } catch {
      setError('Couldn’t send the report. Try again.')
    } finally {
      setState((current) => current === 'sending' ? 'idle' : current)
    }
  }

  return <dialog ref={dialog} className="listing-dialog report-dialog" aria-labelledby="report-title" onClose={onClose}
    onCancel={(event) => { if (state === 'sending') event.preventDefault() }}
    onClick={(event) => { if (state !== 'sending' && event.target === event.currentTarget) dialog.current?.close() }}>
    <div className="report-dialog-inner">
      <button className="listing-dialog-close" type="button" aria-label="Close report" disabled={state === 'sending'}
        onClick={() => dialog.current?.close()}>×</button>
      {state === 'sent' ? <div className="report-sent" role="status">
        <h2 id="report-title">Thanks for letting us know</h2>
        <p className="student-muted">A system administrator will review your report. You can keep using Barrow Buddy as usual.</p>
        <button type="button" className="student-primary" onClick={() => dialog.current?.close()}>Done</button>
      </div> : <form onSubmit={(event) => void submit(event)}>
        <h2 id="report-title">Report a problem</h2>
        <p className="student-muted">Reports are private. The person you report won’t see who sent it.</p>
        {itemId && userId && <fieldset className="report-target">
          <legend>What are you reporting?</legend>
          <label><input type="radio" name="target" checked={target === 'item'} onChange={() => setTarget('item')} />This listing</label>
          <label><input type="radio" name="target" checked={target === 'user'} onChange={() => setTarget('user')} />{subject}</label>
        </fieldset>}
        <fieldset className="report-reasons">
          <legend>Reason</legend>
          {reasons.map(([value, label]) => <label key={value}>
            <input type="radio" name="reason" value={value} required disabled={state !== 'idle'} />{label}
          </label>)}
        </fieldset>
        <label className="report-details"><span>Details <span className="student-muted">(optional)</span></span>
          <textarea name="details" rows={3} maxLength={1000} disabled={state !== 'idle'}
            placeholder="What happened? Include dates or anything that helps." /></label>
        {error && <p className="form-error" role="alert">{error}</p>}
        <div className="student-actions">
          <MotionButton type="submit" className="student-danger" busy={state === 'sending'}
            busyLabel="Sending…">Send report</MotionButton>
          <button type="button" className="student-secondary" disabled={state === 'sending'}
            onClick={() => dialog.current?.close()}>Cancel</button>
        </div>
      </form>}
    </div>
  </dialog>
}

export function AdminReports({ client, adminId }: { client: SupabaseClient; adminId: string }) {
  const [status, setStatus] = useState<Report['status']>('open')
  const [revision, setRevision] = useState(0)
  const [result, setResult] = useState<Report[] | 'loading' | 'error'>('loading')
  const [names, setNames] = useState<Record<string, string>>({})
  const [viewing, setViewing] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [busyAction, setBusyAction] = useState<'resolved' | 'dismissed' | 'open' | 'remove' | null>(null)
  const [message, setMessage] = useState('')
  const [messageError, setMessageError] = useState(false)
  const [accountAction, setAccountAction] = useState<{ report: Report; action: 'warn' | 'suspend' } | null>(null)

  useEffect(() => {
    let active = true
    async function load() {
      const { data, error } = await client.rpc('admin_list_reports', { p_status: status })
        .select('id, reporter_id, item_id, reported_user_id, reason, details, status, admin_note, created_at, reviewed_at, item:items(name, owner_id, archived_at)')
        .order('created_at', { ascending: status === 'open' }).limit(100)
        .overrideTypes<Report[], { merge: false }>()
      if (!active) return
      if (error || !Array.isArray(data)) {
        setResult('error')
        return
      }
      const reports: Report[] = data
      setResult(reports)
      const ids = [...new Set(reports.flatMap((report) => [report.reporter_id, report.reported_user_id ?? '']).filter(Boolean))]
      const lookups = await Promise.allSettled(ids.map(async (id) => {
        const { data: name } = await client.rpc('get_profile_name', { p_profile_id: id })
        return [id, typeof name === 'string' ? name : ''] as const
      }))
      if (active) setNames(Object.fromEntries(lookups.flatMap((lookup) => lookup.status === 'fulfilled' ? [lookup.value] : [])))
    }
    void load().catch(() => { if (active) setResult('error') })
    return () => { active = false }
  }, [client, status, revision])

  async function review(report: Report, next: Report['status'], note: string, removeListing = false) {
    if (busy) return
    setBusy(report.id)
    setBusyAction(removeListing ? 'remove' : next)
    setMessage('')
    setMessageError(false)
    try {
      const { error } = await client.rpc('review_report', {
        p_report_id: report.id, p_status: next, p_note: note, p_remove_listing: removeListing,
      })
      if (error) throw error
      setMessage(removeListing ? 'Listing removed and report resolved.' : `Report marked ${next}.`)
      setRevision((value) => value + 1)
      window.dispatchEvent(new Event('admin-reports-changed'))
    } catch {
      setMessageError(true)
      setMessage('Couldn’t update this report. Try again.')
    } finally {
      setBusy(null)
      setBusyAction(null)
    }
  }

  async function actOnReport(report: Report, action: 'warn' | 'suspend', reason: string) {
    setBusy(report.id)
    setMessage('')
    setMessageError(false)
    try {
      const { error } = await client.rpc('admin_action_on_report', {
        p_report_id: report.id, p_action: action, p_reason: reason,
      })
      if (error) return error.message || 'Couldn’t take action on this report.'
      setMessage(action === 'warn' ? 'Warning issued and report resolved.' : 'Account deactivated and report resolved.')
      setRevision((value) => value + 1)
      window.dispatchEvent(new Event('admin-reports-changed'))
      return null
    } catch {
      return 'Couldn’t complete this action. Try again.'
    } finally {
      setBusy(null)
    }
  }

  return <>
    <div className="student-page-heading">
      <p className="student-eyebrow">System administrator</p>
      <h1>Reports</h1>
      <p>Review reports, remove listings, or warn and deactivate students for rule violations.</p>
    </div>
    <div className="inbox-filters" role="group" aria-label="Report status">
      {(['open', 'resolved', 'dismissed'] as const).map((option) => <button type="button" key={option}
        aria-pressed={status === option} onClick={() => { setStatus(option); setResult('loading'); setMessage('') }}>
        {option[0].toUpperCase() + option.slice(1)}</button>)}
    </div>
    {message && <p className={messageError ? 'form-error' : 'student-feedback'}
      role={messageError ? 'alert' : 'status'}>{message}</p>}
    {result === 'loading' && <RowSkeleton label="Loading reports…" avatar={false} count={3} />}
    {result === 'error' && <div className="student-empty" role="alert">
      <p>Couldn’t load reports.</p>
      <button type="button" className="student-secondary" onClick={() => setRevision(revision + 1)}>Try again</button>
    </div>}
    {Array.isArray(result) && (result.length === 0
      ? <p className="student-empty">No {status} reports.</p>
      : <div className="request-list">{result.map((report) => <ReportRow key={report.id} report={report} names={names}
        busy={busy === report.id} busyAction={busy === report.id ? busyAction : null}
        onView={() => report.item_id && setViewing(report.item_id)}
        onReview={(next, note, remove) => void review(report, next, note, remove)}
        onAccountAction={(action) => setAccountAction({ report, action })} />)}</div>)}
    {viewing && <ItemPreview client={client} studentId={adminId} itemId={viewing} admin onClose={() => setViewing(null)} />}
    {accountAction && <ReasonDialog title={`${accountAction.action === 'warn' ? 'Warn' : 'Deactivate'} reported student?`}
      required danger={accountAction.action === 'suspend'}
      confirmLabel={accountAction.action === 'warn' ? 'Issue warning' : 'Deactivate account'}
      body={accountAction.action === 'warn'
        ? 'Describe the rule violation. The student will see and can acknowledge the warning. This report will be resolved.'
        : 'Describe the violation. The student will lose access to borrowing, lending, and messages. This report will be resolved; access can be reactivated later.'}
      onClose={() => setAccountAction(null)}
      onConfirm={(reason) => actOnReport(accountAction.report, accountAction.action, reason)} />}
  </>
}

function ReportRow({ report, names, busy, busyAction, onView, onReview, onAccountAction }: {
  report: Report; names: Record<string, string>; busy: boolean
  busyAction: 'resolved' | 'dismissed' | 'open' | 'remove' | null; onView: () => void
  onReview: (status: Report['status'], note: string, removeListing?: boolean) => void
  onAccountAction: (action: 'warn' | 'suspend') => void
}) {
  const [note, setNote] = useState(report.admin_note ?? '')
  const reporter = names[report.reporter_id] || 'CIT student'
  const reported = report.reported_user_id ? names[report.reported_user_id] || 'CIT student' : null
  const subjectId = report.reported_user_id ?? report.item?.owner_id
  return <article className="student-panel report-row">
    <div className="report-row-head">
      <span className="student-pill" data-status={report.status === 'open' ? 'pending' : report.status}>{reasonLabel[report.reason]}</span>
      <time className="student-muted" dateTime={report.created_at}>{new Date(report.created_at).toLocaleString()}</time>
    </div>
    <h2>{report.item ? <>Listing: {report.item.name}{report.item.archived_at && <span className="student-muted"> (removed)</span>}</>
      : <>Student: {reported}</>}</h2>
    <p className="student-muted">Reported by {reporter}{reported && report.item ? ` · Owner/other student: ${reported}` : ''}</p>
    {report.details && <p className="report-details-text">{report.details}</p>}
    {report.status === 'open' ? <div className="report-review">
      <label><span>Admin note <span className="student-muted">(optional, private)</span></span>
        <textarea rows={2} maxLength={1000} value={note} disabled={busy} onChange={(event) => setNote(event.target.value)} /></label>
      <div className="student-actions">
        {report.item_id && <button type="button" className="student-secondary" onClick={onView}>View item</button>}
        <MotionButton type="button" className="student-primary" busy={busy && busyAction === 'resolved'}
          disabled={busy} busyLabel="Resolving…" onClick={() => onReview('resolved', note)}>Resolve</MotionButton>
        {subjectId && <button type="button" className="student-secondary" disabled={busy}
          onClick={() => onAccountAction('warn')}>Warn student</button>}
        {subjectId && <button type="button" className="student-secondary is-danger" disabled={busy}
          onClick={() => onAccountAction('suspend')}>Deactivate account</button>}
        {report.item_id && !report.item?.archived_at && <MotionButton type="button" className="student-danger"
          busy={busy && busyAction === 'remove'} disabled={busy} busyLabel="Removing…"
          onClick={() => { if (window.confirm('Remove this listing for everyone? Pending requests for it will be declined.')) onReview('resolved', note, true) }}>
          Remove listing</MotionButton>}
        <MotionButton type="button" className="student-secondary" busy={busy && busyAction === 'dismissed'}
          disabled={busy} busyLabel="Dismissing…" onClick={() => onReview('dismissed', note)}>Dismiss</MotionButton>
      </div>
    </div> : <>
      {report.admin_note && <p className="request-note"><strong>Admin note:</strong> {report.admin_note}</p>}
      <div className="student-actions">
        {report.item_id && <button type="button" className="student-secondary" onClick={onView}>View item</button>}
        <MotionButton type="button" className="student-secondary" busy={busy && busyAction === 'open'}
          disabled={busy} busyLabel="Reopening…" onClick={() => onReview('open', note)}>Reopen</MotionButton>
      </div>
    </>}
  </article>
}
