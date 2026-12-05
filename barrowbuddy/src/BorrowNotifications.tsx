import { useEffect, useRef, useState } from 'react'
import type { SupabaseClient } from '@supabase/supabase-js'

type RequestNotice = {
  id: string
  borrower_id: string
  created_at: string
  item: { name: string } | null
}

/** A floating preview of requests for the signed-in lender. */
export function BorrowNotifications({ client, studentId, count }: {
  client: SupabaseClient; studentId: string; count: number
}) {
  const details = useRef<HTMLDetailsElement>(null)
  const [open, setOpen] = useState(false)
  const [notices, setNotices] = useState<RequestNotice[]>([])
  const [names, setNames] = useState<Record<string, string>>({})
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState(false)

  useEffect(() => {
    if (!open) return
    let active = true
    async function load() {
      setLoading(true)
      const { data, error: requestError } = await client.from('borrow_requests')
        .select('id, borrower_id, created_at, item:items(name)')
        .eq('status', 'pending').neq('borrower_id', studentId)
        .order('created_at', { ascending: false }).limit(5)
        .overrideTypes<RequestNotice[], { merge: false }>()
      if (!active) return
      if (requestError) {
        setError(true)
      } else {
        setError(false)
        setNotices(data ?? [])
        const ids = [...new Set((data ?? []).map((notice) => notice.borrower_id))]
        const lookedUp = await Promise.all(ids.map(async (id) => {
          const { data: name } = await client.rpc('get_profile_name', { p_profile_id: id })
          return [id, typeof name === 'string' ? name : 'A student'] as const
        }))
        if (active) setNames(Object.fromEntries(lookedUp))
      }
      if (active) setLoading(false)
    }
    void load().catch(() => { if (active) { setError(true); setLoading(false) } })
    return () => { active = false }
  }, [client, count, open, studentId])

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

  return <details ref={details} className="borrow-notifications" onToggle={(event) => setOpen(event.currentTarget.open)}>
    <summary className="student-notification" aria-label={`${count} pending ${count === 1 ? 'borrow request' : 'borrow requests'}. Open notifications.`}>
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"
        strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M18 8a6 6 0 0 0-12 0c0 7-3 8-3 9h18c0-1-3-2-3-9M10 21h4" />
      </svg>
      {count > 0 && <span className="student-notification-count" aria-hidden="true">{count > 99 ? '99+' : count}</span>}
    </summary>
    <section className="borrow-notifications-panel" aria-label="Borrow notifications">
      <div className="borrow-notifications-heading">
        <strong>Notifications</strong>
        {count > 0 && <span>{count} pending</span>}
      </div>
      {loading ? <p className="student-muted">Loading requests…</p>
        : error ? <p role="alert">Couldn’t load requests. Close and reopen the bell to try again.</p>
          : notices.length ? <ul>{notices.map((notice) => <li key={notice.id}>
            <span>{names[notice.borrower_id] ?? 'A student'} wants to borrow <strong>{notice.item?.name ?? 'your item'}</strong>.</span>
            <time dateTime={notice.created_at}>{new Date(notice.created_at).toLocaleDateString()}</time>
          </li>)}</ul>
            : <p className="student-muted">No new borrow requests.</p>}
      <a href="/inbox" onClick={() => { if (details.current) details.current.open = false }}>
        View all borrow requests
      </a>
    </section>
  </details>
}
