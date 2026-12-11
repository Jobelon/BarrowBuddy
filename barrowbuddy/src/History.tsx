import { useEffect, useState } from 'react'
import type { SupabaseClient } from '@supabase/supabase-js'
import { ListingPicture, pictureBucket } from './StudentListings'
import { RowSkeleton } from './Skeleton'
import { StarDisplay } from './Stars'

type Loan = {
  id: string
  item_id: string
  borrower_id: string
  accepted_at: string | null
  returned_at: string | null
  due_at: string | null
  item: { name: string; owner_id: string; image_path: string | null } | null
}

type View = 'all' | 'borrowed' | 'lent'
const views: Record<View, string> = { all: 'All', borrowed: 'Borrowed', lent: 'Lent' }
const pageSize = 15

const sameYear = (date: Date) => date.getFullYear() === new Date().getFullYear()
function shortDate(value: string) {
  const date = new Date(value)
  return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric', ...(sameYear(date) ? {} : { year: 'numeric' }) })
}

function returnTiming(loan: Loan) {
  if (!loan.due_at || !loan.returned_at) return null
  return new Date(loan.returned_at).getTime() <= new Date(loan.due_at).getTime() ? 'on-time' : 'late'
}

function emptyMessage(view: View) {
  if (view === 'borrowed') return 'You haven’t returned anything you borrowed yet.'
  if (view === 'lent') return 'None of your items have been borrowed and returned yet.'
  return 'Your finished loans will appear here once an item is returned.'
}

