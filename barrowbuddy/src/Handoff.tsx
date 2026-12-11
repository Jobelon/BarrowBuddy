import { useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import type { SupabaseClient } from '@supabase/supabase-js'
import QRCode from 'qrcode'
import { MotionButton } from './MotionButton'
import { formatCode, handoffLink, handoffWords } from './handoffCodes'
import type { HandoffKind } from './handoffCodes'

type Confirmation = { ok: boolean; message: string; kind: HandoffKind | null; item_id: string | null; borrower_id: string | null; item_name: string | null }

function firstName(name: string) {
  return name.split(/\s+/)[0] || name
}

/** Leave a line in the loan's conversation, so both students see when the handoff happened. */
async function postHandoffNotice(client: SupabaseClient, result: Confirmation) {
  if (!result.item_id || !result.borrower_id) return
  const item = result.item_name ?? 'The item'
  const when = new Date().toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })
  await client.rpc('send_listing_message', {
    p_item_id: result.item_id, p_borrower_id: result.borrower_id, p_message_id: crypto.randomUUID(),
    p_body: result.kind === 'pickup'
      ? `✓ ${item} was picked up (${when}), confirmed with the pickup code.`
      : `✓ ${item} was returned (${when}), confirmed with the return code.`,
  }).then(() => {}, () => {})
}

function HandoffDone({ kind, detail, onClose }: { kind: HandoffKind; detail: string; onClose: () => void }) {
  return <div className="handoff-done" role="status">
    <span className="handoff-check" aria-hidden="true">
      <svg viewBox="0 0 52 52"><circle cx="26" cy="26" r="24" /><path d="M15 27l7 7 15-16" /></svg>
    </span>
    <h2>{handoffWords[kind].done}!</h2>
    <p>{detail}</p>
    <button type="button" className="student-primary" onClick={onClose}>Done</button>
  </div>
}

type CodeState =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'ready'; code: string; expiresAt: number; image: string }
  | { status: 'done' }

