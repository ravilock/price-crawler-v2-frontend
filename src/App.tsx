import { useEffect, useState } from 'react'
import { isMonitoringRoute, MonitoringGuard, ProfileNavigation, roleLabel, useAppPath } from './auth/guards'
import { MonitoringPage } from './monitorings/MonitoringPage'
import { hostedAction, watchSession, type SessionState } from './auth/session'

export default function App() {
  const [session, setSession] = useState<SessionState>({ kind: 'starting' })
  const [actionPending, setActionPending] = useState(false)
  const [actionError, setActionError] = useState(false)
  const { pathname, navigate, goTo } = useAppPath()
  const viewingMonitorings = isMonitoringRoute(pathname)
  const canOpenAccount = 'client' in session
  useEffect(() => watchSession(setSession), [])

  async function openHostedPage(action: 'login' | 'register' | 'logout') {
    if (!('client' in session)) return
    setActionPending(true)
    setActionError(false)
    try {
      await hostedAction(session.client, action, pathname)
    } catch {
      setActionError(true)
      setActionPending(false)
    }
  }

  if (session.kind === 'signed-in') {
    const entrepreneur = session.profile.roles.includes('entrepreneur')
    return (
      <div className="app-frame">
        <aside className="side">
          <div>
            <p className="side-brand">Precifica</p>
            <p className="side-user">
              <strong>{session.profile.name}</strong>
              <span>{session.profile.roles.map(roleLabel).join(' · ') || 'Sem papel'}</span>
            </p>
          </div>
          <ProfileNavigation roles={session.profile.roles} pathname={pathname} navigate={navigate} />
          <button type="button" className="side-logout" disabled={actionPending} onClick={() => void openHostedPage('logout')}>
            Sair
          </button>
        </aside>
        <div className="main">
          {viewingMonitorings ? (
            <MonitoringGuard roles={session.profile.roles}>
              <MonitoringPage key={pathname} pathname={pathname} client={session.client}
                expire={session.expire} navigate={navigate} goTo={goTo} />
            </MonitoringGuard>
          ) : (
            <section>
              <header className="page-head">
                <h1>{session.profile.name}</h1>
                <p>{session.profile.email}</p>
              </header>
              <section className="panel account-card">
                <h2>Sua conta</h2>
                <ul className="role-list">
                  {session.profile.roles.map((role) => (
                    <li key={role}>
                      <strong>{roleLabel(role)}</strong>
                      <small>{role}</small>
                    </li>
                  ))}
                </ul>
                {entrepreneur ? (
                  <p>Você pode criar e acompanhar os monitoramentos dos seus produtos.</p>
                ) : (
                  <p>Monitoramentos ficam com a conta de empreendedor. O administrador usa o papel atribuído no Keycloak e vê o próprio perfil.</p>
                )}
                {entrepreneur && <p><a className="linkish" href="/monitorings" onClick={navigate}>Abrir monitoramentos</a></p>}
              </section>
            </section>
          )}
          {actionError && <p role="alert">A página da conta não pôde ser aberta. Tente de novo.</p>}
        </div>
      </div>
    )
  }

  return (
    <>
      <header className="topbar">
        <span>Precifica</span>
        <nav className="topbar-links" aria-label="Acesso">
          <button type="button" className="pill" disabled={actionPending || !canOpenAccount} onClick={() => void openHostedPage('login')}>Entrar</button>
          <button type="button" className="pill" disabled={actionPending || !canOpenAccount} onClick={() => void openHostedPage('register')}>Criar conta</button>
        </nav>
      </header>
      <div className="auth-stage">
        <section className="auth-card">
          <aside className="auth-aside">
            <div>
              <p className="auth-brand">Precifica</p>
              <h1>Compare preços do mercado local e acompanhe o que você monitora.</h1>
              <p>Entrar e criar conta abrem a página de identidade do projeto. O papel de administrador não é criado neste cadastro.</p>
              <div className="auth-bars" aria-hidden="true">
                <span style={{ height: '38%' }} />
                <span style={{ height: '58%' }} />
                <span style={{ height: '46%' }} />
                <span style={{ height: '78%' }} />
                <span style={{ height: '100%' }} />
              </div>
            </div>
            <small>© Precifica</small>
          </aside>
          <div className="auth-form">
            <div className="auth-form-inner">
              <h2>Entrar na sua conta</h2>
              <p className="lead">O acesso e o cadastro acontecem na página segura de identidade.</p>
              {session.kind === 'starting' && <p role="status">Preparando o acesso…</p>}
              {session.kind === 'startup-error' && (
                <>
                  <p role="alert">O acesso está temporariamente indisponível.</p>
                  <button type="button" className="btn" onClick={() => window.location.reload()}>Tentar de novo</button>
                </>
              )}
              {session.kind === 'signed-out' && (
                <>
                  {viewingMonitorings && <p role="alert">Entre para acessar os monitoramentos.</p>}
                  {session.expired && <p role="status">Sua sessão terminou. Entre de novo para continuar.</p>}
                  <div className="stack">
                    <button type="button" className="btn" disabled={actionPending} onClick={() => void openHostedPage('login')}>Entrar</button>
                    <button type="button" className="btn ghost" disabled={actionPending} onClick={() => void openHostedPage('register')}>Criar conta</button>
                  </div>
                </>
              )}
              {session.kind === 'loading-profile' && <p role="status">Carregando seu perfil…</p>}
              {session.kind === 'profile-error' && (
                <>
                  <p role="alert">Não foi possível carregar o seu perfil.</p>
                  <div className="stack">
                    <button type="button" className="btn" disabled={actionPending} onClick={session.retry}>Tentar de novo</button>
                    <button type="button" className="btn ghost" disabled={actionPending} onClick={() => void openHostedPage('logout')}>Sair</button>
                  </div>
                </>
              )}
              {actionError && <p role="alert">A página da conta não pôde ser aberta. Tente de novo.</p>}
            </div>
          </div>
        </section>
      </div>
    </>
  )
}
