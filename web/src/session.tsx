import { createContext, useContext } from 'react'
import type { AppConfig, User } from '../../shared/types.ts'

export interface Session {
  config: AppConfig
  user: User | null
  setUser: (user: User | null) => void
}

export const SessionContext = createContext<Session | null>(null)

export function useSession(): Session {
  return useContext(SessionContext)!
}

/** For pages that are only shown to someone who is logged in. */
export function useUser(): User {
  return useSession().user!
}
