import 'fake-indexeddb/auto'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createDeviceCredential, createHouseholdAdminCredential } from '../src/deviceCredential'
import { changeLocalPassphrase, protectLocalData } from '../src/localStorage'
import { protectDeviceCredential, protectHouseholdKey } from '../src/keyVault'
import { createHouseholdKey } from '../src/encryption'
import { clearSyncSettings, loadSyncSettings, saveSyncSettings, unlockSyncCredentials } from '../src/syncSettings'

const PASS = 'Sync settings test passphrase 2026'
const id = () => crypto.randomUUID()

async function reset(): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    const request = indexedDB.deleteDatabase('PeoHouseholdBudget')
    request.onsuccess = () => resolve()
    request.onerror = () => reject(request.error)
  })
}

test('stores only protected sync credentials and unlocks them with the vault passphrase', async () => {
  await reset()
  const deviceCredential = createDeviceCredential()
  const adminCredential = createHouseholdAdminCredential()
  const settings = {
    version: 1 as const,
    baseUrl: 'https://budget-sync.example.workers.dev',
    householdId: id(),
    deviceId: id(),
    protectedDeviceCredential: await protectDeviceCredential(deviceCredential, PASS),
    protectedHouseholdKey: await protectHouseholdKey(await createHouseholdKey(), PASS),
    protectedAdminCredential: await protectDeviceCredential(adminCredential, PASS)
  }
  await saveSyncSettings(settings)
  const loaded = await loadSyncSettings()
  assert.ok(loaded)
  assert.ok(!JSON.stringify(loaded).includes(deviceCredential))
  assert.ok(!JSON.stringify(loaded).includes(adminCredential))
  assert.deepEqual(await unlockSyncCredentials(loaded, PASS), { deviceCredential, adminCredential, householdKey: await import('../src/keyVault').then(async m => m.unlockHouseholdKey(settings.protectedHouseholdKey, 'Rotated sync settings passphrase 2027')) })
  await assert.rejects(() => unlockSyncCredentials(loaded, 'Incorrect sync passphrase'))
})

test('rejects insecure sync URLs and supports clearing saved sync settings', async () => {
  await reset()
  const settings = {
    version: 1 as const,
    baseUrl: 'http://untrusted.example',
    householdId: id(),
    deviceId: id(),
    protectedDeviceCredential: await protectDeviceCredential(createDeviceCredential(), PASS),
    protectedHouseholdKey: await protectHouseholdKey(await createHouseholdKey(), PASS)
  }
  await assert.rejects(() => saveSyncSettings(settings))
  assert.equal(await loadSyncSettings(), null)
  await clearSyncSettings()
})

test('rotates protected device and administrator credentials with the local passphrase', async () => {
  await reset()
  await protectLocalData(PASS, { entries: [], requests: [], categories: ['Home'], member: 'Juan' })
  const deviceCredential = createDeviceCredential()
  const adminCredential = createHouseholdAdminCredential()
  const settings = {
    version: 1 as const,
    baseUrl: 'https://budget-sync.example.workers.dev',
    householdId: id(),
    deviceId: id(),
    protectedDeviceCredential: await protectDeviceCredential(deviceCredential, PASS),
    protectedHouseholdKey: await protectHouseholdKey(await createHouseholdKey(), PASS),
    protectedAdminCredential: await protectDeviceCredential(adminCredential, PASS)
  }
  await saveSyncSettings(settings)
  await changeLocalPassphrase(PASS, 'Rotated sync settings passphrase 2027')
  const loaded = await loadSyncSettings()
  assert.ok(loaded)
  await assert.rejects(() => unlockSyncCredentials(loaded, PASS))
  assert.deepEqual(
    await unlockSyncCredentials(loaded, 'Rotated sync settings passphrase 2027'),
    { deviceCredential, adminCredential }
  )
})
