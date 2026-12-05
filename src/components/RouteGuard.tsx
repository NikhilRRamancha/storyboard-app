import { useState, type ReactElement } from 'react'
import { Link, matchRoutes, useLocation, type Location } from 'react-router-dom'
import { useProjectAccess } from '../hooks/queries'
import { authClient } from '../lib/auth-client'
import { workspaceRoutes } from '../lib/routes'

export function RouteGuard({ children }: { children: (location: Location) => ReactElement }) {
  const { data: session, isPending: sessionPending, error: sessionError } = authClient.useSession()
  const location = useLocation()
  const { pathname } = location
  const [lastAllowedLocation, setLastAllowedLocation] = useState<Location | null>(null)
  const match = matchRoutes([...workspaceRoutes], pathname)?.[0]
  const permission = match?.route.permission ?? null
  const projectId = match?.params.projectId ?? ''
  const access = useProjectAccess(projectId, Boolean(session && permission))

  const allowed = Boolean(session && !sessionPending && !sessionError
    && (!permission || (projectId && !access.isPending && !access.error
      && (permission === 'canManageProject' ? access.data?.canManageProject : access.data?.permissions[permission]))))
  // Keep the last authorized tree mounted while another route is checked.
  if (allowed && lastAllowedLocation !== location) setLastAllowedLocation(location)

  let message: ReactElement | null = null
  if (sessionPending) message = <div className="auth-loading" role="status">Checking your session…</div>
  else if (sessionError) message = <div className="auth-loading" role="alert">Could not check your session: {sessionError.message}</div>
  else if (!session) message = <div className="auth-loading" role="alert">Sign in to access this page.</div>
  else if (permission && !projectId) message = <div className="auth-loading" role="alert">Project not found.</div>
  else if (permission && access.isPending) message = <div className="auth-loading" role="status">Checking project access…</div>
  else if (permission && access.error) message = <div className="auth-loading" role="alert">Could not check project access: {access.error.message} <Link className="breadcrumb-link" to="/">All projects</Link></div>
  else if (!allowed) message = <div className="auth-loading" role="alert">You do not have permission to open this page. <Link className="breadcrumb-link" to="/">All projects</Link></div>

  const renderedLocation = allowed ? location : lastAllowedLocation
  return (
    <>
      {renderedLocation && <div hidden={!allowed}>{children(renderedLocation)}</div>}
      {message}
    </>
  )
}
