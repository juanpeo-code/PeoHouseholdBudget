import 'fake-indexeddb/auto'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { protectLocalData, unlockLocalData } from '../src/localStorage'
import { createEncryptedBackup, restoreEncryptedBackup } from '../src/backup'
import { createDeviceCredential } from '../src/deviceCredential'
import { protectDeviceCredential, protectHouseholdKey } from '../src/keyVault'
import { createHouseholdKey } from '../src/encryption'
import { loadSyncSettings, saveSyncSettings } from '../src/syncSettings'

const DB_NAME = 'PeoHouseholdBudget'
const PASS = 'Household backup passphrase 2026'

async function reset(): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    const request = indexedDB.deleteDatabase(DB_NAME)
    request.onsuccess = () => resolve()
    request.onerror = () => reject(request.error)
    request.onblocked = () => reject(new Error('Database reset blocked.'))
  })
}

test('exports encrypted backup and restores its data on another local database state', async () => {
  await reset()
  const original = { entries: [{ id: 'one', title: 'Salary', amount: 28000 }], requests: [], categories: ['Income'], member: 'Juan' }
  const key = await protectLocalData(PASS, original)
  const backup = await createEncryptedBackup(key)
  assert.ok(!backup.includes('Salary'))
  await reset()
  await protectLocalData(PASS, { entries: [{ id: 'other', title: 'Temporary', amount: 1 }], requests: [], categories: ['Other'], member: 'Tracey' })
  await saveSyncSettings({
    version: 1,
    baseUrl: 'https://budget-sync.example.workers.dev',
    householdId: crypto.randomUUID(),
    deviceId: crypto.randomUUID(),
    protectedDeviceCredential: await protectDeviceCredential(createDeviceCredential(), PASS),
    protectedHouseholdKey: await protectHouseholdKey(await createHouseholdKey(), PASS)
  })
  const restored = await restoreEncryptedBackup(backup, PASS)
  assert.deepEqual(restored, original)
  assert.deepEqual((await unlockLocalData(PASS)).data, original)
  assert.equal(await loadSyncSettings(), null)
})

test('rejects wrong passphrase and tampered backup without changing existing data', async () => {
  await reset()
  const original = { entries: [{ id: 'keep', title: 'Keep this', amount: 100 }], requests: [], categories: ['Home'], member: 'Juan' }
  const key = await protectLocalData(PASS, original)
  const backup = await createEncryptedBackup(key)
  await assert.rejects(() => restoreEncryptedBackup(backup, 'Incorrect passphrase 2026'))
  const parsed = JSON.parse(backup) as { state: { envelope: { ciphertext: string } } }
  parsed.state.envelope.ciphertext = parsed.state.envelope.ciphertext.slice(0, -4) + 'AAAA'
  await assert.rejects(() => restoreEncryptedBackup(JSON.stringify(parsed), PASS))
  assert.deepEqual((await unlockLocalData(PASS)).data, original)
})
