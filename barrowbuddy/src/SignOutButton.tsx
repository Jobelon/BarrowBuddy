import { MotionButton } from './MotionButton'

export function SignOutButton({ busy, onSignOut }: { busy: boolean; onSignOut: () => void }) {
  return <MotionButton type="button" className="student-notification admin-signout"
    aria-label={busy ? 'Signing out' : 'Sign out'} title="Sign out" busy={busy} onClick={onSignOut}>
    {!busy && <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"
      strokeLinejoin="round" aria-hidden="true"><path d="M15 4h3a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-3 M10 17l-5-5 5-5 M5 12h11" /></svg>
    }</MotionButton>
}