export function History({ client, studentId }: { client: SupabaseClient; studentId: string }) {
  const [view, setView] = useState<View>('all')
  const [page, setPage] = useState(0)
  const [retry, setRetry] = useState(0)
  const [result, setResult] = useState<Loan[] | 'loading' | 'error'>('loading')
  const [counts, setCounts] = useState<{ borrowed: number; lent: number } | null>(null)
  const [names, setNames] = useState<Record<string, string>>({})
  const [pictures, setPictures] = useState<Record<string, string>>({})
  const [lenderStars, setLenderStars] = useState<Record<string, number>>({})
  const [reviewed, setReviewed] = useState<Set<string>>(new Set())

  useEffect(() => {
    let active = true
    async function loadCounts() {
      const base = () => client.from('borrow_requests').select('id', { count: 'exact', head: true }).eq('status', 'returned')
      const [borrowed, lent] = await Promise.all([base().eq('borrower_id', studentId), base().neq('borrower_id', studentId)])
      if (active && !borrowed.error && !lent.error) setCounts({ borrowed: borrowed.count ?? 0, lent: lent.count ?? 0 })
    }
    void loadCounts().catch(() => {})
    return () => { active = false }
  }, [client, studentId, retry])

  useEffect(() => {
    let active = true
    async function load() {
      setResult('loading')
      const start = page * pageSize
      let query = client.from('borrow_requests')
        .select('id, item_id, borrower_id, accepted_at, returned_at, due_at, item:items(name, owner_id, image_path)')
        .eq('status', 'returned')
        .order('returned_at', { ascending: false }).order('id').range(start, start + pageSize)
      if (view === 'borrowed') query = query.eq('borrower_id', studentId)
      if (view === 'lent') query = query.neq('borrower_id', studentId)
      try {
        const { data, error } = await query.overrideTypes<Loan[], { merge: false }>()
        if (!active) return
        if (error || !data) { setResult('error'); return }
        setResult(data)
        const shown = data.slice(0, pageSize)
        if (!shown.length) return

        const paths = [...new Set(shown.flatMap((loan) => loan.item?.image_path ? [loan.item.image_path] : []))]
        if (paths.length) void client.storage.from(pictureBucket).createSignedUrls(paths, 3600).then(({ data: signed }) => {
          if (active && signed) setPictures(Object.fromEntries(signed.flatMap((entry) =>
            entry.path && entry.signedUrl ? [[entry.path, entry.signedUrl]] : [])))
        }, () => {})

        const people = new Set(shown.flatMap((loan) => {
          const other = loan.borrower_id === studentId ? loan.item?.owner_id : loan.borrower_id
          return other ? [other] : []
        }))
        const borrowedIds = shown.filter((loan) => loan.borrower_id === studentId).map((loan) => loan.id)
        const [nameResults, starsResult, reviewedResult] = await Promise.all([
          Promise.allSettled([...people].map(async (id) => {
            const { data: name } = await client.rpc('get_profile_name', { p_profile_id: id })
            return [id, name] as const
          })),
          borrowedIds.length
            ? client.from('ratings').select('request_id, stars').eq('kind', 'lender').eq('rater_id', studentId)
              .in('request_id', borrowedIds).overrideTypes<{ request_id: string; stars: number }[], { merge: false }>()
            : Promise.resolve({ data: [] as { request_id: string; stars: number }[] }),
          shown.some((loan) => loan.borrower_id !== studentId)
            ? client.rpc('get_my_reviewed_request_ids')
            : Promise.resolve({ data: [] as { request_id: string }[] }),
        ])
        if (!active) return
        const resolved: Record<string, string> = {}
        for (const lookup of nameResults) {
          if (lookup.status === 'fulfilled' && typeof lookup.value[1] === 'string') resolved[lookup.value[0]] = lookup.value[1]
        }
        setNames(resolved)
        setLenderStars(Object.fromEntries((starsResult.data ?? []).map((row) => [row.request_id, Number(row.stars)])))
        setReviewed(new Set(Array.isArray(reviewedResult.data)
          ? reviewedResult.data.map((row: { request_id: string }) => row.request_id) : []))
      } catch {
        if (active) setResult('error')
      }
    }
    void load()
    return () => { active = false }
  }, [client, studentId, view, page, retry])

  return <>
    <div className="student-page-heading">
      <p className="student-eyebrow">Your activity</p>
      <h1>History</h1>
      <p>Every loan you’ve finished, as a borrower and as a lender.</p>
    </div>
    {counts && <div className="history-counts" aria-label="Loan totals">
      <div className="student-panel"><strong>{counts.borrowed}</strong><span>Borrowed and returned</span></div>
      <div className="student-panel"><strong>{counts.lent}</strong><span>Lent and returned</span></div>
    </div>}
    <div className="listing-filters" role="group" aria-label="Filter history">
      {(Object.keys(views) as View[]).map((option) => (
        <button key={option} type="button" className="student-secondary" aria-pressed={view === option}
          onClick={() => { setView(option); setPage(0) }}>{views[option]}</button>
      ))}
    </div>
    {result === 'loading' && <RowSkeleton label="Loading history…" avatar={false} count={3} />}
    {result === 'error' && <div className="student-empty" role="alert">
      <p>Couldn’t load your history.</p>
      <button type="button" className="student-secondary" onClick={() => setRetry(retry + 1)}>Try again</button>
    </div>}
    {Array.isArray(result) && <>
      {!result.length && <div className="student-empty">
        <p>{emptyMessage(view)}</p>
        {view !== 'lent' && <a className="student-primary" href="/browse">Browse items</a>}
      </div>}
      <ul className="request-list history-list">
        {result.slice(0, pageSize).map((loan) => {
          const borrowed = loan.borrower_id === studentId
          const other = borrowed ? loan.item?.owner_id : loan.borrower_id
          const name = other ? names[other] : undefined
          const timing = returnTiming(loan)
          const stars = lenderStars[loan.id]
          return <li key={loan.id} className="student-panel request-row history-row">
            <span className="request-thumb" aria-hidden="true">
              <ListingPicture key={loan.item?.image_path ?? 'none'}
                url={loan.item?.image_path ? pictures[loan.item.image_path] : undefined} name="" />
            </span>
            <div className="history-body">
              <span className="request-title">
                <h2>{loan.item?.name ?? 'Removed listing'}</h2>
                <span className="student-pill">{borrowed ? 'Borrowed' : 'Lent'}</span>
                {timing && <span className="student-pill" data-status={timing === 'late' ? 'declined' : 'accepted'}>
                  {timing === 'late' ? 'Returned late' : 'On time'}</span>}
              </span>
              <span className="request-person">
                {name ? `${borrowed ? 'From' : 'To'} ${name}` : borrowed ? 'From another student' : 'To another student'}
              </span>
              <span className="request-deadline">
                {loan.accepted_at ? `${shortDate(loan.accepted_at)} – ` : ''}{loan.returned_at ? `returned ${shortDate(loan.returned_at)}` : 'Returned'}
              </span>
              <span className="history-rating">
                {borrowed
                  ? stars ? <>You rated the lender <StarDisplay value={stars} size="sm" /></>
                    : <a href="/inbox">Rate this lender</a>
                  : reviewed.has(loan.id) ? 'You rated the borrower' : <a href="/inbox">Rate this borrower</a>}
              </span>
            </div>
          </li>
        })}
      </ul>
      {(page > 0 || result.length > pageSize) && <div className="student-actions student-pagination">
        <button type="button" className="student-secondary" disabled={page === 0} onClick={() => setPage(page - 1)}>Previous</button>
        <span>Page {page + 1}</span>
        <button type="button" className="student-secondary" disabled={result.length <= pageSize} onClick={() => setPage(page + 1)}>Next</button>
      </div>}
    </>}
  </>
}
