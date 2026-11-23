import Keycloak, { type KeycloakConfig } from 'keycloak-js'
import { isMonitoringRoute } from './guards'

type Profile = {
  id: string
  name: string
  email: string
  roles: string[]
}

export type SessionState =
  | { kind: 'starting' }
  | { kind: 'startup-error' }
  | { kind: 'signed-out'; client: Keycloak; expired?: boolean }
  | { kind: 'loading-profile' }
  | { kind: 'profile-error'; client: Keycloak; retry: () => void }
  | { kind: 'signed-in'; client: Keycloak; profile: Profile; expire: () => void }

const returnPathKey = 'price-crawler:return-path'

let clientPromise: Promise<Keycloak> | undefined
let onTokenExpired: (() => void) | undefined

function initSession() {
  clientPromise ??= (async () => {
    const response = await fetch('/auth-config.json', { signal: AbortSignal.timeout(10_000) })
    if (!response.ok) throw new Error('Identity configuration is unavailable')
    const config: KeycloakConfig = await response.json()
    const client = new Keycloak(config)
    client.onTokenExpired = () => onTokenExpired?.()
    await client.init({
      flow: 'standard',
      pkceMethod: 'S256',
      redirectUri: callbackURL(),
      checkLoginIframe: false,
    })
    const returnPath = window.sessionStorage.getItem(returnPathKey)
    window.sessionStorage.removeItem(returnPathKey)
    if (client.authenticated && returnPath && isMonitoringRoute(returnPath)) {
      window.history.replaceState(null, '', returnPath)
      window.dispatchEvent(new PopStateEvent('popstate'))
    }
    return client
  })()
  return clientPromise
}

function callbackURL() {
  return new URL('/', window.location.origin).href
}

export function hostedAction(client: Keycloak, action: 'login' | 'register' | 'logout', returnPath: string) {
  if (action !== 'logout' && isMonitoringRoute(returnPath)) {
    window.sessionStorage.setItem(returnPathKey, returnPath)
  } else {
    window.sessionStorage.removeItem(returnPathKey)
  }
  return client[action]({ redirectUri: callbackURL() })
}

export function watchSession(onState: (state: SessionState) => void) {
  let client: Keycloak | undefined
  let refreshTimer: number | undefined
  let stopped = false
  let expired = false
  let profileRequest: AbortController | undefined

  function expire() {
    if (!client || stopped || expired) return
    expired = true
    window.clearInterval(refreshTimer)
    profileRequest?.abort()
    client.clearToken()
    onState({ kind: 'signed-out', client, expired: true })
  }

  function setState(state: SessionState) {
    if (!stopped) onState(state)
  }

  async function loadProfile(session: Keycloak, token: string, foreground: boolean) {
    const request = new AbortController()
    profileRequest = request
    if (foreground) setState({ kind: 'loading-profile' })
    try {
      const response = await fetch('/api/v1/me', {
        headers: { Authorization: `Bearer ${token}` },
        signal: AbortSignal.any([request.signal, AbortSignal.timeout(10_000)]),
      })
      if (response.status === 401) {
        expire()
        return
      }
      if (!response.ok) throw new Error('Profile is unavailable')
      const profile: Profile = await response.json()
      if (!request.signal.aborted) setState({ kind: 'signed-in', client: session, profile, expire })
    } catch {
      if (!request.signal.aborted) {
        setState({ kind: 'profile-error', client: session, retry: () => void refreshSession(true) })
      }
    } finally {
      profileRequest = undefined
    }
  }

  let refreshing = false
  async function refreshSession(load: boolean) {
    if (!client?.authenticated || stopped || refreshing || profileRequest) return
    const session = client
    refreshing = true
    try {
      const refreshed = await session.updateToken(30)
      if (expired) {
        session.clearToken()
        return
      }
      if (stopped) return
      if (!session.token) {
        expire()
      } else if (load || refreshed) {
        await loadProfile(session, session.token, load)
      }
    } catch {
      expire()
    } finally {
      refreshing = false
    }
  }

  void initSession().then((session) => {
    if (stopped) return
    client = session
    if (!session.authenticated) {
      setState({ kind: 'signed-out', client: session })
      return
    }
    onTokenExpired = expire
    refreshTimer = window.setInterval(() => void refreshSession(false), 10_000)
    void refreshSession(true)
  }, () => setState({ kind: 'startup-error' }))

  return () => {
    stopped = true
    window.clearInterval(refreshTimer)
    profileRequest?.abort()
    if (onTokenExpired === expire) onTokenExpired = undefined
  }
}
