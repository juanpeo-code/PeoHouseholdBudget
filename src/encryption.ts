import type { SyncEnvelope } from './sync'

const encoder = new TextEncoder()
const decoder = new TextDecoder()

function toBase64(bytes: Uint8Array): string {
  let binary = ''
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return btoa(binary)
}

function fromBase64(value: string): Uint8Array {
  const binary = atob(value)
  const bytes = new Uint8Array(binary.length)
  for (let index = 0; index < binary.length; index++) bytes[index] = binary.charCodeAt(index)
  return bytes
}

function asBuffer(bytes: Uint8Array): ArrayBuffer {
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer
}

async function importHouseholdKey(encodedKey: string): Promise<CryptoKey> {
  const raw = fromBase64(encodedKey)
  if (raw.length !== 32) throw new Error('Household encryption key must be 256 bits.')
  return crypto.subtle.importKey('raw', asBuffer(raw), { name: 'AES-GCM' }, false, ['encrypt', 'decrypt'])
}

/** Generate a random 256-bit household key. Keep it out of the sync service. */
export async function createHouseholdKey(): Promise<string> {
  const raw = crypto.getRandomValues(new Uint8Array(32))
  return toBase64(raw)
}

/** Derive a separate bearer credential without revealing the encryption key to the server. */
export async function deriveSyncAuthToken(householdKey: string, householdId: string): Promise<string> {
  const raw = fromBase64(householdKey)
  if (raw.length !== 32) throw new Error('Household encryption key must be 256 bits.')
  const material = await crypto.subtle.importKey('raw', asBuffer(raw), 'HKDF', false, ['deriveBits'])
  const bits = await crypto.subtle.deriveBits(
    { name: 'HKDF', hash: 'SHA-256', salt: encoder.encode(householdId), info: encoder.encode('PeoHouseholdBudget sync authentication v1') },
    material,
    256
  )
  return toBase64(new Uint8Array(bits))
}

export type SnapshotMetadata = {
  householdId: string
  deviceId: string
  revision: number
  parentRevision: number
  createdAt?: string
}

/** Encrypt the complete snapshot locally before it is sent to any sync provider. */
export async function encryptSnapshot<T>(
  snapshot: T,
  metadata: SnapshotMetadata,
  householdKey: string
): Promise<SyncEnvelope> {
  if (!metadata.householdId || !metadata.deviceId) throw new Error('Household and device IDs are required.')
  if (!Number.isSafeInteger(metadata.revision) || metadata.revision < 1) throw new Error('Revision must be a positive integer.')
  if (!Number.isSafeInteger(metadata.parentRevision) || metadata.parentRevision < 0) throw new Error('Parent revision must be zero or greater.')

  const header = {
    version: 1 as const,
    householdId: metadata.householdId,
    deviceId: metadata.deviceId,
    revision: metadata.revision,
    parentRevision: metadata.parentRevision,
    createdAt: metadata.createdAt ?? new Date().toISOString()
  }
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const key = await importHouseholdKey(householdKey)
  const additionalData = encoder.encode(JSON.stringify(header))
  const plaintext = encoder.encode(JSON.stringify(snapshot))
  const encrypted = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: asBuffer(iv), additionalData: asBuffer(additionalData), tagLength: 128 },
    key,
    asBuffer(plaintext)
  )

  return { ...header, iv: toBase64(iv), ciphertext: toBase64(new Uint8Array(encrypted)) }
}

/** Decryption authenticates both the contents and the envelope metadata. */
export async function decryptSnapshot<T>(envelope: SyncEnvelope, householdKey: string): Promise<T> {
  const { iv, ciphertext, ...header } = envelope
  const key = await importHouseholdKey(householdKey)
  const plaintext = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: asBuffer(fromBase64(iv)), additionalData: asBuffer(encoder.encode(JSON.stringify(header))), tagLength: 128 },
    key,
    asBuffer(fromBase64(ciphertext))
  )
  return JSON.parse(decoder.decode(plaintext)) as T
}
