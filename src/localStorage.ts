import { decryptSnapshot, encryptSnapshot } from './encryption'
import { changeHouseholdKeyPassphrase, createProtectedHouseholdKey, protectDeviceCredential, protectHouseholdKey, unlockDeviceCredential, unlockHouseholdKey } from './keyVault'
import type { ProtectedHouseholdKey } from './keyVault'
import type { SyncEnvelope } from './sync'

const DB_NAME = 'PeoHouseholdBudget'
const STORE = 'app'
const STATE_KEY = 'state'
const VAULT_KEY = 'local-vault'
const SYNC_SETTINGS_KEY = 'sync-settings'
const LOCAL_HOUSEHOLD_ID = 'local-only'
const LOCAL_DEVICE_ID = 'this-device'

export type LocalVaultStatus = 'new' | 'legacy' | 'locked'
export type EncryptedStateRecord = { format: 'encrypted-v1'; envelope: SyncEnvelope }
export type LocalVaultInspection = {
  status: LocalVaultStatus
  protectedKey?: ProtectedHouseholdKey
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

function readValues(db: IDBDatabase): Promise<{ state: unknown; vault: ProtectedHouseholdKey | undefined; syncSettings: unknown }> {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, 'readonly')
    const store = tx.objectStore(STORE)
    const stateRequest = store.get(STATE_KEY)
    const vaultRequest = store.get(VAULT_KEY)
    const syncSettingsRequest = store.get(SYNC_SETTINGS_KEY)
    let state: unknown
    let vault: ProtectedHouseholdKey | undefined
    let syncSettings: unknown
    stateRequest.onsuccess = () => { state = stateRequest.result }
    vaultRequest.onsuccess = () => { vault = vaultRequest.result }
    syncSettingsRequest.onsuccess = () => { syncSettings = syncSettingsRequest.result }
    tx.oncomplete = () => resolve({ state, vault, syncSettings })
    tx.onerror = () => reject(tx.error)
    tx.onabort = () => reject(tx.error ?? new Error('Could not read local budget storage.'))
  })
}

export async function inspectLocalVault(): Promise<LocalVaultInspection> {
  const db = await openDb()
  try {
    const { state, vault } = await readValues(db)
    if (vault) return { status: 'locked', protectedKey: vault }
    return { status: state === undefined ? 'new' : 'legacy' }
  } finally {
    db.close()
  }
}

async function writeInitialVault(data: unknown, passphrase: string, expectedLegacyData: unknown): Promise<string> {
  const { householdKey, protectedKey } = await createProtectedHouseholdKey(passphrase)
  const envelope = await encryptSnapshot(data, {
    householdId: LOCAL_HOUSEHOLD_ID,
    deviceId: LOCAL_DEVICE_ID,
    revision: 1,
    parentRevision: 0
  }, householdKey)
  const db = await openDb()
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE, 'readwrite')
      const store = tx.objectStore(STORE)
      const stateRequest = store.get(STATE_KEY)
      const vaultRequest = store.get(VAULT_KEY)
      let stateRead = false
      let vaultRead = false
      let currentState: unknown
      let currentVault: ProtectedHouseholdKey | undefined
      const commitIfReady = () => {
        if (!stateRead || !vaultRead) return
        if (currentVault) {
          tx.abort()
          return
        }
        if (JSON.stringify(currentState) !== JSON.stringify(expectedLegacyData)) {
          tx.abort()
          return
        }
        store.put({ format: 'encrypted-v1', envelope } satisfies EncryptedStateRecord, STATE_KEY)
        store.put(protectedKey, VAULT_KEY)
      }
      stateRequest.onsuccess = () => { currentState = stateRequest.result; stateRead = true; commitIfReady() }
      vaultRequest.onsuccess = () => { currentVault = vaultRequest.result; vaultRead = true; commitIfReady() }
      tx.oncomplete = () => resolve()
      tx.onerror = () => reject(tx.error)
      tx.onabort = () => reject(tx.error ?? new Error('Local encryption setup was rolled back because storage changed.'))
    })
  } finally {
    db.close()
  }
  return householdKey
}

/** Encrypt a new or existing local budget before replacing the plaintext record. */
export async function protectLocalData(passphrase: string, initialData: unknown): Promise<string> {
  const db = await openDb()
  let legacyData: unknown
  try {
    const values = await readValues(db)
    if (values.vault) throw new Error('This device is already protected. Unlock it instead.')
    legacyData = values.state
  } finally {
    db.close()
  }
  return writeInitialVault(legacyData === undefined ? initialData : legacyData, passphrase, legacyData)
}

export async function unlockLocalData(passphrase: string): Promise<{ data: unknown; householdKey: string }> {
  const db = await openDb()
  try {
    const { state, vault } = await readValues(db)
    if (!vault) throw new Error('Local protection has not been set up on this device.')
    if (!state || typeof state !== 'object' || (state as EncryptedStateRecord).format !== 'encrypted-v1') {
      throw new Error('Encrypted budget data is missing or has an unsupported format.')
    }
    const householdKey = await unlockHouseholdKey(vault, passphrase)
    const data = await decryptSnapshot((state as EncryptedStateRecord).envelope, householdKey)
    return { data, householdKey }
  } finally {
    db.close()
  }
}

