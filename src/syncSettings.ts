import { unlockDeviceCredential, unlockHouseholdKey, type ProtectedHouseholdKey } from './keyVault'
import { withLocalWriteLock } from './localStorage'

const DB_NAME = 'PeoHouseholdBudget'
const STORE = 'app'
const SETTINGS_KEY = 'sync-settings'

export type StoredSyncSettings = {
  version: 1
  baseUrl: string
  householdId: string
  deviceId: string
  protectedDeviceCredential: ProtectedHouseholdKey
  protectedHouseholdKey: ProtectedHouseholdKey
  protectedAdminCredential?: ProtectedHouseholdKey
}

function validId(value: unknown): value is string {
  return typeof value === 'string' && /^[a-f0-9-]{36}$/i.test(value)
}

function validateBaseUrl(value: string): string {
  let parsed: URL
  try { parsed = new URL(value) } catch { throw new Error('Enter a valid sync service URL.') }
  if (parsed.protocol !== 'https:' && !(parsed.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(parsed.hostname))) {
    throw new Error('The sync service must use HTTPS.')
  }
  if (parsed.username || parsed.password || parsed.search || parsed.hash) throw new Error('The sync service URL cannot contain credentials, query parameters or a fragment.')
  return parsed.toString().replace(/\/$/, '')
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1)
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(STORE)) request.result.createObjectStore(STORE)
    }
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}

export function validateSyncSettings(value: unknown): value is StoredSyncSettings {
  if (!value || typeof value !== 'object') return false
  const item = value as Record<string, unknown>
  const validProtected = (candidate: unknown) => {
    if (!candidate || typeof candidate !== 'object') return false
    const key = candidate as Record<string, unknown>
    return key.version === 1 && key.kdf === 'PBKDF2-SHA-256'
      && Number.isSafeInteger(key.iterations) && typeof key.salt === 'string'
      && typeof key.iv === 'string' && typeof key.ciphertext === 'string'
  }
  try {
    return item.version === 1 && typeof item.baseUrl === 'string'
      && validateBaseUrl(item.baseUrl) === item.baseUrl
      && validId(item.householdId) && validId(item.deviceId)
      && validProtected(item.protectedDeviceCredential)
      && validProtected(item.protectedHouseholdKey)
      && (item.protectedAdminCredential === undefined || validProtected(item.protectedAdminCredential))
  } catch { return false }
}

export async function saveSyncSettings(settings: StoredSyncSettings): Promise<void> {
  const normalised = { ...settings, baseUrl: validateBaseUrl(settings.baseUrl) }
  if (!validateSyncSettings(normalised)) throw new Error('Sync settings are incomplete or invalid.')
  return withLocalWriteLock(async () => {
  const db = await openDb()
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE, 'readwrite')
      tx.objectStore(STORE).put(normalised, SETTINGS_KEY)
      tx.oncomplete = () => resolve()
      tx.onerror = () => reject(tx.error)
      tx.onabort = () => reject(tx.error ?? new Error('Sync settings could not be saved.'))
    })
  } finally { db.close() }
  })
}

export async function loadSyncSettings(): Promise<StoredSyncSettings | null> {
  const db = await openDb()
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, 'readonly')
      const request = tx.objectStore(STORE).get(SETTINGS_KEY)
      request.onsuccess = () => resolve(validateSyncSettings(request.result) ? request.result : null)
      request.onerror = () => reject(request.error)
    })
  } finally { db.close() }
}

export async function unlockSyncCredentials(
  settings: StoredSyncSettings,
  passphrase: string
): Promise<{ deviceCredential: string; adminCredential?: string; householdKey: string }> {
  if (!validateSyncSettings(settings)) throw new Error('Sync settings are invalid.')
  const deviceCredential = await unlockDeviceCredential(settings.protectedDeviceCredential, passphrase)
  const adminCredential = settings.protectedAdminCredential
    ? await unlockDeviceCredential(settings.protectedAdminCredential, passphrase)
    : undefined
  const householdKey = await unlockHouseholdKey(settings.protectedHouseholdKey, passphrase)
  return { deviceCredential, adminCredential, householdKey }
}

export async function clearSyncSettings(): Promise<void> {
  const db = await openDb()
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE, 'readwrite')
      tx.objectStore(STORE).delete(SETTINGS_KEY)
      tx.oncomplete = () => resolve()
      tx.onerror = () => reject(tx.error)
      tx.onabort = () => reject(tx.error ?? new Error('Sync settings could not be cleared.'))
    })
  } finally { db.close() }
}
