import type { SyncEnvelope } from './sync'

export type RemoteSnapshot = {
  revision: number
  envelope: SyncEnvelope | null
}

export class SyncApiError extends Error {
  constructor(message: string, readonly status: number) {
    super(message)
    this.name = 'SyncApiError'
  }
}

async function request<T>(baseUrl: string, path: string, token: string, init: RequestInit = {}): Promise<T> {
  const response = await fetch(baseUrl.replace(/\/$/, '') + path, {
    ...init,
    headers: {
      authorization: 'Bearer ' + token,
      'content-type': 'application/json',
      ...init.headers
    },
    cache: 'no-store'
  })
  const body = await response.json().catch(() => ({})) as Record<string, unknown>
  if (!response.ok) throw new SyncApiError(typeof body.error === 'string' ? body.error : 'Sync request failed.', response.status)
  return body as T
}

export async function registerRemoteHousehold(baseUrl: string, householdId: string, authToken: string): Promise<{ householdId: string; revision: number }> {
  return request(baseUrl, '/v1/households', authToken, {
    method: 'POST',
    body: JSON.stringify({ householdId })
  })
}

export async function fetchRemoteSnapshot(baseUrl: string, householdId: string, authToken: string): Promise<RemoteSnapshot> {
  return request(baseUrl, '/v1/households/' + encodeURIComponent(householdId), authToken)
}

export async function pushRemoteSnapshot(baseUrl: string, householdId: string, authToken: string, envelope: SyncEnvelope): Promise<{ revision: number }> {
  return request(baseUrl, '/v1/households/' + encodeURIComponent(householdId), authToken, {
    method: 'PUT',
    body: JSON.stringify({ envelope })
  })
}
