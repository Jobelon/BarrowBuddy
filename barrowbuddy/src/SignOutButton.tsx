import { MotionButton } from './MotionButton'

export function SignOutButton({ busy, onSignOut }: { busy: boolean; onSignOut: () => void }) {
  return <MotionButton type="button" className="student-notification student-signout"
    aria-label={busy ? 'Signing out' : 'Sign out'} title="Sign out" busy={busy} onClick={onSignOut}>
    {!busy && <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"
      strokeLinejoin="round" aria-hidden="true"><path d="M10 4H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h4 M9 12h11m-5-5 5 5-5 5" /></svg>
    }</MotionButton>
}
