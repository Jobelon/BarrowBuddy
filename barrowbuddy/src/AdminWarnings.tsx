import { useEffect, useState } from 'react'
import type { SupabaseClient } from '@supabase/supabase-js'
import { MotionButton } from './MotionButton'

type Warning = { id: string; reason: string; created_at: string }

/** Students see formal rule warnings until they acknowledge them. */
export function AdminWarnings({ client, studentId }: { client: SupabaseClient; studentId: string }) {
  const [warnings, setWarnings] = useState<Warning[]>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    let active = true
    async function load() {
      const { data, error } = await client.from('admin_warnings')
        .select('id, reason, created_at').eq('student_id', studentId)
        .is('acknowledged_at', null).order('created_at', { ascending: false }).limit(10)
      if (active && !error) setWarnings(data ?? [])
    }
    const refresh = () => { void load().catch(() => {}) }
    refresh()
    const timer = window.setInterval(refresh, 30_000)
    window.addEventListener('focus', refresh)
    return () => { active = false; window.clearInterval(timer); window.removeEventListener('focus', refresh) }
  }, [client, studentId])

  const current = warnings[0]
  if (!current) return null

  async function acknowledge() {
    if (!current || busy) return
    setBusy(true)
    setError('')
    try {
      const { error } = await client.rpc('acknowledge_admin_warning', { p_warning_id: current.id })
      if (error) throw error
      setWarnings((items) => items.filter((item) => item.id !== current.id))
    } catch {
      setError('Couldn’t acknowledge this warning. Please try again.')
    } finally {
      setBusy(false)
    }
  }

  return <section className="admin-warning" role="alert" aria-label="System administrator warning">
    <div>
      <strong>System administrator warning</strong>
      <time dateTime={current.created_at}>{new Date(current.created_at).toLocaleDateString()}</time>
    </div>
    <p>{current.reason}</p>
    {warnings.length > 1 && <p className="student-muted">{warnings.length - 1} more {warnings.length === 2 ? 'warning' : 'warnings'} to review.</p>}
    {error && <p className="form-error">{error}</p>}
    <MotionButton type="button" className="student-secondary" busy={busy} busyLabel="Saving…"
      onClick={() => void acknowledge()}>Acknowledge warning</MotionButton>
  </section>
}
