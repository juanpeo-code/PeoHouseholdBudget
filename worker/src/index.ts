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

function json(data: unknown, status: number, origin: string): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
      'access-control-allow-origin': origin,
      'access-control-allow-methods': 'GET, POST, PUT, OPTIONS',
      'access-control-allow-headers': 'Authorization, Content-Type',
      'vary': 'Origin'
    }
  })
}

async function sha256(value: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value))
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('')
}

function isEnvelope(value: unknown): value is Envelope {
  if (!value || typeof value !== 'object') return false
  const item = value as Record<string, unknown>
  return item.version === 1
    && typeof item.householdId === 'string'
    && typeof item.deviceId === 'string'
    && Number.isSafeInteger(item.revision) && Number(item.revision) > 0
    && Number.isSafeInteger(item.parentRevision) && Number(item.parentRevision) >= 0
    && typeof item.createdAt === 'string'
    && typeof item.iv === 'string' && typeof item.ciphertext === 'string'
}

async function authorized(request: Request, householdId: string, env: Env): Promise<boolean> {
  const authorization = request.headers.get('authorization') ?? ''
  if (!authorization.startsWith('Bearer ')) return false
  const token = authorization.slice(7)
  if (token.length < 32 || token.length > 256) return false
  const row = await env.DB.prepare('SELECT token_hash FROM households WHERE household_id = ?')
    .bind(householdId).first<{ token_hash: string }>()
  if (!row) return false
  const supplied = await sha256(token)
  return supplied === row.token_hash
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const origin = request.headers.get('origin') ?? ''
    const allowedOrigins = env.CORS_ORIGIN.split(',').map(value => value.trim()).filter(Boolean)
    if (!allowedOrigins.includes(origin)) return new Response('Forbidden origin', { status: 403 })
    if (request.method === 'OPTIONS') {
      return new Response(null, {
        status: 204,
        headers: {
          'access-control-allow-origin': origin,
          'access-control-allow-methods': 'GET, POST, PUT, OPTIONS',
          'access-control-allow-headers': 'Authorization, Content-Type',
          'access-control-max-age': '86400',
          'vary': 'Origin'
        }
      })
    }

    const url = new URL(request.url)
    if (url.pathname === '/health' && request.method === 'GET') return json({ ok: true, service: 'PeoHouseholdBudget sync' }, 200, origin)
    const parts = url.pathname.split('/').filter(Boolean)
    if (parts[0] !== 'v1' || parts[1] !== 'households') return json({ error: 'Not found' }, 404, origin)

    if (parts.length === 2 && request.method === 'POST') {
      const body = await request.json().catch(() => null) as { householdId?: unknown } | null
      const householdId = body?.householdId
      const authorization = request.headers.get('authorization') ?? ''
      const token = authorization.startsWith('Bearer ') ? authorization.slice(7) : ''
      if (typeof householdId !== 'string' || !/^[a-f0-9-]{36}$/i.test(householdId) || token.length < 32 || token.length > 256) {
        return json({ error: 'Invalid household registration.' }, 400, origin)
      }
      const tokenHash = await sha256(token)
      const result = await env.DB.prepare('INSERT OR IGNORE INTO households (household_id, token_hash, revision, envelope, created_at, updated_at) VALUES (?, ?, 0, NULL, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)')
        .bind(householdId, tokenHash).run()
      if (!result.meta.changes) return json({ error: 'Household already exists.' }, 409, origin)
      return json({ householdId, revision: 0 }, 201, origin)
    }

    if (parts.length === 3 && parts[2] && (request.method === 'GET' || request.method === 'PUT')) {
      const householdId = parts[2]
      if (!await authorized(request, householdId, env)) return json({ error: 'Unauthorized.' }, 401, origin)

      if (request.method === 'GET') {
        const row = await env.DB.prepare('SELECT revision, envelope FROM households WHERE household_id = ?')
          .bind(householdId).first<{ revision: number; envelope: string | null }>()
        if (!row) return json({ error: 'Household not found.' }, 404, origin)
        return json({ revision: row.revision, envelope: row.envelope ? JSON.parse(row.envelope) : null }, 200, origin)
      }

      const contentLength = Number(request.headers.get('content-length') ?? 0)
      if (contentLength > 2_000_000) return json({ error: 'Snapshot exceeds 2 MB.' }, 413, origin)
      const body = await request.json().catch(() => null) as { envelope?: unknown } | null
      if (!isEnvelope(body?.envelope) || body.envelope.householdId !== householdId) {
        return json({ error: 'Invalid encrypted snapshot.' }, 400, origin)
      }
      const current = await env.DB.prepare('SELECT revision FROM households WHERE household_id = ?')
        .bind(householdId).first<{ revision: number }>()
      if (!current) return json({ error: 'Household not found.' }, 404, origin)
      if (body.envelope.parentRevision !== current.revision || body.envelope.revision !== current.revision + 1) {
        return json({ error: 'Revision conflict.', currentRevision: current.revision }, 409, origin)
      }
      const result = await env.DB.prepare('UPDATE households SET revision = ?, envelope = ?, updated_at = CURRENT_TIMESTAMP WHERE household_id = ? AND revision = ?')
        .bind(body.envelope.revision, JSON.stringify(body.envelope), householdId, current.revision).run()
      if (!result.meta.changes) return json({ error: 'Revision conflict.' }, 409, origin)
      return json({ revision: body.envelope.revision }, 200, origin)
    }

    return json({ error: 'Not found' }, 404, origin)
  }
}