/** Shows a one-time QR code and 6-digit code, and turns into a confirmation once the other student scans it. */
export function HandoffCodeDialog({ client, requestId, kind, otherName, itemName, onClose, onConfirmed }: {
  client: SupabaseClient; requestId: string; kind: HandoffKind; otherName: string; itemName: string
  onClose: () => void; onConfirmed: () => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [state, setState] = useState<CodeState>({ status: 'loading' })
  const [now, setNow] = useState(() => Date.now())
  const other = firstName(otherName)

  const [attempt, setAttempt] = useState(0)
  const retry = () => { setState({ status: 'loading' }); setAttempt((value) => value + 1) }

  useEffect(() => { dialog.current?.showModal() }, [])
  useEffect(() => {
    let active = true
    const failed = (message?: string) => { if (active) setState({ status: 'error', message: message || 'Couldn’t create a code. Try again.' }) }
    void Promise.resolve(client.rpc('create_handoff_code', { p_request_id: requestId, p_kind: kind })).then(async ({ data, error }) => {
      const row = Array.isArray(data) ? data[0] as { token: string; code: string; expires_at: string } | undefined : undefined
      if (error || !row) return failed(error?.message)
      const image = await QRCode.toDataURL(handoffLink(row.token), {
        errorCorrectionLevel: 'M', margin: 1, width: 560, color: { dark: '#231f24', light: '#ffffff' },
      })
      if (!active) return
      setNow(Date.now())
      setState({ status: 'ready', code: row.code, expiresAt: new Date(row.expires_at).getTime(), image })
    }).catch(() => failed())
    return () => { active = false }
  }, [client, requestId, kind, attempt])

  const waiting = state.status === 'ready'
  useEffect(() => {
    if (!waiting) return
    const tick = window.setInterval(() => setNow(Date.now()), 1000)
    const poll = window.setInterval(() => {
      void client.from('borrow_requests').select('status, picked_up_at').eq('id', requestId).maybeSingle()
        .then(({ data }) => {
          const done = kind === 'pickup' ? Boolean(data?.picked_up_at) : data?.status === 'returned'
          if (done) {
            setState({ status: 'done' })
            window.dispatchEvent(new Event('borrow-requests-changed'))
          }
        }, () => {})
    }, 2000)
    return () => { window.clearInterval(tick); window.clearInterval(poll) }
  }, [client, requestId, kind, waiting])

  const close = () => dialog.current?.close()
  const secondsLeft = state.status === 'ready' ? Math.max(0, Math.ceil((state.expiresAt - now) / 1000)) : 0

  return <dialog ref={dialog} className="listing-dialog report-dialog handoff-dialog" aria-labelledby="handoff-title"
    onClose={() => { if (state.status === 'done') onConfirmed(); onClose() }}
    onClick={(event) => { if (event.target === event.currentTarget) close() }}>
    <div className="report-dialog-inner">
      <button className="listing-dialog-close" type="button" aria-label="Close" onClick={close}>×</button>
      {state.status === 'done'
        ? <HandoffDone kind={kind} onClose={close}
          detail={kind === 'pickup' ? `${other} confirmed pickup of ${itemName}. The loan has started.`
            : `${other} confirmed that ${itemName} is back with them.`} />
        : <div className="handoff-show">
          <h2 id="handoff-title">{kind === 'pickup' ? 'Pickup code' : 'Return code'}</h2>
          <p className="student-muted">Ask {other} to scan this with their phone camera, or to type the code.</p>
          {state.status === 'loading' && <div className="handoff-qr is-loading" role="status">Creating code…</div>}
          {state.status === 'error' && <p className="form-error" role="alert">{state.message}</p>}
          {state.status === 'ready' && (secondsLeft > 0 ? <>
            <img className="handoff-qr" src={state.image} width="280" height="280"
              alt={`QR code to confirm the ${handoffWords[kind].noun} of ${itemName}`} />
            <p className="handoff-code" aria-label={`Code ${state.code.split('').join(' ')}`}>{formatCode(state.code)}</p>
            <p className="handoff-timer" aria-live="off">Works once · expires in {Math.floor(secondsLeft / 60)}:{String(secondsLeft % 60).padStart(2, '0')}</p>
            <p className="handoff-waiting" role="status"><span aria-hidden="true" />Waiting for {other} to scan…</p>
          </> : <div className="handoff-expired" role="status">
            <p>This code expired.</p>
            <button type="button" className="student-primary" onClick={retry}>Show a new code</button>
          </div>)}
          {state.status === 'error' && <button type="button" className="student-secondary" onClick={retry}>Try again</button>}
        </div>}
    </div>
  </dialog>
}

type Peek = { kind: HandoffKind; item_name: string; other_name: string | null; expires_at: string; used: boolean; expired?: boolean }

/** Opened by scanning a code: shows what it confirms, then confirms it. */
export function HandoffConfirmDialog({ client, token, onClose }: { client: SupabaseClient; token: string; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [peek, setPeek] = useState<Peek | 'loading' | { error: string }>('loading')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [done, setDone] = useState<HandoffKind | null>(null)

  useEffect(() => { dialog.current?.showModal() }, [])
  useEffect(() => {
    let active = true
    void client.rpc('peek_handoff', { p_token: token }).then(({ data, error: peekError }) => {
      if (!active) return
      const row = Array.isArray(data) ? data[0] as Peek | undefined : undefined
      setPeek(peekError || !row ? { error: peekError?.message || 'This code isn’t valid. Ask for a new one.' }
        : { ...row, expired: new Date(row.expires_at).getTime() <= Date.now() })
    }, () => { if (active) setPeek({ error: 'Couldn’t check this code. Try again.' }) })
    return () => { active = false }
  }, [client, token])

  async function confirm() {
    if (busy) return
    setBusy(true)
    setError('')
    const { data, error: confirmError } = await client.rpc('confirm_handoff', { p_token: token })
    const result = Array.isArray(data) ? data[0] as Confirmation | undefined : undefined
    setBusy(false)
    if (confirmError || !result?.ok || !result.kind) {
      setError(result?.message || confirmError?.message || 'Couldn’t confirm. Try again.')
      return
    }
    setDone(result.kind)
    window.dispatchEvent(new Event('borrow-requests-changed'))
    void postHandoffNotice(client, result)
  }

  const close = () => dialog.current?.close()
  const ready = typeof peek === 'object' && 'kind' in peek ? peek : null
  const other = ready?.other_name ? firstName(ready.other_name) : 'the other student'
  const expired = ready?.expired ?? false

  return <dialog ref={dialog} className="listing-dialog report-dialog handoff-dialog" aria-labelledby="handoff-confirm-title"
    onClose={onClose} onCancel={(event) => { if (busy) event.preventDefault() }}
    onClick={(event) => { if (!busy && event.target === event.currentTarget) close() }}>
    <div className="report-dialog-inner">
      <button className="listing-dialog-close" type="button" aria-label="Close" disabled={busy} onClick={close}>×</button>
      {done && ready ? <HandoffDone kind={done} onClose={close}
        detail={done === 'pickup' ? `You picked up ${ready.item_name} from ${other}. Return it by the deadline in Borrow requests.`
          : `${ready.item_name} is back with you. You can rate ${other} in Borrow requests.`} />
        : <div className="handoff-show">
          <h2 id="handoff-confirm-title">{ready ? handoffWords[ready.kind].confirm : 'Handoff code'}</h2>
          {peek === 'loading' && <p role="status">Checking the code…</p>}
          {typeof peek === 'object' && 'error' in peek && <p className="form-error" role="alert">{peek.error}</p>}
          {ready && (ready.used ? <p className="form-error" role="alert">This code was already used.</p>
            : expired ? <p className="form-error" role="alert">This code expired. Ask {other} for a new one.</p>
              : <>
                <p className="handoff-summary">{ready.kind === 'pickup'
                  ? <>You’re picking up <strong>{ready.item_name}</strong> from {ready.other_name ?? 'the owner'}.</>
                  : <>{ready.other_name ?? 'The borrower'} is returning <strong>{ready.item_name}</strong> to you.</>}</p>
                <p className="student-muted">{ready.kind === 'pickup'
                  ? 'Confirm once you have the item in hand.' : 'Confirm once you have the item back.'}</p>
                {error && <p className="form-error" role="alert">{error}</p>}
                <MotionButton type="button" className="student-primary handoff-confirm" busy={busy} disabled={busy}
                  busyLabel="Confirming…" onClick={() => void confirm()}>{handoffWords[ready.kind].confirm}</MotionButton>
              </>)}
          {!ready && peek !== 'loading' && <button type="button" className="student-secondary" onClick={close}>Close</button>}
        </div>}
    </div>
  </dialog>
}

/** The typed fallback: the 6-digit code shown under the QR code. */
function HandoffCodeEntry({ client, requestId, kind, otherName, onConfirmed }: {
  client: SupabaseClient; requestId: string; kind: HandoffKind; otherName: string; onConfirmed: (message: string) => void
}) {
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    const code = String(new FormData(event.currentTarget).get('code') ?? '').replace(/\D/g, '')
    if (code.length !== 6) {
      setError('Enter the 6-digit code.')
      return
    }
    setBusy(true)
    setError('')
    const { data, error: confirmError } = await client.rpc('confirm_handoff', { p_request_id: requestId, p_code: code })
    const result = Array.isArray(data) ? data[0] as Confirmation | undefined : undefined
    setBusy(false)
    if (confirmError || !result?.ok) {
      setError(result?.message || confirmError?.message || 'Couldn’t confirm. Try again.')
      return
    }
    window.dispatchEvent(new Event('borrow-requests-changed'))
    void postHandoffNotice(client, result)
    onConfirmed(kind === 'pickup' ? 'Pickup confirmed. The loan has started.' : 'Return confirmed. The item is available again.')
  }

  if (!open) return <button type="button" className="student-secondary" onClick={() => setOpen(true)}>
    Enter {handoffWords[kind].noun} code</button>
  return <form className="handoff-entry" onSubmit={(event) => void submit(event)}>
    <label><span>{firstName(otherName)}’s {handoffWords[kind].noun} code</span>
      <input name="code" inputMode="numeric" autoComplete="one-time-code" maxLength={7} placeholder="123 456"
        autoFocus disabled={busy} aria-describedby={error ? `handoff-error-${requestId}` : undefined} /></label>
    {error && <p className="form-error" id={`handoff-error-${requestId}`} role="alert">{error}</p>}
    <div className="student-actions">
      <MotionButton type="submit" className="student-primary" busy={busy} disabled={busy} busyLabel="Confirming…">
        {handoffWords[kind].confirm}</MotionButton>
      <button type="button" className="student-secondary" disabled={busy} onClick={() => { setOpen(false); setError('') }}>Cancel</button>
    </div>
  </form>
}

/** Pickup and return handoffs for an approved loan, inside its request details. */
export function HandoffPanel({ client, requestId, role, pickedUpAt, otherName, itemName, onChanged }: {
  client: SupabaseClient; requestId: string; role: 'owner' | 'borrower'; pickedUpAt: string | null
  otherName: string; itemName: string; onChanged: (message: string) => void
}) {
  const [showing, setShowing] = useState<HandoffKind | null>(null)
  const other = firstName(otherName)
  const step = pickedUpAt ? 'return' : 'pickup'
  // Owner: show the pickup code, then type the borrower's return code. Borrower: the reverse.
  const shows: HandoffKind | null = role === 'owner' ? (step === 'pickup' ? 'pickup' : null) : (step === 'return' ? 'return' : null)
  const enters: HandoffKind | null = role === 'owner' ? (step === 'return' ? 'return' : null) : (step === 'pickup' ? 'pickup' : null)

  return <section className="handoff-panel" aria-labelledby={`handoff-${requestId}`}>
    <h3 id={`handoff-${requestId}`}>{step === 'pickup' ? 'Pickup' : 'Return'} with a QR code</h3>
    <p className="student-muted">{role === 'owner'
      ? step === 'pickup' ? `At the meetup, show ${other} your pickup code. Scanning it confirms they have the item.`
        : `When ${other} brings it back, scan their return code with your phone camera, or type it below.`
      : step === 'pickup' ? `At the meetup, scan ${other}’s pickup code with your phone camera, or type it below.`
        : `When you give it back, show ${other} your return code to scan.`}</p>
    <div className="student-actions">
      {shows && <button type="button" className="student-primary" onClick={() => setShowing(shows)}>
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" aria-hidden="true">
          <path d="M4 4h6v6H4z M14 4h6v6h-6z M4 14h6v6H4z M14 14h2v2h-2z M18 18h2v2h-2z M14 18h2 M18 14h2" /></svg>
        Show {handoffWords[shows].noun} code</button>}
      {enters && <HandoffCodeEntry client={client} requestId={requestId}
        kind={enters} otherName={otherName} onConfirmed={onChanged} />}
    </div>
    {showing && <HandoffCodeDialog client={client} requestId={requestId} kind={showing} otherName={otherName}
      itemName={itemName} onClose={() => setShowing(null)}
      onConfirmed={() => onChanged(showing === 'pickup' ? `${other} picked up ${itemName}.` : `${itemName} was returned.`)} />}
  </section>
}
