import { useState, type FormEvent } from 'react'
import { api } from './api.ts'
import { useSession } from './session.tsx'

export function AuthPage() {
  const { config, setUser } = useSession()
  const [mode, setMode] = useState<'login' | 'register'>('login')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const registering = mode === 'register'

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const field = (name: string) => String(form.get(name) ?? '')
    setBusy(true)
    setError('')
    try {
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
        <h1>{registering ? 'Create your account' : 'Log in'}</h1>
        {registering && (
          <label>Name<input name="name" autoComplete="name" required maxLength={80} /></label>
        )}
        <label>Email<input name="email" type="email" autoComplete="email" required maxLength={254} /></label>
        <label>
          Password
          <input
            name="password"
            type="password"
            autoComplete={registering ? 'new-password' : 'current-password'}
            required
            minLength={registering ? 10 : undefined}
            maxLength={200}
          />
          {registering && <small>At least 10 characters</small>}
        </label>
        {error && <p className="error-text" role="alert">{error}</p>}
        <button className="button primary" disabled={busy}>{registering ? 'Create account' : 'Log in'}</button>
        {(config.signupsOpen || registering) && (
          <button type="button" className="link-button" onClick={() => { setMode(registering ? 'login' : 'register'); setError('') }}>
            {registering ? 'I already have an account' : 'Create an account'}
          </button>
        )}
      </form>
    </main>
  )
}
