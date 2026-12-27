import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mergeSyncRecords, validateSyncEnvelope } from '../src/sync'
import { createHouseholdKey, decryptSnapshot, deriveSyncAuthToken, encryptSnapshot } from '../src/encryption'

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

test('derives a separate stable sync credential for each household', async () => {
  const key = await createHouseholdKey()
  const token = await deriveSyncAuthToken(key, 'home-1')
  assert.equal(token, await deriveSyncAuthToken(key, 'home-1'))
  assert.notEqual(token, key)
  assert.notEqual(token, await deriveSyncAuthToken(key, 'home-2'))
})
