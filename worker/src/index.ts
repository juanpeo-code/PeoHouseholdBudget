export interface Env {
  DB: D1Database
  CORS_ORIGIN: string
}

type Envelope = {
  version: number
  householdId: string
  deviceId: string
  revision: number
  parentRevision: number
  createdAt: string
  iv: string
  ciphertext: string
}

type DeviceRow = { device_id: string; token_hash: string; status: string }

function json(data: unknown, status: number, origin: string): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
      'access-control-allow-origin': origin,
      'access-control-allow-methods': 'GET, POST, PUT, DELETE, OPTIONS',
      'access-control-allow-headers': 'Authorization, Content-Type',
      'vary': 'Origin'
    }
  })
}

async function sha256(value: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value))
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('')
}

function validId(value: unknown): value is string {
  return typeof value === 'string' && /^[a-f0-9-]{36}$/i.test(value)
}

function isEnvelope(value: unknown): value is Envelope {
  if (!value || typeof value !== 'object') return false
  const item = value as Record<string, unknown>
  return item.version === 1 && typeof item.householdId === 'string'
    && typeof item.deviceId === 'string'
    && Number.isSafeInteger(item.revision) && Number(item.revision) > 0
    && Number.isSafeInteger(item.parentRevision) && Number(item.parentRevision) >= 0
    && typeof item.createdAt === 'string' && typeof item.iv === 'string'
    && typeof item.ciphertext === 'string'
}

function bearer(request: Request): string {
  const value = request.headers.get('authorization') ?? ''
  return value.startsWith('Bearer ') ? value.slice(7) : ''
}

async function authorizedMaster(request: Request, householdId: string, env: Env): Promise<boolean> {
  const token = bearer(request)
  if (token.length < 32 || token.length > 256) return false
  const row = await env.DB.prepare('SELECT token_hash FROM households WHERE household_id = ?')
    .bind(householdId).first<{ token_hash: string }>()
  return !!row && await sha256(token) === row.token_hash
}

