import { useRef, useState } from 'react'
import type { KeyboardEvent, PointerEvent } from 'react'

const starPath = 'M12 2.6l2.9 6 6.5.9-4.7 4.6 1.1 6.5L12 17.5l-5.8 3.1 1.1-6.5L2.6 9.5l6.5-.9z'

/** Ratings go in half-star steps, so the display rounds an average to the nearest half star. */
const nearestHalf = (value: number) => Math.min(5, Math.max(0, Math.round(value * 2) / 2))

function StarRow({ filled }: { filled: number }) {
  const stars = [0, 1, 2, 3, 4].map((index) => (
    <svg key={index} viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d={starPath} /></svg>
  ))
  return (
    <span className="stars" aria-hidden="true">
      <span className="stars-row stars-off">{stars}</span>
      <span className="stars-row stars-on" style={{ width: `${(filled / 5) * 100}%` }}>{stars}</span>
    </span>
  )
}

const plural = (count: number) => `${count} ${count === 1 ? 'rating' : 'ratings'}`

/** Read-only stars with the average and the number of ratings. */
export function StarDisplay({ value, count, size = 'md', emptyText = 'No ratings yet' }: {
  value: number | null | undefined
  count?: number | null
  size?: 'sm' | 'md' | 'lg'
  emptyText?: string
}) {
  const rated = typeof value === 'number' && Number.isFinite(value) && (count ?? 1) > 0
  if (!rated) return <span className={`rating-line rating-${size} rating-empty`}>{emptyText}</span>
  const label = `${value.toFixed(1)} out of 5 stars${typeof count === 'number' ? `, ${plural(count)}` : ''}`
  return (
    <span className={`rating-line rating-${size}`} role="img" aria-label={label}>
      <StarRow filled={nearestHalf(value)} />
      <span className="rating-number" aria-hidden="true">{value.toFixed(1)}</span>
      {typeof count === 'number' && <span className="rating-count" aria-hidden="true">({count})</span>}
    </span>
  )
}

/**
 * Pick 0.5 to 5 stars. Click or tap anywhere along the stars (the left half of a star is a half star),
 * or use the arrow keys (0.5 per press), Home, End, or a number key 1 to 5.
 */
export function StarInput({ value, onChange, label, disabled = false }: {
  value: number
  onChange: (value: number) => void
  label: string
  disabled?: boolean
}) {
  const box = useRef<HTMLSpanElement>(null)
  const [hover, setHover] = useState(0)

  function valueAt(event: PointerEvent<HTMLElement>) {
    const rect = box.current?.getBoundingClientRect()
    if (!rect || !rect.width) return 0
    return Math.min(5, Math.max(0.5, Math.ceil(((event.clientX - rect.left) / rect.width) * 10) / 2))
  }

  function onKeyDown(event: KeyboardEvent<HTMLSpanElement>) {
    if (disabled) return
    let next: number | null = null
    if (event.key === 'ArrowRight' || event.key === 'ArrowUp') next = Math.min(5, (value || 0) + 0.5)
    else if (event.key === 'ArrowLeft' || event.key === 'ArrowDown') next = Math.max(0.5, (value || 1) - 0.5)
    else if (event.key === 'Home') next = 0.5
    else if (event.key === 'End') next = 5
    else if (/^[1-5]$/.test(event.key)) next = Number(event.key)
    if (next === null) return
    event.preventDefault()
    onChange(next)
  }

  const shown = hover || value
  return (
    <span className="star-input-wrap">
      <span ref={box} className="star-input" role="slider" tabIndex={disabled ? -1 : 0} aria-label={label}
        aria-valuemin={0.5} aria-valuemax={5} aria-valuenow={value || undefined}
        aria-valuetext={value ? `${value} out of 5 stars` : 'Not rated yet'} aria-disabled={disabled || undefined}
        data-disabled={disabled || undefined}
        onKeyDown={onKeyDown}
        onPointerMove={(event) => { if (!disabled && event.pointerType === 'mouse') setHover(valueAt(event)) }}
        onPointerLeave={() => setHover(0)}
        onClick={(event) => {
          if (disabled) return
          const picked = valueAt(event as unknown as PointerEvent<HTMLElement>)
          if (picked) onChange(picked)
        }}>
        <StarRow filled={shown} />
      </span>
      <span className="star-input-value" aria-hidden="true">{shown ? shown.toFixed(1) : 'Tap to rate'}</span>
    </span>
  )
}
