import type { ButtonHTMLAttributes, ReactNode } from 'react'

type Props = ButtonHTMLAttributes<HTMLButtonElement> & {
  busy?: boolean
  busyLabel?: string
  success?: boolean
  successLabel?: string
  children: ReactNode
}

/** Shared progress and confirmation affordance for server-backed actions. */
export function MotionButton({ busy = false, busyLabel, success = false, successLabel, disabled,
  children, className = '', ...props }: Props) {
  const state = busy ? 'loading' : success ? 'success' : undefined
  return <button {...props} className={className} disabled={disabled || busy || success}
    aria-busy={busy || undefined} data-motion-state={state}>
    <span className="motion-button-label">{busy ? busyLabel ?? children : success ? successLabel ?? children : children}</span>
    {busy && <span className="motion-spinner" aria-hidden="true" />}
    {!busy && success && <svg className="motion-check" viewBox="0 0 20 20" fill="none" stroke="currentColor"
      strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="m4 10 4 4 8-8" />
    </svg>}
  </button>
}
