import { decryptSnapshot } from './encryption'
import { withLocalWriteLock } from './localStorage'
import { unlockHouseholdKey } from './keyVault'
import type { ProtectedHouseholdKey } from './keyVault'
import type { SyncEnvelope } from './sync'

const DB_NAME = 'PeoHouseholdBudget'
const STORE = 'app'
const STATE_KEY = 'state'
const VAULT_KEY = 'local-vault'
const BACKUP_FORMAT = 'peohouseholdbudget-encrypted-backup'
const BACKUP_VERSION = 1

type EncryptedStateRecord = { format: 'encrypted-v1'; envelope: SyncEnvelope }
export type EncryptedBackup = {
  format: typeof BACKUP_FORMAT
  version: typeof BACKUP_VERSION
  createdAt: string
  app: 'PeoHouseholdBudget'
  state: EncryptedStateRecord
  protectedKey: ProtectedHouseholdKey
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1)
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}

function readRecords(db: IDBDatabase): Promise<{ state: unknown; vault: ProtectedHouseholdKey | undefined }> {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, 'readonly')
    const store = tx.objectStore(STORE)
    let state: unknown
    let vault: ProtectedHouseholdKey | undefined
    const a = store.get(STATE_KEY)
    const b = store.get(VAULT_KEY)
    a.onsuccess = () => { state = a.result }
    b.onsuccess = () => { vault = b.result }
    tx.oncomplete = () => resolve({ state, vault })
    tx.onerror = () => reject(tx.error)
    tx.onabort = () => reject(tx.error ?? new Error('Could not read local budget data.'))
  })
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value)
}

function isProtectedKey(value: unknown): value is ProtectedHouseholdKey {
  if (!isRecord(value)) return false
  return value.version === 1 && value.kdf === 'PBKDF2-SHA-256'
    && Number.isSafeInteger(value.iterations) && typeof value.salt === 'string'
    && typeof value.iv === 'string' && typeof value.ciphertext === 'string'
}

function parseBackup(contents: string): EncryptedBackup {
  if (contents.length > 20_000_000) throw new Error('Backup file is too large or invalid.')
  let parsed: unknown
  try { parsed = JSON.parse(contents) } catch { throw new Error('This file is not a valid PeoHouseholdBudget backup.') }
  if (!isRecord(parsed) || parsed.format !== BACKUP_FORMAT || parsed.version !== BACKUP_VERSION
    || parsed.app !== 'PeoHouseholdBudget' || typeof parsed.createdAt !== 'string'
    || !isRecord(parsed.state) || parsed.state.format !== 'encrypted-v1'
    || !isRecord(parsed.state.envelope) || !isProtectedKey(parsed.protectedKey)) {
    throw new Error('Unsupported or incomplete backup format.')
  }
  return parsed as unknown as EncryptedBackup
}

function validateBudgetData(value: unknown): void {
  if (!isRecord(value) || !Array.isArray(value.entries) || !Array.isArray(value.requests)
    || !Array.isArray(value.categories) || typeof value.member !== 'string') {
    throw new Error('The backup contains an invalid household budget.')
  }
}

export async function createEncryptedBackup(householdKey: string): Promise<string> {
  return withLocalWriteLock(async () => {
    const db = await openDb()
    try {
    const { state, vault } = await readRecords(db)
    if (!vault || !isRecord(state) || state.format !== 'encrypted-v1' || !isRecord(state.envelope)) {
      throw new Error('No encrypted household budget is available to back up.')
    }
    const envelope = state.envelope as unknown as SyncEnvelope
    const data: unknown = await decryptSnapshot(envelope, householdKey)
    validateBudgetData(data)
    const backup: EncryptedBackup = {
      format: BACKUP_FORMAT,
      version: BACKUP_VERSION,
      createdAt: new Date().toISOString(),
      app: 'PeoHouseholdBudget',
      state: state as EncryptedStateRecord,
      protectedKey: vault
    }
    return JSON.stringify(backup, null, 2)
    } finally {
      db.close()
    }
  })
}

/** Validate and decrypt before atomically replacing local records. */
export async function restoreEncryptedBackup(contents: string, passphrase: string): Promise<unknown> {
  const backup = parseBackup(contents)
  const householdKey = await unlockHouseholdKey(backup.protectedKey, passphrase)
  const data: unknown = await decryptSnapshot(backup.state.envelope, householdKey)
  validateBudgetData(data)

  const db = await openDb()
  try {
    await withLocalWriteLock(() => new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE, 'readwrite')
      const store = tx.objectStore(STORE)
      store.put(backup.state, STATE_KEY)
      store.put(backup.protectedKey, VAULT_KEY)
      store.delete('sync-settings')
      tx.oncomplete = () => resolve()
      tx.onerror = () => reject(tx.error)
      tx.onabort = () => reject(tx.error ?? new Error('Restore was cancelled; existing local data was kept.'))
    }))
  } finally {
    db.close()
  }
  return data
}
