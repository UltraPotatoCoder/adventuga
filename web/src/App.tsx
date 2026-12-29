import { LogOut, Route as RouteIcon } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { Link, Navigate, NavLink, Route, Routes, useLocation } from 'react-router'
import type { AppConfig, Units, User } from '../../shared/types.ts'
import { api } from './api.ts'
import { AuthPage } from './AuthPage.tsx'
import { RoutePage } from './RoutePage.tsx'
import { RoutesPage } from './RoutesPage.tsx'
import { SessionContext, useSession } from './session.tsx'

export function App() {
  const [config, setConfig] = useState<AppConfig>()
  const [user, setUser] = useState<User | null>(null)
  const [error, setError] = useState('')
  const location = useLocation()

  useEffect(() => {
    Promise.all([api.config(), api.me()]).then(
      ([loaded, me]) => {
        setUser(me.user)
        setConfig(loaded)
      },
      (e: Error) => setError(e.message),
    )
  }, [])

  const session = useMemo(() => (config ? { config, user, setUser } : null), [config, user])

  if (error) {
    return (
      <div className="center">
        <p>{error}</p>
        <button className="button" onClick={() => window.location.reload()}>Try again</button>
      </div>
    )
  }
  if (!session) return <div className="center muted">Loading…</div>

  return (
    <SessionContext value={session}>
      {user && location.pathname !== '/reset' ? (
        <>
          <Header />
          <Routes>
            <Route path="/routes" element={<RoutesPage />} />
            <Route path="/routes/:id" element={<RoutePage />} />
            <Route path="*" element={<Navigate to="/routes" replace />} />
          </Routes>
        </>
      ) : (
        <AuthPage />
      )}
    </SessionContext>
  )
}

function Header() {
  const { user, setUser } = useSession()
  const [error, setError] = useState('')

  const changeUnits = async (units: Units) => {
    try {
      setUser((await api.setUnits(units)).user)
      setError('')
    } catch (e) {
      setError((e as Error).message)
    }
  }
  const logout = async () => {
    try {
      await api.logout()
      setUser(null)
    } catch (e) {
      setError((e as Error).message)
    }
  }

  return (
    <header className="topbar">
      <Link to="/routes" className="brand">
        <img src="/icon.svg" alt="" width="32" height="32" />
        <span>Adventuga</span>
      </Link>
      <nav>
        <NavLink to="/routes"><RouteIcon size={16} /> Routes</NavLink>
      </nav>
      <div className="topbar-end">
        {error && <span className="error-text" role="alert">{error}</span>}
        <div className="toggle" role="group" aria-label="Units">
          {(['mi', 'km'] as const).map((units) => (
            <button key={units} aria-pressed={user!.units === units} onClick={() => changeUnits(units)}>{units}</button>
          ))}
        </div>
        <span className="user-name">{user!.name}</span>
        <button className="icon-button" onClick={logout} title="Log out" aria-label="Log out"><LogOut size={16} /></button>
      </div>
    </header>
  )
}
