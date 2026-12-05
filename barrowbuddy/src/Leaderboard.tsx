import { useEffect, useState } from 'react'
import type { SupabaseClient } from '@supabase/supabase-js'
import { Avatar } from './Avatar'
import { RowSkeleton } from './Skeleton'
import { StarDisplay } from './Stars'
import { ratingsChanged } from './Ratings'

type Board = 'lender' | 'borrower'
type Entry = { profile_id: string; full_name: string; rating_avg: number; rating_count: number; rank: number }

const limit = 20
const boards: Record<Board, { label: string; blurb: string; empty: string }> = {
  lender: {
    label: 'Top lenders',
    blurb: 'Students whose borrowers rated them best.',
    empty: 'No lenders have been rated yet. Rankings appear after the first loans are returned and rated.',
  },
  borrower: {
    label: 'Top borrowers',
    blurb: 'Students whose lenders rated them best.',
    empty: 'No borrowers have been rated yet. Rankings appear after the first loans are returned and rated.',
  },
}

export function Leaderboard({ client, studentId }: { client: SupabaseClient; studentId: string }) {
  const [board, setBoard] = useState<Board>('lender')
  const [retry, setRetry] = useState(0)
  const [result, setResult] = useState<Entry[] | 'loading' | 'error'>('loading')

  useEffect(() => {
    let active = true
    async function load() {
      setResult('loading')
      try {
        const { data, error } = await client.rpc('get_rating_leaderboard', { p_kind: board, p_limit: limit })
        if (active) setResult(error || !Array.isArray(data) ? 'error' : data as Entry[])
      } catch {
        if (active) setResult('error')
      }
    }
    void load()
    const refresh = () => { void load() }
    window.addEventListener(ratingsChanged, refresh)
    return () => {
      active = false
      window.removeEventListener(ratingsChanged, refresh)
    }
  }, [client, board, retry])

  return (
    <>
      <div className="student-page-heading">
        <p className="student-eyebrow">Community</p>
        <h1>Leaderboards</h1>
        <p>See who the CIT community rates highest as a lender and as a borrower.</p>
      </div>
      <div className="listing-filters" role="group" aria-label="Choose a leaderboard">
        {(Object.keys(boards) as Board[]).map((option) => (
          <button key={option} type="button" className="student-secondary" aria-pressed={board === option}
            onClick={() => setBoard(option)}>{boards[option].label}</button>
        ))}
      </div>
      <p className="student-muted leaderboard-note">
        {boards[board].blurb} Scores based on fewer ratings are weighted closer to 3.5 stars.
      </p>

      {result === 'loading' && <RowSkeleton label="Loading the leaderboard…" count={5} />}
      {result === 'error' && <div className="student-empty" role="alert">
        <p>Couldn’t load the leaderboard.</p>
        <button type="button" className="student-secondary" onClick={() => setRetry(retry + 1)}>Try again</button>
      </div>}
      {Array.isArray(result) && !result.length && <div className="student-empty"><p>{boards[board].empty}</p></div>}
      {Array.isArray(result) && result.length > 0 && (
        <ol className="leaderboard" aria-label={boards[board].label}>
          {result.map((entry, index) => {
            const me = entry.profile_id === studentId
            const detached = index === limit && entry.rank > result[index - 1].rank + 1
            return (
              <li key={entry.profile_id} className="leaderboard-item">
                {detached && <span className="leaderboard-gap" aria-hidden="true">⋮</span>}
                <div className="student-panel leaderboard-row" data-me={me || undefined}
                  data-podium={entry.rank <= 3 ? entry.rank : undefined}>
                  <span className="leaderboard-rank"><span className="visually-hidden">Rank </span>{entry.rank}</span>
                  <Avatar client={client} userId={entry.profile_id} name={entry.full_name} />
                  <span className="leaderboard-name">
                    <strong title={entry.full_name}>{entry.full_name}</strong>
                    {me && <span className="student-pill">You</span>}
                  </span>
                  <StarDisplay value={entry.rating_avg} count={entry.rating_count} />
                </div>
              </li>
            )
          })}
        </ol>
      )}
    </>
  )
}
