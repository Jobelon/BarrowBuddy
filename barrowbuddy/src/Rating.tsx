import { useEffect, useState } from 'react'
import type { SupabaseClient } from '@supabase/supabase-js'

export type RatingSummary = { average_stars: number | null; review_count: number }
type PrivateReview = { stars: number; comment: string; created_at: string }

export function StarRating({ rating, count }: { rating: number | null; count?: number }) {
  if (rating === null) return <span className="rating-empty">No ratings yet</span>
  const filled = Math.round(rating)
  return <span className="star-rating" aria-label={`${rating} out of 5 stars${count === undefined ? '' : ` from ${count} reviews`}`}>
    <span aria-hidden="true">{'★'.repeat(filled)}{'☆'.repeat(5 - filled)}</span>
    <strong>{rating.toFixed(1)}</strong>{count !== undefined && <small>({count})</small>}
  </span>
}

type ProfileStats = {
  borrower_avg: number | null; borrower_count: number
  lender_avg: number | null; lender_count: number
}

function ScoreBlock({ label, average, count, hint }: {
  label: string; average: number | null; count: number; hint: string
}) {
  const rated = average !== null && count > 0
  return <div className="rating-score-block">
    <p className="student-eyebrow">{label}</p>
    {rated ? <>
      <div className="rating-score"><strong>{average.toFixed(1)}</strong><span>/ 5</span></div>
      <StarRating rating={average} count={count} />
    </> : <p className="rating-empty">No ratings yet</p>}
    <p className="student-muted">{hint}</p>
  </div>
}

const toNumber = (value: unknown) => value === null || value === undefined ? null : Number(value)

export function RatingPage({ client, studentId }: { client: SupabaseClient; studentId: string }) {
  const [stats, setStats] = useState<ProfileStats | null>(null)
  const [reviews, setReviews] = useState<PrivateReview[]>([])
  const [error, setError] = useState(false)

  useEffect(() => {
    let active = true
    async function load() {
      const [statsResult, reviewResult] = await Promise.all([
        client.rpc('get_profile_rating_stats', { p_profile_id: studentId }).maybeSingle()
          .overrideTypes<Record<keyof ProfileStats, unknown> | null, { merge: false }>(),
        client.from('borrower_reviews').select('stars, comment, created_at')
          .eq('borrower_id', studentId).order('created_at', { ascending: false }),
      ])
      if (!active) return
      if (statsResult.error || reviewResult.error) { setError(true); return }
      const row = statsResult.data
      setStats({
        borrower_avg: toNumber(row?.borrower_avg), borrower_count: toNumber(row?.borrower_count) ?? 0,
        lender_avg: toNumber(row?.lender_avg), lender_count: toNumber(row?.lender_count) ?? 0,
      })
      setReviews(reviewResult.data ?? [])
      setError(false)
    }
    void load().catch(() => { if (active) setError(true) })
    return () => { active = false }
  }, [client, studentId])

  return <>
    <div className="student-page-heading">
      <p className="student-eyebrow">Your activity</p>
      <h1>My Rating</h1>
      <p>Borrowers rate you as a lender, and owners rate you as a borrower after you return an item. Only you can read owners’ written feedback.</p>
    </div>
    <section className="student-panel rating-panel" aria-label="Your ratings">
      {error ? <p className="form-error" role="alert">Couldn’t load your ratings. Try again later.</p>
        : stats ? <div className="rating-score-grid">
          <ScoreBlock label="Lender rating" average={stats.lender_avg} count={stats.lender_count}
            hint="From students who borrowed your items." />
          <ScoreBlock label="Borrower rating" average={stats.borrower_avg} count={stats.borrower_count}
            hint="From owners you borrowed from." />
        </div> : <p role="status">Loading your ratings…</p>}
    </section>
    <section className="student-panel rating-feedback" aria-labelledby="rating-feedback-title">
      <h2 id="rating-feedback-title">Private feedback</h2>
      <p className="student-muted">Comments owners left about you as a borrower. Only you can see them.</p>
      {!error && stats && (reviews.length ? <ul>
        {reviews.map((review, index) => <li key={`${review.created_at}-${index}`}>
          <div><StarRating rating={review.stars} /><time dateTime={review.created_at}>{new Date(review.created_at).toLocaleDateString()}</time></div>
          <p>{review.comment || 'No written comment.'}</p>
        </li>)}
      </ul> : <p className="student-empty">You haven’t received feedback yet.</p>)}
    </section>
  </>
}
