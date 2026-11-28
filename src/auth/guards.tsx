import { useEffect, useState, type MouseEvent, type ReactNode } from 'react'

export const monitoringsPath = '/monitorings'

export function isMonitoringRoute(pathname: string) {
  return pathname === monitoringsPath || pathname.startsWith(monitoringsPath + '/')
}

export function canManageMonitorings(roles: readonly string[]) {
  return roles.includes('entrepreneur')
}

const roleNames: Record<string, string> = {
  end_user: 'Consumidor',
  entrepreneur: 'Empreendedor',
  manager: 'Gestor',
  admin: 'Administrador',
}

export function roleLabel(role: string) {
  return roleNames[role] ?? role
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
    <nav className="side-nav" aria-label="Menu da conta">
      <a className="side-link" href="/" onClick={navigate} aria-current={pathname === '/' ? 'page' : undefined}>Início</a>
      {canManageMonitorings(roles) && (
        <a className="side-link" href={monitoringsPath} onClick={navigate}
          aria-current={isMonitoringRoute(pathname) ? 'page' : undefined}>Monitoramentos</a>
      )}
    </nav>
  )
}

export function MonitoringGuard({ roles, children }: { roles: readonly string[]; children: ReactNode }) {
  if (!canManageMonitorings(roles)) {
    return <p className="panel" role="alert">Acesso negado. Monitoramentos exigem o papel de empreendedor.</p>
  }
  return children
}
