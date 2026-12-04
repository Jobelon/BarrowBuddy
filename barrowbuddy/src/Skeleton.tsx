/** Shimmering placeholders shown while data loads. Each announces its label to screen readers once. */

export function ListingSkeleton({ label = 'Loading listings…', count = 6 }: { label?: string; count?: number }) {
  return <div className="student-listings" role="status" aria-label={label}>
    {Array.from({ length: count }, (_, index) => <div key={index} className="student-panel skeleton-card" aria-hidden="true">
      <div className="skeleton skeleton-photo" />
      <div className="skeleton-card-body">
        <div className="skeleton skeleton-line" style={{ width: '70%' }} />
        <div className="skeleton skeleton-line skeleton-thin" style={{ width: '45%' }} />
        <div className="skeleton skeleton-line skeleton-thin" style={{ width: '90%' }} />
        <div className="skeleton skeleton-button" />
      </div>
    </div>)}
  </div>
}

export function RowSkeleton({ label, count = 4, avatar = true, compact = false }: {
  label: string; count?: number; avatar?: boolean; compact?: boolean
}) {
  return <div className={compact ? 'skeleton-rows compact' : 'student-panel skeleton-rows'} role="status" aria-label={label}>
    {Array.from({ length: count }, (_, index) => <div key={index} className="skeleton-row" aria-hidden="true">
      {avatar && <div className="skeleton skeleton-avatar" />}
      <div className="skeleton-row-copy">
        <div className="skeleton skeleton-line" style={{ width: `${55 - index * 6}%` }} />
        <div className="skeleton skeleton-line skeleton-thin" style={{ width: `${80 - index * 9}%` }} />
      </div>
    </div>)}
  </div>
}

export function MessageSkeleton() {
  return <div className="skeleton-messages" role="status" aria-label="Loading messages…">
    {['58%', '42%', '66%', '36%'].map((width, index) => <div key={index} aria-hidden="true"
      className={index % 2 ? 'skeleton skeleton-bubble mine' : 'skeleton skeleton-bubble'} style={{ width }} />)}
  </div>
}
