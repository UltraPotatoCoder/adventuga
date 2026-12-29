import { useState, type FormEvent } from 'react'
import { useLocation, useNavigate } from 'react-router'
import { api } from './api.ts'
import { useSession } from './session.tsx'

export function AuthPage() {
  const { config, setUser } = useSession()
  const location = useLocation()
  const navigate = useNavigate()
  // The token is behind the #, which browsers never send, so it does not end up in server logs.
  const resetToken = location.pathname === '/reset' ? location.hash.slice(1) : ''
  const [mode, setMode] = useState<'login' | 'register'>('login')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [forgot, setForgot] = useState(false)
  const registering = !resetToken && mode === 'register'
  const newPassword = registering || resetToken !== ''

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const field = (name: string) => String(form.get(name) ?? '')
    setBusy(true)
    setError('')
    try {
      if (resetToken) {
        const user = await api.resetPassword({ token: resetToken, password: field('password') })
        navigate('/routes', { replace: true })
        setUser(user)
        return
      }
      const credentials = { email: field('email'), password: field('password') }
      setUser(registering ? await api.register({ ...credentials, name: field('name') }) : await api.login(credentials))
    } catch (e) {
      setError((e as Error).message)
      setBusy(false)
    }
  }

  return (
    <main className="auth">
      <form className="card auth-card" onSubmit={submit}>
        <div className="brand">
          <img src="/icon.svg" alt="" width="36" height="36" />
          <span>Adventuga</span>
        </div>
        <h1>{resetToken ? 'Choose a new password' : registering ? 'Create your account' : 'Log in'}</h1>
        {registering && (
          <label>Name<input name="name" autoComplete="name" required maxLength={80} /></label>
        )}
        {!resetToken && <label>Email<input name="email" type="email" autoComplete="email" required maxLength={254} /></label>}
        <label>
          Password
          <input
            name="password"
            type="password"
            autoComplete={newPassword ? 'new-password' : 'current-password'}
            required
            minLength={newPassword ? 10 : undefined}
            maxLength={200}
          />
          {newPassword && <small>At least 10 characters</small>}
        </label>
        {error && <p className="error-text" role="alert">{error}</p>}
        <button className="button primary" disabled={busy}>{resetToken ? 'Save password' : registering ? 'Create account' : 'Log in'}</button>
        {resetToken && (
          <button type="button" className="link-button" onClick={() => { navigate('/', { replace: true }); setError('') }}>
            Back to log in
          </button>
        )}
        {!newPassword && !forgot && (
          <button type="button" className="link-button" onClick={() => setForgot(true)}>Forgot your password?</button>
        )}
        {!newPassword && forgot && <p className="muted">Ask the person who runs this site for a reset link.</p>}
        {!resetToken && (config.signupsOpen || registering) && (
          <button type="button" className="link-button" onClick={() => { setMode(registering ? 'login' : 'register'); setError('') }}>
            {registering ? 'I already have an account' : 'Create an account'}
          </button>
        )}
      </form>
    </main>
  )
}
