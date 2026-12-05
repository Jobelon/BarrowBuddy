import { useEffect, useId, useState } from 'react'
import type { SupabaseClient } from '@supabase/supabase-js'
import { MotionButton } from './MotionButton'
import { StarDisplay, StarInput } from './Stars'

type RatingKind = 'lender' | 'item'

export const ratingsChanged = 'ratings-changed'

type ProfileRatings = {
  borrower_avg: number | null; borrower_count: number
  lender_avg: number | null; lender_count: number
}

function useProfileRatings(client: SupabaseClient, profileId: string | null | undefined) {
  const [result, setResult] = useState<{ id: string; stats: ProfileRatings | 'error' } | null>(null)

  useEffect(() => {
    if (!profileId) return
    const id = profileId
    let active = true
    async function refresh() {
      try {
        const { data, error } = await client.rpc('get_profile_rating_stats', { p_profile_id: id })
          .maybeSingle().overrideTypes<ProfileRatings | null, { merge: false }>()
        if (active) setResult({ id, stats: error || !data ? 'error' : data })
      } catch {
        if (active) setResult({ id, stats: 'error' })
      }
    }
    void refresh()
    window.addEventListener(ratingsChanged, refresh)
    return () => {
      active = false
      window.removeEventListener(ratingsChanged, refresh)
    }
  }, [client, profileId])

  return result?.id === profileId ? result?.stats ?? null : null
}

export function ProfileRatingLine({ client, profileId }: {
  client: SupabaseClient; profileId: string | null | undefined
}) {
  const stats = useProfileRatings(client, profileId)
  if (!stats || stats === 'error') return null
  return <span className="rating-context">
    <StarDisplay value={stats.lender_avg} count={stats.lender_count} size="sm" emptyText="No lender ratings yet" />
    {stats.lender_count > 0 && <span className="student-muted">as a lender</span>}
  </span>
}

export function RatingSummary({ client, userId }: { client: SupabaseClient; userId: string }) {
  const stats = useProfileRatings(client, userId)
  const titleId = useId()
  return (
    <section className="student-panel rating-summary" aria-labelledby={titleId} aria-busy={stats === null}>
      <div className="rating-summary-head">
        <h2 id={titleId}>Your ratings</h2>
        <div className="rating-summary-links">
          <a href="/rating">My Rating</a>
          <a href="/leaderboard">Leaderboards</a>
        </div>
      </div>
      {stats === 'error' ? <p className="student-muted">Couldn’t load ratings.</p>
        : !stats ? <p role="status">Loading ratings…</p>
        : <div className="rating-summary-grid">
          <div className="rating-summary-block">
            <p className="student-eyebrow">As a lender</p>
            <StarDisplay value={stats.lender_avg} count={stats.lender_count} size="lg" />
          </div>
          <div className="rating-summary-block">
            <p className="student-eyebrow">As a borrower</p>
            <StarDisplay value={stats.borrower_avg} count={stats.borrower_count} size="lg" />

          </div>
        </div>}
    </section>
  )
}

type Stars = Partial<Record<RatingKind, number>>

export function RatingPanel({ client, requestId, person, itemName }: {
  client: SupabaseClient; requestId: string; person: string; itemName: string
}) {
  const titleId = useId()
  const [saved, setSaved] = useState<Stars | 'error' | null>(null)
  const [draft, setDraft] = useState<Stars>({})
  const [retry, setRetry] = useState(0)
  const [busy, setBusy] = useState<RatingKind | null>(null)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  const rows: { kind: RatingKind; title: string }[] = [
    { kind: 'lender', title: `Rate ${person} as a lender` },
    { kind: 'item', title: `Rate ${itemName}` },
  ]

  useEffect(() => {
    let active = true
    async function load() {
      try {
        const { data, error } = await client.from('ratings').select('kind, stars').eq('request_id', requestId)
          .overrideTypes<{ kind: RatingKind; stars: number }[], { merge: false }>()
        if (active) setSaved(error || !data ? 'error' : Object.fromEntries(data.map((row) => [row.kind, row.stars])))
      } catch {
        if (active) setSaved('error')
      }
    }
    void load()
    return () => { active = false }
  }, [client, requestId, retry])

  async function save(kind: RatingKind) {
    const stars = draft[kind]
    if (!stars || busy || !saved || saved === 'error') return
    setBusy(kind)
    setError('')
    setNotice('')
    try {
      const { error } = await client.rpc('submit_rating', { p_request_id: requestId, p_kind: kind, p_stars: stars })
      if (error) throw error
      setSaved({ ...saved, [kind]: stars })
      setNotice('Your rating was saved.')
      window.dispatchEvent(new Event(ratingsChanged))
    } catch {
      setError('Couldn’t save your rating. Try again.')
    } finally {
      setBusy(null)
    }
  }

  return (
    <section className="loan-rating-panel" aria-labelledby={titleId} aria-busy={saved === null}>
      <h3 id={titleId}>Rate this loan</h3>
      {saved === null ? <p role="status">Loading ratings…</p>
        : saved === 'error' ? <div>
          <p className="form-error" role="alert">Couldn’t load your ratings.</p>
          <button type="button" className="student-secondary" onClick={() => {
            setSaved(null)
            setRetry((value) => value + 1)
          }}>Try again</button>
        </div>
        : rows.map(({ kind, title }) => {
          const current = draft[kind] ?? saved[kind] ?? 0
          return (
            <div className="rating-row" key={kind} role="group" aria-label={title}>
              <strong>{title}</strong>
              <StarInput value={current} label={title} disabled={busy !== null}
                onChange={(value) => { setDraft((state) => ({ ...state, [kind]: value })); setNotice('') }} />
              <MotionButton type="button" className="student-primary" busy={busy === kind} busyLabel="Saving…"
                disabled={!current || current === saved[kind] || busy !== null} onClick={() => void save(kind)}>
                {saved[kind] ? 'Update rating' : 'Save rating'}
              </MotionButton>
            </div>
          )
        })}
      {error && <p className="form-error" role="alert">{error}</p>}
      {notice && <p className="student-feedback" role="status">{notice}</p>}
    </section>
  )
}
