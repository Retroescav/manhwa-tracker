import { useEffect, useState } from 'react'
import type { Session, SupabaseClient } from '@supabase/supabase-js'
import { supabase } from '../services/supabase'
import type { Database } from '../types/database'
import { Library } from './Library'
import { Review } from './Review'
import { BrandMark } from './BrandMark'

function SignIn({ client }: { client: SupabaseClient<Database> }) {
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [recovering, setRecovering] = useState(false)
  const [sent, setSent] = useState(false)
  const [email, setEmail] = useState('')
  return <main className="signin">
    <section>
      <BrandMark />
      <h1>Manhwa Tracker</h1>
      <form onSubmit={async event => {
        event.preventDefault()
        const fields = new FormData(event.currentTarget)
        setBusy(true)
        setError('')
        try {
          const result = recovering
            ? await client.auth.resetPasswordForEmail(email.trim(), {
              redirectTo: window.location.origin + window.location.pathname,
            })
            : await client.auth.signInWithPassword({ email: email.trim(), password: String(fields.get('password')) })
          if (result.error) setError(result.error.message)
          else if (recovering) setSent(true)
        } catch {
          setError('Could not connect to Supabase.')
        } finally {
          setBusy(false)
        }
      }}>
        <label>Email<input name="email" type="email" autoComplete="username" value={email} onChange={event => setEmail(event.target.value)} required /></label>
        {!recovering && <label>Password<input name="password" type="password" autoComplete="current-password" required /></label>}
        <button className="primary" disabled={busy}>{recovering ? 'Send reset link' : 'Sign in'}</button>
        <button type="button" className="quiet" disabled={busy} onClick={() => {
          setRecovering(value => !value); setError(''); setSent(false)
        }}>{recovering ? 'Back to sign in' : 'Forgot password?'}</button>
        {sent && <p role="status">Check your email for the password reset link.</p>}
        {error && <p role="alert" className="error">{error}</p>}
      </form>
    </section>
  </main>
}

function UpdatePassword({ client, complete }: { client: SupabaseClient<Database>; complete: () => void }) {
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  return <main className="signin"><section>
    <h1>Choose a new password</h1>
    <form onSubmit={async event => {
      event.preventDefault()
      const fields = new FormData(event.currentTarget)
      const password = String(fields.get('password'))
      if (password !== fields.get('confirmation')) {
        setError('The passwords do not match.')
        return
      }
      setBusy(true)
      setError('')
      try {
        const result = await client.auth.updateUser({ password })
        if (result.error) setError(result.error.message)
        else complete()
      } catch {
        setError('Could not connect to Supabase.')
      } finally {
        setBusy(false)
      }
    }}>
      <label>New password<input name="password" type="password" autoComplete="new-password" minLength={6} required /></label>
      <label>Confirm password<input name="confirmation" type="password" autoComplete="new-password" minLength={6} required /></label>
      <button className="primary" disabled={busy}>Update password</button>
      {error && <p role="alert" className="error">{error}</p>}
    </form>
  </section></main>
}

function Tracker({ client }: { client: SupabaseClient<Database> }) {
  const [session, setSession] = useState<Session | null | undefined>()
  const [passwordRecovery, setPasswordRecovery] = useState(false)
  useEffect(() => {
    const { data } = client.auth.onAuthStateChange((event, next) => {
      if (event === 'PASSWORD_RECOVERY') setPasswordRecovery(true)
      if (event === 'SIGNED_OUT') setPasswordRecovery(false)
      setSession(next)
    })
    return () => data.subscription.unsubscribe()
  }, [client])
  if (session === undefined) return <main className="signin"><p role="status">Loading session…</p></main>
  if (!session) return <SignIn client={client} />
  if (passwordRecovery) return <UpdatePassword client={client} complete={() => setPasswordRecovery(false)} />
  return <Library key={session.user.id} client={client} userId={session.user.id} />
}

export function App() {
  if (window.location.hash === '#review') return <div className="review"><Review /></div>
  if (!supabase) return <main className="signin"><p role="alert">Configure the Supabase URL and publishable key to sign in.</p></main>
  return <Tracker client={supabase} />
}
