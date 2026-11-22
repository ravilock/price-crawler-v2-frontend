import { useEffect, useState } from 'react'
import { hostedAction, watchSession, type SessionState } from './auth/session'

export default function App() {
  const [session, setSession] = useState<SessionState>({ kind: 'starting' })
  const [actionPending, setActionPending] = useState(false)
  const [actionError, setActionError] = useState(false)
  useEffect(() => watchSession(setSession), [])

  async function openHostedPage(action: 'login' | 'register' | 'logout') {
    if (!('client' in session)) return
    setActionPending(true)
    setActionError(false)
    try {
      await hostedAction(session.client, action)
    } catch {
      setActionError(true)
      setActionPending(false)
    }
  }

  return (
    <main>
      <h1>Price Crawler</h1>
      {session.kind === 'starting' && <p role="status">Preparing sign-in…</p>}
      {session.kind === 'startup-error' && (
        <>
          <p role="alert">Sign-in is temporarily unavailable.</p>
          <button onClick={() => window.location.reload()}>Try again</button>
        </>
      )}
      {session.kind === 'signed-out' && (
        <>
          {session.expired && <p role="status">Your session ended. Sign in again to continue.</p>}
          <div className="actions">
            <button disabled={actionPending} onClick={() => void openHostedPage('login')}>Sign in</button>
            <button disabled={actionPending} onClick={() => void openHostedPage('register')}>Register</button>
          </div>
        </>
      )}
      {session.kind === 'loading-profile' && <p role="status">Loading your profile…</p>}
      {session.kind === 'profile-error' && (
        <>
          <p role="alert">Your profile could not be loaded.</p>
          <div className="actions">
            <button disabled={actionPending} onClick={session.retry}>Retry</button>
            <button disabled={actionPending} onClick={() => void openHostedPage('logout')}>Sign out</button>
          </div>
        </>
      )}
      {session.kind === 'signed-in' && (
        <>
          <h2>{session.profile.name}</h2>
          <p>{session.profile.email}</p>
          <p>Roles: {session.profile.roles.join(', ')}</p>
          <button disabled={actionPending} onClick={() => void openHostedPage('logout')}>Sign out</button>
        </>
      )}
      {actionError && <p role="alert">The account page could not be opened. Try again.</p>}
    </main>
  )
}