async function authorizedDeviceId(request: Request, householdId: string, env: Env): Promise<string | null> {
  const token = bearer(request)
  if (token.length < 32 || token.length > 256) return null
  const hash = await sha256(token)
  const row = await env.DB.prepare(
    'SELECT device_id FROM household_devices WHERE household_id = ? AND token_hash = ? AND status = ?'
  ).bind(householdId, hash, 'active').first<{ device_id: string }>()
  return row?.device_id ?? null
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url)
    const origin = request.headers.get('origin') ?? ''
    // Permit origin-less health probes (browser address bar, uptime checks) without
    // weakening CORS for any authenticated or data-bearing API route.
    if (url.pathname === '/health' && request.method === 'GET' && !origin) {
      return new Response(JSON.stringify({ ok: true, service: 'PeoHouseholdBudget sync' }), {
        status: 200,
        headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }
      })
    }
    const allowedOrigins = env.CORS_ORIGIN.split(',').map(value => value.trim()).filter(Boolean)
    if (!allowedOrigins.includes(origin)) return new Response('Forbidden origin', { status: 403 })
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: {
        'access-control-allow-origin': origin,
        'access-control-allow-methods': 'GET, POST, PUT, DELETE, OPTIONS',
        'access-control-allow-headers': 'Authorization, Content-Type',
        'access-control-max-age': '86400', 'vary': 'Origin'
      } })
    }

    if (url.pathname === '/health' && request.method === 'GET') {
      return json({ ok: true, service: 'PeoHouseholdBudget sync' }, 200, origin)
    }
    const parts = url.pathname.split('/').filter(Boolean)
    if (parts[0] !== 'v1' || (parts[1] !== 'households' && parts[1] !== 'invites')) return json({ error: 'Not found' }, 404, origin)

    if (parts.length === 2 && request.method === 'POST') {
      const body = await request.json().catch(() => null) as { householdId?: unknown } | null
      const householdId = body?.householdId
      const token = bearer(request)
      if (!validId(householdId) || token.length < 32 || token.length > 256) {
        return json({ error: 'Invalid household registration.' }, 400, origin)
      }
      const result = await env.DB.prepare(
        'INSERT OR IGNORE INTO households (household_id, token_hash, revision, envelope, created_at, updated_at) VALUES (?, ?, 0, NULL, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)'
      ).bind(householdId, await sha256(token)).run()
      if (!result.meta.changes) return json({ error: 'Household already exists.' }, 409, origin)
      return json({ householdId, revision: 0 }, 201, origin)
    }

    if (parts.length === 4 && parts[2] && parts[3] === 'invites' && request.method === 'POST') {
      const householdId = parts[2]
      if (!await authorizedMaster(request, householdId, env)) return json({ error: 'Unauthorized.' }, 401, origin)
      const body = await request.json().catch(() => null) as {
        inviteId?: unknown; deviceId?: unknown; deviceTokenHash?: unknown; expiresAt?: unknown
      } | null
      const now = Date.now()
      if (typeof body?.inviteId !== 'string' || !/^[a-zA-Z0-9_-]{8,128}$/.test(body.inviteId)
        || typeof body.deviceId !== 'string' || !/^[a-zA-Z0-9_-]{8,128}$/.test(body.deviceId)
        || typeof body.deviceTokenHash !== 'string' || !/^[a-f0-9]{64}$/.test(body.deviceTokenHash)
        || typeof body.expiresAt !== 'number' || !Number.isSafeInteger(body.expiresAt)
        || body.expiresAt <= now || body.expiresAt > now + 24 * 60 * 60 * 1000) {
        return json({ error: 'Invalid or expired invitation registration.' }, 400, origin)
      }
      const result = await env.DB.prepare(
        "INSERT INTO household_invites (invite_id, household_id, device_id, token_hash, expires_at, created_at) VALUES (?, ?, ?, ?, ?, CURRENT_TIMESTAMP)"
      ).bind(body.inviteId, householdId, body.deviceId, body.deviceTokenHash, body.expiresAt).run()
      if (!result.meta.changes) return json({ error: 'Invitation could not be created.' }, 409, origin)
      return json({ inviteId: body.inviteId, deviceId: body.deviceId, expiresAt: body.expiresAt }, 201, origin)
    }

    if (parts.length === 4 && parts[1] === 'invites' && parts[2] && parts[3] === 'accept' && request.method === 'POST') {
      const inviteId = parts[2]
      const body = await request.json().catch(() => null) as { deviceTokenHash?: unknown } | null
      if (typeof body?.deviceTokenHash !== 'string' || !/^[a-f0-9]{64}$/.test(body.deviceTokenHash)) {
        return json({ error: 'Invalid invitation credential.' }, 400, origin)
      }
      const insert = env.DB.prepare(
        "INSERT INTO household_devices (household_id, device_id, token_hash, status, created_at) SELECT household_id, device_id, token_hash, 'active', CURRENT_TIMESTAMP FROM household_invites WHERE invite_id = ? AND token_hash = ? AND accepted_at IS NULL AND revoked_at IS NULL AND expires_at > ?"
      ).bind(inviteId, body.deviceTokenHash, Date.now())
      const accept = env.DB.prepare(
        "UPDATE household_invites SET accepted_at = CURRENT_TIMESTAMP WHERE invite_id = ? AND token_hash = ? AND accepted_at IS NULL AND revoked_at IS NULL AND expires_at > ?"
      ).bind(inviteId, body.deviceTokenHash, Date.now())
      const results = await env.DB.batch([insert, accept])
      if (!results[0]?.meta.changes) return json({ error: 'Invitation is invalid, expired, revoked, or already used.' }, 409, origin)
      const row = await env.DB.prepare(
        'SELECT household_id, device_id FROM household_invites WHERE invite_id = ?'
      ).bind(inviteId).first<{ household_id: string; device_id: string }>()
      if (!row) return json({ error: 'Invitation could not be confirmed.' }, 500, origin)
      return json({ householdId: row.household_id, deviceId: row.device_id, status: 'active' }, 200, origin)
    }

    if (parts.length === 4 && parts[2] && parts[3] === 'devices') {
      const householdId = parts[2]
      if (!await authorizedMaster(request, householdId, env)) return json({ error: 'Unauthorized.' }, 401, origin)

      if (request.method === 'GET') {
        const result = await env.DB.prepare(
          'SELECT device_id, status, created_at, revoked_at FROM household_devices WHERE household_id = ? ORDER BY created_at'
        ).bind(householdId).all()
        return json({ devices: result.results }, 200, origin)
      }

      if (request.method === 'POST') {
        const body = await request.json().catch(() => null) as { deviceId?: unknown; deviceTokenHash?: unknown } | null
        if (typeof body?.deviceId !== 'string' || !/^[a-zA-Z0-9_-]{8,128}$/.test(body.deviceId)
          || typeof body.deviceTokenHash !== 'string' || !/^[a-f0-9]{64}$/.test(body.deviceTokenHash)) {
          return json({ error: 'Invalid device registration.' }, 400, origin)
        }
        const result = await env.DB.prepare(
          "INSERT OR IGNORE INTO household_devices (household_id, device_id, token_hash, status, created_at) VALUES (?, ?, ?, 'active', CURRENT_TIMESTAMP)"
        ).bind(householdId, body.deviceId, body.deviceTokenHash).run()
        if (!result.meta.changes) return json({ error: 'Device is already registered.' }, 409, origin)
        return json({ deviceId: body.deviceId, status: 'active' }, 201, origin)
      }
    }

    if (parts.length === 5 && parts[2] && parts[3] === 'devices' && parts[4] && request.method === 'DELETE') {
      const householdId = parts[2]
      if (!await authorizedMaster(request, householdId, env)) return json({ error: 'Unauthorized.' }, 401, origin)
      const result = await env.DB.prepare(
        "UPDATE household_devices SET status = 'revoked', revoked_at = CURRENT_TIMESTAMP WHERE household_id = ? AND device_id = ? AND status = 'active'"
      ).bind(householdId, parts[4]).run()
      if (!result.meta.changes) return json({ error: 'Active device not found.' }, 404, origin)
      return json({ deviceId: parts[4], status: 'revoked' }, 200, origin)
    }

    if (parts.length === 3 && parts[2] && (request.method === 'GET' || request.method === 'PUT')) {
      const householdId = parts[2]
      const authenticatedDeviceId = await authorizedDeviceId(request, householdId, env)
      if (!authenticatedDeviceId) return json({ error: 'Unauthorized.' }, 401, origin)

      if (request.method === 'GET') {
        const row = await env.DB.prepare('SELECT revision, envelope FROM households WHERE household_id = ?')
          .bind(householdId).first<{ revision: number; envelope: string | null }>()
        if (!row) return json({ error: 'Household not found.' }, 404, origin)
        return json({ revision: row.revision, envelope: row.envelope ? JSON.parse(row.envelope) : null }, 200, origin)
      }

      const contentLength = Number(request.headers.get('content-length') ?? 0)
      if (contentLength > 2_000_000) return json({ error: 'Snapshot exceeds 2 MB.' }, 413, origin)
      const rawBody = await request.text()
      if (new TextEncoder().encode(rawBody).byteLength > 2_000_000) {
        return json({ error: 'Snapshot exceeds 2 MB.' }, 413, origin)
      }
      let body: { envelope?: unknown } | null = null
      try { body = JSON.parse(rawBody) as { envelope?: unknown } } catch { return json({ error: 'Invalid JSON body.' }, 400, origin) }
      if (!isEnvelope(body?.envelope) || body.envelope.householdId !== householdId) {
        return json({ error: 'Invalid encrypted snapshot.' }, 400, origin)
      }
      if (body.envelope.deviceId !== authenticatedDeviceId) {
        return json({ error: 'Snapshot device ID does not match the authenticated device.' }, 403, origin)
      }
      const current = await env.DB.prepare('SELECT revision FROM households WHERE household_id = ?')
        .bind(householdId).first<{ revision: number }>()
      if (!current) return json({ error: 'Household not found.' }, 404, origin)
      if (body.envelope.parentRevision !== current.revision || body.envelope.revision !== current.revision + 1) {
        return json({ error: 'Revision conflict.', currentRevision: current.revision }, 409, origin)
      }
      const result = await env.DB.prepare(
        'UPDATE households SET revision = ?, envelope = ?, updated_at = CURRENT_TIMESTAMP WHERE household_id = ? AND revision = ?'
      ).bind(body.envelope.revision, JSON.stringify(body.envelope), householdId, current.revision).run()
      if (!result.meta.changes) return json({ error: 'Revision conflict.' }, 409, origin)
      return json({ revision: body.envelope.revision }, 200, origin)
    }

    return json({ error: 'Not found' }, 404, origin)
  }
}
