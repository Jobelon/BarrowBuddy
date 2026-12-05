import { useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { MotionButton } from './MotionButton'

/** Asks for a reason before a moderation action, then runs it. */
export function ReasonDialog({ title, body, confirmLabel, required, danger = true, onConfirm, onClose }: {
  title: string; body: string; confirmLabel: string; required: boolean; danger?: boolean
  onConfirm: (reason: string) => Promise<string | null>; onClose: () => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => { dialog.current?.showModal() }, [])

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    const reason = String(new FormData(event.currentTarget).get('reason') ?? '').trim()
    if (required && !reason) {
      setError('Add a reason. The student will see it in BarrowBuddy.')
      return
    }
    setBusy(true)
    setError('')
    try {
      const failure = await onConfirm(reason)
      if (failure) setError(failure)
      else dialog.current?.close()
    } catch {
      setError('Couldn’t complete this action. Try again.')
    } finally {
      setBusy(false)
    }
  }

  return <dialog ref={dialog} className="listing-dialog report-dialog" aria-labelledby="reason-title" onClose={onClose}
    onClick={(event) => { if (event.target === event.currentTarget && !busy) dialog.current?.close() }}>
    <div className="report-dialog-inner">
      <button className="listing-dialog-close" type="button" aria-label="Close" disabled={busy}
        onClick={() => dialog.current?.close()}>×</button>
      <form onSubmit={(event) => void submit(event)}>
        <h2 id="reason-title">{title}</h2>
        <p className="student-muted">{body}</p>
        <label className="report-details"><span>Reason{!required && <span className="student-muted"> (optional)</span>}</span>
          <textarea name="reason" rows={3} maxLength={500} disabled={busy} required={required} /></label>
        {error && <p className="form-error" role="alert">{error}</p>}
        <div className="student-actions">
          <MotionButton type="submit" className={danger ? 'student-danger' : 'student-primary'}
            busy={busy} busyLabel="Working…">{confirmLabel}</MotionButton>
          <button type="button" className="student-secondary" disabled={busy} onClick={() => dialog.current?.close()}>Cancel</button>
        </div>
      </form>
    </div>
  </dialog>
}
