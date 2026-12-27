import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mergeSyncRecords, validateSyncEnvelope } from '../src/sync'
import { createHouseholdKey, decryptSnapshot, encryptSnapshot } from '../src/encryption'
import { changeHouseholdKeyPassphrase, createProtectedHouseholdKey, protectDeviceCredential, unlockDeviceCredential, unlockHouseholdKey } from '../src/keyVault'
import { createDeviceCredential } from '../src/deviceCredential'

test('merges records from both devices by stable ID and latest update', () => {
  const result = mergeSyncRecords(
    [{ id: 'a', updatedAt: '2026-12-01T10:00:00.000Z', updatedBy: 'juan-device', value: { amount: 100 } }],
    [
      { id: 'a', updatedAt: '2026-12-01T11:00:00.000Z', updatedBy: 'tracey-device', value: { amount: 125 } },
      { id: 'b', updatedAt: '2026-12-01T11:05:00.000Z', updatedBy: 'tracey-device', value: { amount: 50 } }
    ]
  )
  assert.equal(result.records.length, 2)
  assert.deepEqual(result.records.find(record => record.id === 'a')?.value, { amount: 125 })
  assert.equal(result.conflicts.length, 0)
})

test('reports simultaneous divergent edits instead of hiding the conflict', () => {
  const result = mergeSyncRecords(
    [{ id: 'a', updatedAt: '2026-12-01T10:00:00.000Z', updatedBy: 'juan-device', value: { amount: 100 } }],
    [{ id: 'a', updatedAt: '2026-12-01T10:00:00.000Z', updatedBy: 'tracey-device', value: { amount: 125 } }]
  )
  assert.equal(result.conflicts.length, 1)
  assert.equal(result.conflicts[0].id, 'a')
  assert.ok(result.records.length === 1)
})

test('a newer deletion tombstone prevents an older record from reappearing', () => {
  const deleted = { id: 'a', updatedAt: '2026-12-02T10:00:00.000Z', updatedBy: 'juan-device', deletedAt: '2026-12-02T10:00:00.000Z', value: { amount: 100 } }
  const older = { id: 'a', updatedAt: '2026-12-01T10:00:00.000Z', updatedBy: 'tracey-device', value: { amount: 100 } }
  const result = mergeSyncRecords([deleted], [older])
  assert.equal(result.records[0].deletedAt, deleted.deletedAt)
})

test('validates the versioned sync envelope schema', () => {
  assert.equal(validateSyncEnvelope({ version: 1, householdId: 'home-1', deviceId: 'phone-1', revision: 1, parentRevision: 0, createdAt: '2026-12-01T00:00:00.000Z', iv: 'abc', ciphertext: 'xyz' }), true)
  assert.equal(validateSyncEnvelope({ version: 2, householdId: 'home-1' }), false)
})

test('encrypts and decrypts a snapshot with a household key', async () => {
  const key = await createHouseholdKey()
  const snapshot = { entries: [{ id: 'one', amount: 1250.5 }], member: 'Juan' }
  const envelope = await encryptSnapshot(snapshot, { householdId: 'home-1', deviceId: 'phone-1', revision: 1, parentRevision: 0 }, key)
  assert.equal(validateSyncEnvelope(envelope), true)
  assert.deepEqual(await decryptSnapshot(envelope, key), snapshot)
  assert.notEqual(envelope.ciphertext, JSON.stringify(snapshot))
})

test('rejects a snapshot encrypted with a different household key', async () => {
  const key = await createHouseholdKey()
  const wrongKey = await createHouseholdKey()
  const envelope = await encryptSnapshot({ secret: 'household data' }, { householdId: 'home-1', deviceId: 'phone-1', revision: 1, parentRevision: 0 }, key)
  await assert.rejects(() => decryptSnapshot(envelope, wrongKey))
})

test('creates distinct random device and administrator credentials', () => {
  const firstDevice = createDeviceCredential()
  const secondDevice = createDeviceCredential()
  assert.notEqual(firstDevice, secondDevice)
  assert.equal(firstDevice.length, 43)
})

test('protects the household key at rest and unlocks it with the correct passphrase', async () => {
  const created = await createProtectedHouseholdKey('A long household passphrase 2026')
  assert.notEqual(created.protectedKey.ciphertext, created.householdKey)
  assert.equal(await unlockHouseholdKey(created.protectedKey, 'A long household passphrase 2026'), created.householdKey)
  await assert.rejects(() => unlockHouseholdKey(created.protectedKey, 'incorrect passphrase'))
})

test('requires a strong local key-vault passphrase', async () => {
  await assert.rejects(() => createProtectedHouseholdKey('short'))
})


test('protects device credentials at rest and rejects incorrect passphrases', async () => {
  const credential = createDeviceCredential()
  const protectedCredential = await protectDeviceCredential(credential, 'A long household passphrase 2026')
  assert.notEqual(protectedCredential.ciphertext, credential)
  assert.equal(await unlockDeviceCredential(protectedCredential, 'A long household passphrase 2026'), credential)
  await assert.rejects(() => unlockDeviceCredential(protectedCredential, 'incorrect passphrase'))
})

test('changes the key-vault passphrase without changing the household encryption key', async () => {
  const original = await createProtectedHouseholdKey('Original household passphrase 2026')
  const replacement = await changeHouseholdKeyPassphrase(original.protectedKey, 'Original household passphrase 2026', 'Replacement household passphrase 2027')
  assert.notEqual(replacement.ciphertext, original.protectedKey.ciphertext)
  assert.equal(await unlockHouseholdKey(replacement, 'Replacement household passphrase 2027'), original.householdKey)
  await assert.rejects(() => unlockHouseholdKey(replacement, 'Original household passphrase 2026'))
  await assert.rejects(() => changeHouseholdKeyPassphrase(original.protectedKey, 'wrong current passphrase', 'Another replacement passphrase'))
})
