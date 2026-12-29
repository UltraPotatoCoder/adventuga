import type { AppConfig, ImportResult, RouteDetail, RouteSummary, Units, User } from '../../shared/types.ts'

export class ApiError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

async function request<T>(method: string, url: string, body?: unknown): Promise<T> {
  let response: Response
  try {
    response = await fetch(url, {
      method,
      ...(body instanceof FormData
        ? { body }
        : body !== undefined
          ? { body: JSON.stringify(body), headers: { 'content-type': 'application/json' } }
          : {}),
    })
  } catch {
    throw new ApiError(0, 'The server cannot be reached. Check your connection and try again.')
  }
  const data = response.status === 204 ? undefined : await response.json().catch(() => undefined)
  // An import where every file failed still says why, file by file.
  if (!response.ok && !data?.failed) throw new ApiError(response.status, data?.error ?? 'Something went wrong')
  return data as T
}

export const api = {
  config: () => request<AppConfig>('GET', '/api/config'),
  me: () => request<{ user: User | null }>('GET', '/api/me'),
  setUnits: (units: Units) => request<{ user: User }>('PATCH', '/api/me', { units }),
  register: (body: { name: string; email: string; password: string }) => request<User>('POST', '/api/auth/register', body),
  login: (body: { email: string; password: string }) => request<User>('POST', '/api/auth/login', body),
  resetPassword: (body: { token: string; password: string }) => request<User>('POST', '/api/auth/reset', body),
  logout: () => request<void>('POST', '/api/auth/logout'),
  routes: () => request<RouteSummary[]>('GET', '/api/routes'),
  route: (id: string) => request<RouteDetail>('GET', `/api/routes/${id}`),
  updateRoute: (id: string, body: { name?: string; description?: string }) =>
    request<RouteSummary>('PATCH', `/api/routes/${id}`, body),
  deleteRoute: (id: string) => request<void>('DELETE', `/api/routes/${id}`),
  importRoutes: (files: File[]) => {
    const form = new FormData()
    for (const file of files) form.append('files', file)
    return request<ImportResult>('POST', '/api/routes/import', form)
  },
  gpxUrl: (id: string) => `/api/routes/${id}/gpx`,
}
