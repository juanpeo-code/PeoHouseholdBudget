const encoder = new TextEncoder()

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
