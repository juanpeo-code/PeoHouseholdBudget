import type { SyncEnvelope } from './sync'

export type RemoteSnapshot = {
  revision: number
  envelope: SyncEnvelope | null
}

export type RemoteDevice = {
  device_id: string
  status: 'active' | 'revoked'
  created_at: string
  revoked_at: string | null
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
  return request(baseUrl, '/v1/households', authToken, { method: 'POST', body: JSON.stringify({ householdId }) })
}

export async function registerRemoteDevice(baseUrl: string, householdId: string, masterToken: string, deviceId: string, deviceToken: string): Promise<{ deviceId: string; status: 'active' }> {
  return request(baseUrl, '/v1/households/' + encodeURIComponent(householdId) + '/devices', masterToken, {
    method: 'POST', body: JSON.stringify({ deviceId, deviceToken })
  })
}

export async function listRemoteDevices(baseUrl: string, householdId: string, masterToken: string): Promise<RemoteDevice[]> {
  const result = await request<{ devices: RemoteDevice[] }>(baseUrl, '/v1/households/' + encodeURIComponent(householdId) + '/devices', masterToken)
  return result.devices
}

export async function revokeRemoteDevice(baseUrl: string, householdId: string, masterToken: string, deviceId: string): Promise<void> {
  await request(baseUrl, '/v1/households/' + encodeURIComponent(householdId) + '/devices/' + encodeURIComponent(deviceId), masterToken, { method: 'DELETE' })
}

export async function fetchRemoteSnapshot(baseUrl: string, householdId: string, authToken: string): Promise<RemoteSnapshot> {
  return request(baseUrl, '/v1/households/' + encodeURIComponent(householdId), authToken)
}

export async function pushRemoteSnapshot(baseUrl: string, householdId: string, authToken: string, envelope: SyncEnvelope): Promise<{ revision: number }> {
  return request(baseUrl, '/v1/households/' + encodeURIComponent(householdId), authToken, {
    method: 'PUT', body: JSON.stringify({ envelope })
  })
}
