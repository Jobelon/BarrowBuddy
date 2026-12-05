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

export function RatingPage({ client, studentId }: { client: SupabaseClient; studentId: string }) {
  const [summary, setSummary] = useState<RatingSummary | null>(null)
  const [reviews, setReviews] = useState<PrivateReview[]>([])
  const [error, setError] = useState(false)

  useEffect(() => {
    let active = true
    async function load() {
      const [ratingResult, reviewResult] = await Promise.all([
        client.rpc('get_borrower_rating', { p_borrower_id: studentId }),
        client.from('borrower_reviews').select('stars, comment, created_at')
          .eq('borrower_id', studentId).order('created_at', { ascending: false }),
      ])
      if (!active) return
      if (ratingResult.error || reviewResult.error) { setError(true); return }
      setSummary(ratingResult.data?.[0] ?? { average_stars: null, review_count: 0 })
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
      <p>Owners can rate you after you return an item. Only you can read their written feedback.</p>
    </div>
    <section className="student-panel rating-panel" aria-label="Your borrower rating">
      {error ? <p className="form-error" role="alert">Couldn’t load your ratings. Try again later.</p>
        : summary ? <>
          <p className="student-eyebrow">Borrower rating</p>
          <div className="rating-score"><strong>{summary.average_stars === null ? '—' : Number(summary.average_stars).toFixed(1)}</strong><span>/ 5</span></div>
          <StarRating rating={summary.average_stars === null ? null : Number(summary.average_stars)} count={summary.review_count} />
        </> : <p role="status">Loading your ratings…</p>}
    </section>
    <section className="student-panel rating-feedback" aria-labelledby="rating-feedback-title">
      <h2 id="rating-feedback-title">Private feedback</h2>
      <p className="student-muted">These comments are visible only to you.</p>
      {!error && summary && (reviews.length ? <ul>
        {reviews.map((review, index) => <li key={`${review.created_at}-${index}`}>
          <div><StarRating rating={review.stars} /><time dateTime={review.created_at}>{new Date(review.created_at).toLocaleDateString()}</time></div>
          <p>{review.comment || 'No written comment.'}</p>
        </li>)}
      </ul> : <p className="student-empty">You haven’t received feedback yet.</p>)}
    </section>
  </>
}
