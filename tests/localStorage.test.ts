import 'fake-indexeddb/auto'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { changeLocalPassphrase, inspectLocalVault, protectLocalData, unlockLocalData, saveEncryptedLocalData } from '../src/localStorage'

const DB_NAME = 'PeoHouseholdBudget'
const STORE = 'app'
const STATE_KEY = 'state'
const VAULT_KEY = 'local-vault'
const PASSPHRASE = 'A strong household passphrase 2026'

async function resetDatabase(): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    const request = indexedDB.deleteDatabase(DB_NAME)
    request.onsuccess = () => resolve()
    request.onerror = () => reject(request.error)
    request.onblocked = () => reject(new Error('Database reset was blocked.'))
  })
}

async function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1)
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(STORE)) request.result.createObjectStore(STORE)
    }
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}

async function seedLegacyState(value: unknown): Promise<void> {
  const db = await openDatabase()
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE, 'readwrite')
      tx.objectStore(STORE).put(value, STATE_KEY)
      tx.oncomplete = () => resolve()
      tx.onerror = () => reject(tx.error)
    })
  } finally {
    db.close()
  }
}

async function readStoredRecords(): Promise<{ state: unknown; vault: unknown }> {
  const db = await openDatabase()
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, 'readonly')
      const store = tx.objectStore(STORE)
      let state: unknown
      let vault: unknown
      const a = store.get(STATE_KEY)
      const b = store.get(VAULT_KEY)
      a.onsuccess = () => { state = a.result }
      b.onsuccess = () => { vault = b.result }
      tx.oncomplete = () => resolve({ state, vault })
      tx.onerror = () => reject(tx.error)
    })
  } finally {
    db.close()
  }
}

test('initialises a new encrypted budget and unlocks it without storing plaintext', async () => {
  await resetDatabase()
  const initial = { entries: [{ id: 'salary', amount: 25000, title: 'Monthly salary' }], member: 'Juan' }
  assert.equal((await inspectLocalVault()).status, 'new')
  await protectLocalData(PASSPHRASE, initial)
  assert.equal((await inspectLocalVault()).status, 'locked')
  const stored = await readStoredRecords()
  assert.equal((stored.state as { format: string }).format, 'encrypted-v1')
  assert.ok(!JSON.stringify(stored.state).includes('Monthly salary'))
  assert.ok(stored.vault)
  const opened = await unlockLocalData(PASSPHRASE)
  assert.deepEqual(opened.data, initial)
})

test('migrates legacy plaintext data and rejects an incorrect passphrase', async () => {
  await resetDatabase()
  const legacy = { entries: [{ id: 'rent', amount: 9000, title: 'Rent' }], requests: [], member: 'Tracey' }
  await seedLegacyState(legacy)
  assert.equal((await inspectLocalVault()).status, 'legacy')
  await protectLocalData(PASSPHRASE, { entries: [], requests: [], member: 'Juan' })
  assert.deepEqual((await unlockLocalData(PASSPHRASE)).data, legacy)
  const stored = await readStoredRecords()
  assert.equal((stored.state as { format: string }).format, 'encrypted-v1')
  assert.ok(!JSON.stringify(stored.state).includes('Rent'))
  await assert.rejects(() => unlockLocalData('This is the wrong passphrase'))
})

test('serialises encrypted saves and advances revisions without losing the latest state', async () => {
  await resetDatabase()
  const initial = { counter: 0, note: 'initial' }
  const key = await protectLocalData(PASSPHRASE, initial)
  await Promise.all([
    saveEncryptedLocalData({ counter: 1, note: 'first update' }, key),
    saveEncryptedLocalData({ counter: 2, note: 'second update' }, key)
  ])
  const opened = await unlockLocalData(PASSPHRASE)
  assert.deepEqual(opened.data, { counter: 2, note: 'second update' })
  const stored = await readStoredRecords()
  const envelope = (stored.state as { envelope: { revision: number; parentRevision: number } }).envelope
  assert.equal(envelope.revision, 3)
  assert.equal(envelope.parentRevision, 2)
})

test('changes the local passphrase while preserving encrypted budget data', async () => {
  await resetDatabase()
  const original = { entries: [{ id: 'rent', title: 'Rent', amount: 8500 }], requests: [], categories: ['Home'], member: 'Juan' }
  await protectLocalData(PASSPHRASE, original)
  await changeLocalPassphrase(PASSPHRASE, 'A replacement household passphrase 2027')
  await assert.rejects(() => unlockLocalData(PASSPHRASE))
  assert.deepEqual((await unlockLocalData('A replacement household passphrase 2027')).data, original)
})
