import { useEffect, useId, useState } from 'react'
import type { SupabaseClient } from '@supabase/supabase-js'
import { StarDisplay, StarInput } from './Stars'

/** borrower: an owner rates who borrowed. lender: a borrower rates the owner. item: a borrower rates the item. */
export type RatingKind = 'borrower' | 'lender' | 'item'

/** Fired after a rating is saved so other mounted views can reload their totals. */
const ratingsChanged = 'ratings-changed'

type ProfileRatings = {
  borrower_avg: number | null; borrower_count: number
  lender_avg: number | null; lender_count: number
}
const noRatings: ProfileRatings = { borrower_avg: null, borrower_count: 0, lender_avg: null, lender_count: 0 }

/** A student's rating totals as a borrower and as a lender. Null while loading or if they can't be loaded. */
function useProfileRatings(client: SupabaseClient, profileId: string | null | undefined) {
  const [stats, setStats] = useState<ProfileRatings | null>(null)

  useEffect(() => {
    if (!profileId) return
    const id = profileId
    let active = true
    async function load() {
      const { data, error } = await client.from('profile_rating_stats')
        .select('borrower_avg, borrower_count, lender_avg, lender_count').eq('profile_id', id).maybeSingle()
        .overrideTypes<ProfileRatings | null, { merge: false }>()
      if (active && !error) setStats(data ?? noRatings)
    }
    const refresh = () => { void load().catch(() => {}) }
    refresh()
    window.addEventListener(ratingsChanged, refresh)
    return () => {
      active = false
      window.removeEventListener(ratingsChanged, refresh)
    }
  }, [client, profileId])

  return profileId ? stats : null
}

/** A one-line rating for another student, shown next to their name in item and request details. */
export function ProfileRatingLine({ client, profileId, role }: {
  client: SupabaseClient; profileId: string | null | undefined; role: 'borrower' | 'lender'
}) {
  const stats = useProfileRatings(client, profileId)
  if (!stats) return null
  const lender = role === 'lender'
  return <span className="rating-context">
    <StarDisplay value={lender ? stats.lender_avg : stats.borrower_avg} count={lender ? stats.lender_count : stats.borrower_count}
      size="sm" emptyText={`No ${role} ratings yet`} />
    {(lender ? stats.lender_count : stats.borrower_count) > 0 && <span className="student-muted">as a {role}</span>}
  </span>
}

/** The signed-in student's own ratings, shown on their profile. */
export function RatingSummary({ client, userId }: { client: SupabaseClient; userId: string }) {
  const stats = useProfileRatings(client, userId)
  const titleId = useId()
  const blocks = [
    { title: 'As a lender', avg: stats?.lender_avg, count: stats?.lender_count,
      note: 'How borrowers rated you after returning your items.' },
    { title: 'As a borrower', avg: stats?.borrower_avg, count: stats?.borrower_count,
      note: 'How lenders rated you after you returned their items.' },
  ]
  return (
    <section className="student-panel rating-summary" aria-labelledby={titleId} aria-busy={!stats}>
      <div className="rating-summary-head">
        <h2 id={titleId}>Your ratings</h2>
        <a href="/leaderboard">See the leaderboards <span aria-hidden="true">→</span></a>
      </div>
      <div className="rating-summary-grid">
        {blocks.map((block) => (
          <div key={block.title} className="rating-summary-block">
            <p className="student-eyebrow">{block.title}</p>
            {stats ? <StarDisplay value={block.avg} count={block.count} size="lg" emptyText="No ratings yet" />
              : <span className="rating-line rating-lg rating-empty">Loading…</span>}
            <p className="student-muted">{block.note}</p>
          </div>
        ))}
      </div>
    </section>
  )
}

type Stars = Partial<Record<RatingKind, number>>

/** Rate a returned loan: the owner rates the borrower; the borrower rates the owner and the item. */
export function RatingPanel({ client, requestId, received, person, itemName, onRated }: {
  client: SupabaseClient; requestId: string; received: boolean; person: string; itemName: string; onRated?: () => void
}) {
  const titleId = useId()
  const [saved, setSaved] = useState<Stars>({})
  const [draft, setDraft] = useState<Stars>({})
  const [loaded, setLoaded] = useState(false)
  const [busy, setBusy] = useState<RatingKind | null>(null)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  const rows: { kind: RatingKind; title: string; hint: string }[] = received
    ? [{ kind: 'borrower', title: `Rate ${person} as a borrower`, hint: 'Did they return it on time and in good shape?' }]
    : [
      { kind: 'lender', title: `Rate ${person} as a lender`, hint: 'Were they friendly and easy to meet?' },
      { kind: 'item', title: `Rate ${itemName}`, hint: 'Was it in good shape and as described?' },
    ]

  useEffect(() => {
    let active = true
    async function load() {
      const { data, error } = await client.from('ratings').select('kind, stars').eq('request_id', requestId)
        .overrideTypes<{ kind: RatingKind; stars: number }[], { merge: false }>()
      if (!active) return
      if (!error && data) setSaved(Object.fromEntries(data.map((row) => [row.kind, row.stars])))
      setLoaded(true)
    }
    void load().catch(() => { if (active) setLoaded(true) })
    return () => { active = false }
  }, [client, requestId])

  async function save(kind: RatingKind) {
    const stars = draft[kind]
    if (!stars || busy) return
    setBusy(kind)
    setError('')
    setNotice('')
    try {
      const { error } = await client.rpc('submit_rating', { p_request_id: requestId, p_kind: kind, p_stars: stars })
      if (error) throw error
      setSaved((current) => ({ ...current, [kind]: stars }))
      setNotice('Thanks! Your rating was saved.')
      window.dispatchEvent(new Event(ratingsChanged))
      onRated?.()
    } catch {
      setError('Couldn’t save your rating. Try again.')
    } finally {
      setBusy(null)
    }
  }

  return (
    <section className="rating-panel" aria-labelledby={titleId} aria-busy={!loaded}>
      <h3 id={titleId}>Rate this loan</h3>
      {rows.map(({ kind, title, hint }) => {
        const current = draft[kind] ?? saved[kind] ?? 0
        const unchanged = !current || current === saved[kind]
        return (
          <div className="rating-row" key={kind} role="group" aria-label={title}>
            <div>
              <strong>{title}</strong>
              <p className="student-muted">{hint}</p>
            </div>
            <StarInput value={current} label={title} disabled={!loaded || busy !== null}
              onChange={(value) => { setDraft((state) => ({ ...state, [kind]: value })); setNotice('') }} />
            <button type="button" className="student-primary" disabled={unchanged || busy !== null || !loaded}
              onClick={() => void save(kind)}>
              {busy === kind ? 'Saving…' : saved[kind] ? 'Update rating' : 'Save rating'}
            </button>
          </div>
        )
      })}
      {error && <p className="form-error" role="alert">{error}</p>}
      {notice && !error && <p className="student-feedback" role="status">{notice}</p>}
    </section>
  )
}
