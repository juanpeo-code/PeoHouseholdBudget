function encodeBase64Url(bytes: Uint8Array): string {
  let binary = ''
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '')
}

/** Generate a 256-bit random bearer credential for one device. */
export function createDeviceCredential(random: (bytes: Uint8Array) => Uint8Array = bytes => crypto.getRandomValues(bytes)): string {
  const bytes = random(new Uint8Array(32))
  if (!(bytes instanceof Uint8Array) || bytes.length !== 32) {
    throw new Error('Device credential generator must return exactly 32 random bytes.')
  }
  return encodeBase64Url(bytes)
}

export function isValidDeviceCredential(value: string): boolean {
  return /^[A-Za-z0-9_-]{43}$/.test(value)
}


/** Hash a device credential before sending it to the sync service. */
export async function hashDeviceCredential(credential: string): Promise<string> {
  if (!isValidDeviceCredential(credential)) throw new Error('Device credential is invalid.')
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(credential))
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('')
}


/** Generate a separate household administrator secret; never share it with invited devices. */
export function createHouseholdAdminCredential(): string {
  return createDeviceCredential()
}
