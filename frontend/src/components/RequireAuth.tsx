import { Navigate, Outlet, useLocation } from 'react-router-dom'
import { useAuth } from '../auth/AuthContext'

// Pages inside this wrapper need a signed-in user.
// (The backend ALSO checks every request; this only improves the experience.)
export default function RequireAuth() {
  const { user } = useAuth()
  const location = useLocation()
  if (user === undefined) return <p className="text-center text-slate-600">Loading…</p>
  if (user === null) {
    return <Navigate to="/login" replace state={{ from: location.pathname, notice: 'Please sign in to continue.' }} />
  }
  return <Outlet />
}
