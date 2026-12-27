import { createHouseholdKey } from './encryption'

const encoder = new TextEncoder()
const ITERATIONS = 310_000
const CONTEXT = 'PeoHouseholdBudget household key vault v1'

export type ProtectedHouseholdKey = {
  version: 1
  kdf: 'PBKDF2-SHA-256'
  iterations: number
  salt: string
  iv: string
  ciphertext: string
}

function encode(bytes: Uint8Array): string {
  let binary = ''
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return btoa(binary)
}

function decode(value: string): Uint8Array {
  const binary = atob(value)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
  return bytes
}

function buffer(bytes: Uint8Array): ArrayBuffer {
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer
}

async function deriveWrappingKey(passphrase: string, salt: Uint8Array, iterations: number): Promise<CryptoKey> {
  const material = await crypto.subtle.importKey('raw', encoder.encode(passphrase), 'PBKDF2', false, ['deriveKey'])
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', hash: 'SHA-256', salt: buffer(salt), iterations },
    material,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  )
}

/** Create a fresh household key protected by a passphrase for local device storage. */
export async function createProtectedHouseholdKey(passphrase: string): Promise<{ householdKey: string; protectedKey: ProtectedHouseholdKey }> {
  const householdKey = await createHouseholdKey()
  return { householdKey, protectedKey: await protectHouseholdKey(householdKey, passphrase) }
}

export async function protectHouseholdKey(householdKey: string, passphrase: string): Promise<ProtectedHouseholdKey> {
  if (passphrase.length < 12) throw new Error('Use a passphrase of at least 12 characters.')
  const rawKey = decode(householdKey)
  if (rawKey.length !== 32) throw new Error('Household encryption key must be 256 bits.')
  const salt = crypto.getRandomValues(new Uint8Array(16))
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const wrappingKey = await deriveWrappingKey(passphrase, salt, ITERATIONS)
  const ciphertext = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: buffer(iv), additionalData: encoder.encode(CONTEXT), tagLength: 128 },
    wrappingKey,
    buffer(rawKey)
  )
  return {
    version: 1,
    kdf: 'PBKDF2-SHA-256',
    iterations: ITERATIONS,
    salt: encode(salt),
    iv: encode(iv),
    ciphertext: encode(new Uint8Array(ciphertext))
  }
}

export async function unlockHouseholdKey(protectedKey: ProtectedHouseholdKey, passphrase: string): Promise<string> {
  if (protectedKey.version !== 1 || protectedKey.kdf !== 'PBKDF2-SHA-256'
    || !Number.isSafeInteger(protectedKey.iterations) || protectedKey.iterations < 100_000 || protectedKey.iterations > 1_000_000) {
    throw new Error('Unsupported or invalid protected key format.')
  }
  const wrappingKey = await deriveWrappingKey(passphrase, decode(protectedKey.salt), protectedKey.iterations)
  const rawKey = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: buffer(decode(protectedKey.iv)), additionalData: encoder.encode(CONTEXT), tagLength: 128 },
    wrappingKey,
    buffer(decode(protectedKey.ciphertext))
  )
  const bytes = new Uint8Array(rawKey)
  if (bytes.length !== 32) throw new Error('Invalid household encryption key.')
  return encode(bytes)
}


const DEVICE_CREDENTIAL_CONTEXT = CONTEXT + ' device credential'

/** Encrypt a device bearer credential before persisting it on this device. */
export async function protectDeviceCredential(credential: string, passphrase: string): Promise<ProtectedHouseholdKey> {
  if (!/^[A-Za-z0-9_-]{43}$/.test(credential)) throw new Error('Device credential is invalid.')
  if (passphrase.length < 12) throw new Error('Use a passphrase of at least 12 characters.')
  const salt = crypto.getRandomValues(new Uint8Array(16))
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const wrappingKey = await deriveWrappingKey(passphrase, salt, ITERATIONS)
  const ciphertext = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: buffer(iv), additionalData: encoder.encode(DEVICE_CREDENTIAL_CONTEXT), tagLength: 128 },
    wrappingKey,
    buffer(encoder.encode(credential))
  )
  return { version: 1, kdf: 'PBKDF2-SHA-256', iterations: ITERATIONS, salt: encode(salt), iv: encode(iv), ciphertext: encode(new Uint8Array(ciphertext)) }
}

/** Unlock a protected device credential; the plaintext should remain memory-only. */
export async function unlockDeviceCredential(protectedCredential: ProtectedHouseholdKey, passphrase: string): Promise<string> {
  if (protectedCredential.version !== 1 || protectedCredential.kdf !== 'PBKDF2-SHA-256'
    || !Number.isSafeInteger(protectedCredential.iterations) || protectedCredential.iterations < 100_000 || protectedCredential.iterations > 1_000_000) {
    throw new Error('Unsupported or invalid protected credential format.')
  }
  const wrappingKey = await deriveWrappingKey(passphrase, decode(protectedCredential.salt), protectedCredential.iterations)
  const plaintext = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: buffer(decode(protectedCredential.iv)), additionalData: encoder.encode(DEVICE_CREDENTIAL_CONTEXT), tagLength: 128 },
    wrappingKey,
    buffer(decode(protectedCredential.ciphertext))
  )
  const credential = new TextDecoder().decode(plaintext)
  if (!/^[A-Za-z0-9_-]{43}$/.test(credential)) throw new Error('Invalid protected device credential.')
  return credential
}

/** Re-wrap the existing household key with a new passphrase; budget ciphertext is unchanged. */
export async function changeHouseholdKeyPassphrase(
  protectedKey: ProtectedHouseholdKey,
  currentPassphrase: string,
  newPassphrase: string
): Promise<ProtectedHouseholdKey> {
  if (newPassphrase.length < 12) throw new Error('Use a passphrase of at least 12 characters.')
  const householdKey = await unlockHouseholdKey(protectedKey, currentPassphrase)
  return protectHouseholdKey(householdKey, newPassphrase)
}
