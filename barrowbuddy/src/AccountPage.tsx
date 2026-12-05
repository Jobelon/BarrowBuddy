import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import type { SupabaseClient, User } from '@supabase/supabase-js'
import { ProfileFields, SubmitButton } from './AuthFields'
import { AuthLayout } from './AuthLayout'
import { profileColumns, readProfile } from './auth'
import type { ProfileDetails } from './auth'
import { StudentArea } from './StudentArea'
import { AdminConsole } from './AdminConsole'
import { MotionButton } from './MotionButton'

type ProfileState =
  | { kind: 'loading' }
  | { kind: 'error' }
  | { kind: 'complete'; profile: ProfileDetails; role: Role }
  | { kind: 'suspended'; reason: string | null; since: string }
  | { kind: 'incomplete'; profile?: Partial<ProfileDetails>; exists: boolean }

type Role = 'student' | 'admin'
type Account = { role: Role; suspended_at: string | null; suspended_reason: string | null }

/** Role and suspension for the signed-in account. Works before the admin migrations are applied. */
async function fetchAccount(client: SupabaseClient): Promise<Account> {
  const { data, error } = await client.rpc('my_account')
  if (!error) {
    const row = (Array.isArray(data) ? data[0] : data) as Partial<Account> | undefined
    return { role: row?.role === 'admin' ? 'admin' : 'student', suspended_at: row?.suspended_at ?? null,
      suspended_reason: row?.suspended_reason ?? null }
  }
  if (error.code !== 'PGRST202' && error.code !== '42883') throw error
  const { data: admin } = await client.rpc('is_admin')
  return { role: admin === true ? 'admin' : 'student', suspended_at: null, suspended_reason: null }
}

async function fetchProfile(client: SupabaseClient, id: string) {
  const { data, error } = await client.from('profiles').select(profileColumns).eq('id', id).maybeSingle()
  if (error) throw error
  return data
}

async function saveProfile(client: SupabaseClient, id: string, fields: ProfileDetails, exists: boolean) {
  const table = client.from('profiles')
  const request = exists ? table.update(fields).eq('id', id) : table.insert(fields)
  const { data, error } = await request.select(profileColumns).single()
  if (!error) return readProfile(data)

  // A confirmation link and an existing session can finish onboarding in different tabs.
  if (!exists && error.code === '23505') return readProfile(await fetchProfile(client, id))
  return null
}

export function AccountPage({ client, user }: { client: SupabaseClient; user: User }) {
  const [draft] = useState(() => readProfile(user.user_metadata.borrowbuddy_profile))
  const [hasDraftMetadata] = useState(() => Object.hasOwn(user.user_metadata, 'borrowbuddy_profile'))
  const [status, setStatus] = useState<ProfileState>({ kind: 'loading' })
  const [attempt, setAttempt] = useState(0)
  const [busy, setBusy] = useState(false)
  const [signingOut, setSigningOut] = useState(false)
  const [error, setError] = useState('')
  const id = user.id

  useEffect(() => {
    let active = true
    let role: Role = 'student'
    async function load() {
      try {
        const account = await fetchAccount(client)
        if (!active) return
        if (account.suspended_at) {
          setStatus({ kind: 'suspended', reason: account.suspended_reason, since: account.suspended_at })
          return
        }
        role = account.role
        const existing = await fetchProfile(client, id)
        if (!active) return
        const saved = readProfile(existing) ?? (draft ? await saveProfile(client, id, draft, Boolean(existing)) : null)
        if (!active) return

        if (saved) {
          setStatus({ kind: 'complete', profile: saved, role })
          if (hasDraftMetadata) await client.auth.updateUser({ data: { borrowbuddy_profile: null } })
        } else {
          setStatus({ kind: 'incomplete', exists: Boolean(existing), profile: draft ?? existing ?? undefined })
        }
      } catch {
        if (active) setStatus({ kind: 'error' })
      }
    }
    void load()
    return () => { active = false }
  }, [attempt, client, draft, hasDraftMetadata, id])

  async function completeProfile(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy || status.kind !== 'incomplete') return
    const fields = readProfile(Object.fromEntries(new FormData(event.currentTarget)))
    if (!fields) {
      setError('Enter your full name, student ID number, and program.')
      return
    }

    setBusy(true)
    setError('')
    try {
      const saved = await saveProfile(client, id, fields, status.exists)
      if (!saved) {
        setError('We couldn’t save your profile. Check your student ID and try again.')
        return
      }
      setStatus({ kind: 'complete', profile: saved, role: 'student' })
      if (hasDraftMetadata) await client.auth.updateUser({ data: { borrowbuddy_profile: null } })
    } catch {
      setError('We couldn’t reach Barrow Buddy. Try again.')
    } finally {
      setBusy(false)
    }
  }

  async function signOut() {
    if (signingOut) return
    setError('')
    setBusy(true)
    setSigningOut(true)
    try {
      const { error } = await client.auth.signOut({ scope: 'local' })
      if (error) throw error
    } catch {
      // Local sign-out can clear this device before server revocation fails.
      const session = await client.auth.getSession().catch(() => null)
      if (!session || session.error || session.data.session) {
        setError('We couldn’t sign you out. Try again.')
        setBusy(false)
        setSigningOut(false)
        return
      }
    }
    window.location.replace('/login')
  }

  if (status.kind === 'complete' && status.role === 'admin') {
    return <AdminConsole client={client} user={user} profile={status.profile} onSignOut={signOut}
      signingOut={busy} signOutError={error} />
  }

  if (status.kind === 'complete') {
    return <StudentArea client={client} user={user} profile={status.profile} onSignOut={signOut}
      signingOut={busy} signOutError={error} onProfileSaved={(profile) => setStatus({ kind: 'complete', profile, role: 'student' })} />
  }

  return (
    <AuthLayout scene="pass">
      {status.kind === 'loading' && <p role="status">Opening your student profile…</p>}
      {status.kind === 'suspended' && <>
        <h1>Your account is deactivated.</h1>
        <p className="intro">A system administrator deactivated this account on{' '}
          {new Date(status.since).toLocaleDateString(undefined, { dateStyle: 'long' })}. While it is deactivated you
          can’t borrow, lend, or message on Barrow Buddy, and your listings are hidden.</p>
        {status.reason && <p className="suspended-reason"><strong>Reason:</strong> {status.reason}</p>}
        <p className="intro">If you think this is a mistake, contact the CIT system administrator.</p>
      </>}
      {status.kind === 'error' && <>
        <h1>We couldn’t open your profile.</h1>
        <p className="intro">Check your connection and try again.</p>
        <button className="primary-button" type="button" onClick={() => {
          setStatus({ kind: 'loading' })
          setAttempt(attempt + 1)
        }}>Retry</button>
      </>}
      {status.kind === 'incomplete' && <>
        <h1>Complete your profile.</h1>
        <p className="intro">Add your student details to finish setting up Barrow Buddy.</p>
        <form className="auth-form" onSubmit={completeProfile} aria-busy={busy}>
          <ProfileFields profile={status.profile} />
          <SubmitButton busy={busy}>{busy ? 'Please wait…' : 'Save profile'}</SubmitButton>
        </form>
      </>}
      {error && <p className="form-error" role="alert">{error}</p>}
      <MotionButton className="text-button" type="button" busy={signingOut} disabled={busy}
        busyLabel="Signing out…" onClick={signOut}>Sign out</MotionButton>
    </AuthLayout>
  )
}
