import { useEffect, useState, type MouseEvent, type ReactNode } from 'react'

export const monitoringsPath = '/monitorings'

export function isMonitoringRoute(pathname: string) {
  return pathname === monitoringsPath || pathname.startsWith(monitoringsPath + '/')
}

export function canManageMonitorings(roles: readonly string[]) {
  return roles.includes('entrepreneur')
}

export function useAppPath() {
  const [pathname, setPathname] = useState(() => window.location.pathname)

  useEffect(() => {
    const syncPath = () => setPathname(window.location.pathname)
    window.addEventListener('popstate', syncPath)
    return () => window.removeEventListener('popstate', syncPath)
  }, [])

  function goTo(nextPath: string) {
    if (nextPath === pathname) return
    window.history.pushState(null, '', nextPath)
    setPathname(nextPath)
  }

  function navigate(event: MouseEvent<HTMLAnchorElement>) {
    if (event.defaultPrevented || event.button !== 0 || event.metaKey ||
        event.ctrlKey || event.shiftKey || event.altKey) return

    event.preventDefault()
    goTo(event.currentTarget.pathname)
  }

  return { pathname, navigate, goTo }
}

export function ProfileNavigation({ roles, pathname, navigate }: {
  roles: readonly string[]
  pathname: string
  navigate: (event: MouseEvent<HTMLAnchorElement>) => void
}) {
  return (
    <nav aria-label="Account">
      <a href="/" onClick={navigate} aria-current={pathname === '/' ? 'page' : undefined}>Profile</a>
      {canManageMonitorings(roles) && (
        <a href={monitoringsPath} onClick={navigate}
          aria-current={isMonitoringRoute(pathname) ? 'page' : undefined}>Monitorings</a>
      )}
    </nav>
  )
}

export function MonitoringGuard({ roles, children }: { roles: readonly string[]; children: ReactNode }) {
  if (!canManageMonitorings(roles)) {
    return <p role="alert">Access denied. Monitorings require the entrepreneur role.</p>
  }
  return children
}
