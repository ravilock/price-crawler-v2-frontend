import { useEffect, useState, type MouseEvent, type ReactNode } from 'react'

export const monitoringsPath = '/monitorings'
export const catalogPath = '/catalog'
export const notificationsPath = '/notifications'
export const groupsPath = '/interest-groups'
export const operationsPath = '/operations'

export function isArea(pathname: string, path: string) {
  return pathname === path || pathname.startsWith(path + '/')
}

export function isMonitoringRoute(pathname: string) {
  return isArea(pathname, monitoringsPath)
}

export function isCatalogRoute(pathname: string) {
  return isArea(pathname, catalogPath)
}

export function isNotificationsRoute(pathname: string) {
  return isArea(pathname, notificationsPath)
}

export function isGroupsRoute(pathname: string) {
  return isArea(pathname, groupsPath)
}

export function isOperationsRoute(pathname: string) {
  return isArea(pathname, operationsPath)
}

export function isReturnPath(pathname: string) {
  return pathname !== '/'
}

export function canManageMonitorings(roles: readonly string[]) {
  return roles.includes('entrepreneur')
}

export function canOperateCatalog(roles: readonly string[]) {
  return roles.includes('manager') || roles.includes('admin')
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
  const [location, setLocation] = useState(() => window.location.pathname + window.location.search)

  useEffect(() => {
    const syncPath = () => setLocation(window.location.pathname + window.location.search)
    window.addEventListener('popstate', syncPath)
    return () => window.removeEventListener('popstate', syncPath)
  }, [])

  // Keep pathname separate from the query string so route checks and path
  // parsing never see filter parameters. A list view reads the search string.
  const queryIndex = location.indexOf('?')
  const pathname = queryIndex === -1 ? location : location.slice(0, queryIndex)
  const search = queryIndex === -1 ? '' : location.slice(queryIndex)

  function goTo(nextPath: string) {
    if (nextPath === location) return
    window.history.pushState(null, '', nextPath)
    setLocation(nextPath)
  }

  function navigate(event: MouseEvent<HTMLAnchorElement>) {
    if (event.defaultPrevented || event.button !== 0 || event.metaKey ||
        event.ctrlKey || event.shiftKey || event.altKey) return

    event.preventDefault()
    goTo(event.currentTarget.pathname + event.currentTarget.search)
  }

  return { pathname, search, navigate, goTo }
}

export function ProfileNavigation({ roles, pathname, navigate }: {
  roles: readonly string[]
  pathname: string
  navigate: (event: MouseEvent<HTMLAnchorElement>) => void
}) {
  return (
    <nav className="side-nav" aria-label="Menu da conta">
      <a className="side-link" href="/" onClick={navigate} aria-current={pathname === '/' ? 'page' : undefined}>Início</a>
      <a className="side-link" href={catalogPath} onClick={navigate} aria-current={isCatalogRoute(pathname) ? 'page' : undefined}>Catálogo</a>
      {canManageMonitorings(roles) && (
        <a className="side-link" href={monitoringsPath} onClick={navigate}
          aria-current={isMonitoringRoute(pathname) ? 'page' : undefined}>Monitoramentos</a>
      )}
      {canManageMonitorings(roles) && (
        <a className="side-link" href={notificationsPath} onClick={navigate}
          aria-current={isNotificationsRoute(pathname) ? 'page' : undefined}>Alertas</a>
      )}
      {canManageMonitorings(roles) && (
        <a className="side-link" href={groupsPath} onClick={navigate}
          aria-current={isGroupsRoute(pathname) ? 'page' : undefined}>Grupos</a>
      )}
      {canOperateCatalog(roles) && (
        <a className="side-link" href={operationsPath} onClick={navigate}
          aria-current={isOperationsRoute(pathname) ? 'page' : undefined}>Operação</a>
      )}
    </nav>
  )
}

export function MonitoringGuard({ roles, navigate, children }: { roles: readonly string[]; navigate: (event: MouseEvent<HTMLAnchorElement>) => void; children: ReactNode }) {
  if (!canManageMonitorings(roles)) {
    return (
      <div className="panel" role="alert">
        <p>Acesso negado. Esta área exige o papel de empreendedor.</p>
        <p><a className="linkish" href={catalogPath} onClick={navigate}>Voltar ao catálogo</a></p>
      </div>
    )
  }
  return children
}

export function OperationGuard({ roles, navigate, children }: { roles: readonly string[]; navigate: (event: MouseEvent<HTMLAnchorElement>) => void; children: ReactNode }) {
  if (!canOperateCatalog(roles)) {
    return (
      <div className="panel" role="alert">
        <p>Acesso negado. A operação do catálogo exige o papel de gestor ou administrador.</p>
        <p><a className="linkish" href={catalogPath} onClick={navigate}>Voltar ao catálogo</a></p>
      </div>
    )
  }
  return children
}
