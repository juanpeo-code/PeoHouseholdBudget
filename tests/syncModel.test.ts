import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { applySharedHouseholdSnapshot, mergeSyncRecordMaps, stampChangedEntities, toSharedHouseholdSnapshot } from '../src/syncModel'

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

  it('does not confuse a voided transaction with a deletion tombstone', () => {
    const next = { ...base, entries: [{ ...base.entries[0], voided: true }] }
    const stamped = stampChangedEntities(base, next, 'Juan')
    assert.equal(stamped.syncRecords?.['entries:e1'].deletedAt, undefined)
    assert.equal((stamped.syncRecords?.['entries:e1'].value as { voided: boolean }).voided, true)
  })
})