let writeQueue: Promise<unknown> = Promise.resolve()

/** Serialise every IndexedDB mutation so restore, passphrase changes and autosaves cannot overwrite one another. */
export function withLocalWriteLock<T>(operation: () => Promise<T>): Promise<T> {
  const next = writeQueue.then(operation)
  writeQueue = next.then(() => undefined, () => undefined)
  return next
}

export function saveEncryptedLocalData(data: unknown, householdKey: string): Promise<void> {
  return withLocalWriteLock(async () => {
    const db = await openDb()
    try {
      const { state } = await readValues(db)
      if (!state || typeof state !== 'object' || (state as EncryptedStateRecord).format !== 'encrypted-v1') {
        throw new Error('Encrypted local storage is not initialized.')
      }
      const previous = (state as EncryptedStateRecord).envelope
      const envelope = await encryptSnapshot(data, {
        householdId: LOCAL_HOUSEHOLD_ID,
        deviceId: LOCAL_DEVICE_ID,
        revision: previous.revision + 1,
        parentRevision: previous.revision
      }, householdKey)
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(STORE, 'readwrite')
        tx.objectStore(STORE).put({ format: 'encrypted-v1', envelope } satisfies EncryptedStateRecord, STATE_KEY)
        tx.oncomplete = () => resolve()
        tx.onerror = () => reject(tx.error)
        tx.onabort = () => reject(tx.error ?? new Error('Encrypted budget changes could not be saved.'))
      })
    } finally {
      db.close()
    }
  })
}

/** Change the local vault passphrase without re-encrypting the household snapshot. */
export function changeLocalPassphrase(currentPassphrase: string, newPassphrase: string): Promise<void> {
  return withLocalWriteLock(async () => {
    const db = await openDb()
    try {
      const { vault, syncSettings } = await readValues(db)
      if (!vault) throw new Error('Local protection is not configured.')
      const replacement = await changeHouseholdKeyPassphrase(vault, currentPassphrase, newPassphrase)
      let replacementSettings: Record<string, unknown> | undefined
      if (syncSettings !== undefined) {
        if (!syncSettings || typeof syncSettings !== 'object' || Array.isArray(syncSettings)) {
          throw new Error('Saved sync settings are invalid; passphrase was not changed.')
        }
        const settings = syncSettings as Record<string, unknown>
        const protectedDevice = settings.protectedDeviceCredential as ProtectedHouseholdKey
        if (!protectedDevice || typeof protectedDevice !== 'object') {
          throw new Error('Saved device credential is invalid; passphrase was not changed.')
        }
        const deviceCredential = await unlockDeviceCredential(protectedDevice, currentPassphrase)
        const sharedHouseholdKey = await unlockHouseholdKey(settings.protectedHouseholdKey as ProtectedHouseholdKey, currentPassphrase)
        replacementSettings = {
          ...settings,
          protectedHouseholdKey: await protectHouseholdKey(sharedHouseholdKey, newPassphrase),
          protectedDeviceCredential: await protectDeviceCredential(deviceCredential, newPassphrase)
        }
        if (settings.protectedAdminCredential !== undefined) {
          const adminCredential = await unlockDeviceCredential(settings.protectedAdminCredential as ProtectedHouseholdKey, currentPassphrase)
          replacementSettings.protectedAdminCredential = await protectDeviceCredential(adminCredential, newPassphrase)
        }
      }
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(STORE, 'readwrite')
        const store = tx.objectStore(STORE)
        const vaultRequest = store.get(VAULT_KEY)
        const settingsRequest = store.get(SYNC_SETTINGS_KEY)
        let vaultRead = false
        let settingsRead = false
        let currentVault: unknown
        let currentSettings: unknown
        const commitIfReady = () => {
          if (!vaultRead || !settingsRead) return
          if (JSON.stringify(currentVault) !== JSON.stringify(vault)
            || JSON.stringify(currentSettings) !== JSON.stringify(syncSettings)) {
            tx.abort()
            return
          }
          store.put(replacement, VAULT_KEY)
          if (replacementSettings) store.put(replacementSettings, SYNC_SETTINGS_KEY)
        }
        vaultRequest.onsuccess = () => { currentVault = vaultRequest.result; vaultRead = true; commitIfReady() }
        settingsRequest.onsuccess = () => { currentSettings = settingsRequest.result; settingsRead = true; commitIfReady() }
        tx.oncomplete = () => resolve()
        tx.onerror = () => reject(tx.error)
        tx.onabort = () => reject(tx.error ?? new Error('Passphrase change was cancelled because the local vault changed.'))
      })
    } finally {
      db.close()
    }
  })
}
