const encoder = new TextEncoder()
const decoder = new TextDecoder()
const MAX_INVITE_LIFETIME_MS = 24 * 60 * 60 * 1000

export type HouseholdInvite = {
  version: 1
  householdId: string
  householdKey: string
  issuerDeviceId: string
  inviteId: string
  deviceId: string
  deviceCredential: string
  createdAt: number
  expiresAt: number
}

function encodeBase64Url(bytes: Uint8Array): string {
  let binary = ''
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '')
}

function decodeBase64Url(value: string): Uint8Array {
  if (!/^[A-Za-z0-9_-]+$/.test(value)) throw new Error('Invitation data is malformed.')
  const base64 = value.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - value.length % 4) % 4)
  const binary = atob(base64)
  return Uint8Array.from(binary, character => character.charCodeAt(0))
}

function isValidKey(value: string): boolean {
  try {
    const base64 = value.replace(/-/g, '+').replace(/_/g, '/')
    const decoded = atob(base64 + '='.repeat((4 - base64.length % 4) % 4))
    return decoded.length === 32
  } catch {
    return false
  }
}

/**
 * Build a short-lived invitation. The encryption key is placed only in the URL
 * fragment, which browsers do not include in HTTP requests to the hosting server.
 * Anyone holding the link can use it until expiry; do not post it publicly.
 */
export function createHouseholdInvite(
  input: { householdId: string; householdKey: string; issuerDeviceId: string; inviteId: string; deviceId: string; deviceCredential: string },
  appUrl: string,
  now = Date.now()
): string {
  if (!input.householdId || !input.issuerDeviceId || !input.inviteId || !input.deviceId || !/^[A-Za-z0-9_-]{43}$/.test(input.deviceCredential) || !isValidKey(input.householdKey)) {
    throw new Error('Household invitation details are incomplete or invalid.')
  }
  const base = new URL(appUrl)
  if (base.protocol !== 'https:' && base.hostname !== 'localhost') {
    throw new Error('Household invitations require HTTPS.')
  }
  const payload: HouseholdInvite = {
    version: 1,
    ...input,
    createdAt: now,
    expiresAt: now + MAX_INVITE_LIFETIME_MS
  }
  const encoded = encodeBase64Url(encoder.encode(JSON.stringify(payload)))
  base.hash = 'invite=' + encoded
  return base.toString()
}

/** Read and validate an invitation from a URL fragment without sending it anywhere. */
export function readHouseholdInvite(fragment: string, now = Date.now()): HouseholdInvite {
  const hash = fragment.startsWith('#') ? fragment.slice(1) : fragment
  const params = new URLSearchParams(hash)
  const encoded = params.get('invite')
  if (!encoded) throw new Error('No household invitation was found in this link.')
  let value: unknown
  try {
    value = JSON.parse(decoder.decode(decodeBase64Url(encoded)))
  } catch {
    throw new Error('Household invitation is invalid or corrupted.')
  }
  if (!value || typeof value !== 'object') throw new Error('Household invitation is invalid.')
  const invite = value as Record<string, unknown>
  if (invite.version !== 1 || typeof invite.householdId !== 'string' || !invite.householdId
    || typeof invite.issuerDeviceId !== 'string' || !invite.issuerDeviceId
    || typeof invite.inviteId !== 'string' || !invite.inviteId
    || typeof invite.deviceId !== 'string' || !invite.deviceId
    || typeof invite.deviceCredential !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(invite.deviceCredential)
    || typeof invite.householdKey !== 'string' || !isValidKey(invite.householdKey)
    || typeof invite.createdAt !== 'number' || typeof invite.expiresAt !== 'number'
    || !Number.isSafeInteger(invite.createdAt) || !Number.isSafeInteger(invite.expiresAt)
    || invite.expiresAt <= invite.createdAt
    || invite.expiresAt - invite.createdAt > MAX_INVITE_LIFETIME_MS
    || invite.createdAt > now + 5 * 60 * 1000) {
    throw new Error('Household invitation has an invalid format.')
  }
  if (invite.expiresAt <= now) throw new Error('This household invitation has expired.')
  return invite as HouseholdInvite
}
