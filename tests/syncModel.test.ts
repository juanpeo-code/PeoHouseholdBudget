import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { applySharedHouseholdSnapshot, mergeHouseholdData, mergeSyncRecordMaps, stampChangedEntities, toSharedHouseholdSnapshot } from '../src/syncModel'

const base = {
  entries: [{ id: 'e1', title: 'Salary', amount: 1000 }],
  requests: [],
  savingsGoals: [{ id: 'g1', name: 'Emergency', savedAmount: 100 }],
  debts: [{ id: 'd1', name: 'Card', balance: 500 }],
  recurringRules: [{ id: 'r1', title: 'Rent', active: true }],
  categories: ['Groceries'],
  startingBalance: 200,
  monthlyBalances: { '2026-12': 300 },
  categoryBudgets: { Groceries: 1000 },
  member: 'Juan'
}

describe('shared household sync model', () => {
  it('stamps changed entities and leaves unchanged entities alone', () => {
    const next = { ...base, entries: [{ ...base.entries[0], amount: 1200 }] }
    const stamped = stampChangedEntities(base, next, 'Juan', '2026-12-27T10:00:00.000Z')
    assert.equal(stamped.syncRecords?.['entries:e1'].updatedBy, 'Juan')
    assert.equal((stamped.syncRecords?.['entries:e1'].value as { amount: number }).amount, 1200)
    assert.equal(stamped.syncRecords?.['savingsGoals:g1'], undefined)
  })

  it('creates tombstones for removed entities and categories', () => {
    const next = { ...base, entries: [], categories: [] }
    const stamped = stampChangedEntities(base, next, 'Tracey', '2026-12-27T10:00:00.000Z')
    assert.equal(stamped.syncRecords?.['entries:e1'].deletedAt, '2026-12-27T10:00:00.000Z')
    assert.equal(stamped.syncRecords?.['categories:Groceries'].deletedAt, '2026-12-27T10:00:00.000Z')
  })

  it('tracks balances and budgets as independently mergeable values', () => {
    const next = { ...base, monthlyBalances: { '2026-12': 450 }, categoryBudgets: { Groceries: 1200 } }
    const stamped = stampChangedEntities(base, next, 'Juan', '2026-12-27T10:00:00.000Z')
    assert.equal(stamped.syncRecords?.['monthlyBalances:2026-12'].value, 450)
    assert.equal(stamped.syncRecords?.['categoryBudgets:Groceries'].value, 1200)
  })

  it('excludes the device-local member selection from snapshots', () => {
    const stamped = stampChangedEntities(base, { ...base, member: 'Tracey' }, 'Tracey')
    const snapshot = toSharedHouseholdSnapshot(stamped)
    assert.equal('member' in snapshot, false)
    const restored = applySharedHouseholdSnapshot({ ...base, member: 'Juan' }, snapshot)
    assert.equal(restored.member, 'Juan')
  })

  it('merges namespaced records without collisions across collections', () => {
    const local = stampChangedEntities({ ...base, entries: [], requests: [] }, base, 'Juan', '2026-12-27T10:00:00.000Z').syncRecords ?? {}
    const remote = stampChangedEntities({ ...base, entries: [], requests: [] }, { ...base, entries: [], requests: [{ id: 'e1', title: 'Same raw ID' }] }, 'Tracey', '2026-12-27T10:01:00.000Z').syncRecords ?? {}
    const merged = mergeSyncRecordMaps(local, remote)
    assert.ok(merged.records['entries:e1'])
    assert.ok(merged.records['requests:e1'])
    assert.equal(merged.conflicts.length, 0)
  })

  it('merges independent changes from two devices without losing either', () => {
    const localBase = stampChangedEntities({ ...base, entries: [], requests: [] }, base, 'Juan', '2026-12-27T10:00:00.000Z')
    const remoteBase = stampChangedEntities({ ...base, entries: [], requests: [] }, {
      ...base,
      entries: [{ ...base.entries[0], amount: 1500 }],
      requests: [{ id: 'q1', title: 'Buy groceries' }],
      member: 'Tracey'
    }, 'Tracey', '2026-12-27T10:01:00.000Z')
    const result = mergeHouseholdData(localBase, toSharedHouseholdSnapshot(remoteBase))
    assert.equal(result.data.entries[0].amount, 1500)
    assert.equal(result.data.requests[0].title, 'Buy groceries')
    assert.equal(result.data.member, 'Juan')
    assert.equal(result.conflicts.length, 0)
  })

  it('keeps a newer tombstone over an older entity version', () => {
    const original = stampChangedEntities({ ...base, entries: [] }, base, 'Juan', '2026-12-27T10:00:00.000Z')
    const removed = stampChangedEntities(base, { ...base, entries: [] }, 'Tracey', '2026-12-27T10:02:00.000Z')
    const result = mergeHouseholdData(original, toSharedHouseholdSnapshot(removed))
    assert.equal(result.data.entries.length, 0)
    assert.ok(result.data.syncRecords?.['entries:e1'].deletedAt)
  })

  it('reports same-time divergent edits for user-visible resolution', () => {
    const local = stampChangedEntities({ ...base, entries: [] }, { ...base, entries: [{ ...base.entries[0], amount: 1100 }] }, 'Juan', '2026-12-27T10:00:00.000Z')
    const remote = stampChangedEntities({ ...base, entries: [] }, { ...base, entries: [{ ...base.entries[0], amount: 1200 }] }, 'Tracey', '2026-12-27T10:00:00.000Z')
    const result = mergeHouseholdData(local, toSharedHouseholdSnapshot(remote))
    assert.equal(result.conflicts.length, 1)
    assert.ok([1100, 1200].includes(result.data.entries[0].amount))
  })

  it('does not confuse a voided transaction with a deletion tombstone', () => {
    const next = { ...base, entries: [{ ...base.entries[0], voided: true }] }
    const stamped = stampChangedEntities(base, next, 'Juan')
    assert.equal(stamped.syncRecords?.['entries:e1'].deletedAt, undefined)
    assert.equal((stamped.syncRecords?.['entries:e1'].value as { voided: boolean }).voided, true)
  })
})
