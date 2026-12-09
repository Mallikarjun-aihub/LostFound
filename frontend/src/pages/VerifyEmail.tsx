import { useEffect, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { api, ApiError } from '../api'
import { useAuth } from '../auth/AuthContext'
import { Alert, Card } from '../components/ui'

export default function VerifyEmail() {
  const [params] = useSearchParams()
  const token = params.get('token')
  const { user, refreshUser } = useAuth()
  const [state, setState] = useState<'loading' | 'ok' | 'error'>(token ? 'loading' : 'error')
  const [error, setError] = useState(token ? '' : 'This link is invalid or has expired.')
  const started = useRef(false) // the link is single-use: only call the backend once

  useEffect(() => {
    if (!token || started.current) return
    started.current = true
    api
      .verifyEmail(token)
      .then(async () => {
        setState('ok')
        if (user) await refreshUser()
      })
      .catch((e) => {
        setError(e instanceof ApiError ? e.message : 'Something went wrong.')
        setState('error')
      })
  }, [token, user, refreshUser])

  return (
    <Card title="Email verification">
      {state === 'loading' && <p className="text-slate-600">Verifying…</p>}
      {state === 'ok' && (
        <>
          <Alert kind="success">Your email is verified.</Alert>
          <Link to={user ? '/' : '/login'} className="mt-4 inline-block font-semibold text-brand-700 underline">
            {user ? 'Continue' : 'Sign in'}
          </Link>
        </>
      )}
      {state === 'error' && (
        <>
          <Alert kind="error">{error}</Alert>
          <p className="mt-4 text-sm text-slate-600">
            Sign in and use "Resend email" at the top of the page to get a new link.
          </p>
        </>
      )}
    </Card>
  )
}
