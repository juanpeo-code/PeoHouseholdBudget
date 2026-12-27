import { test } from 'node:test'
import assert from 'node:assert/strict'
import { getMonthOpeningBalance } from '../src/finance'

test('rolls actual closing balance into the following month', () => {
  const entries = [
    { type: 'income' as const, amount: 500, date: '2026-12-05', paid: true },
    { type: 'payment' as const, amount: 200, date: '2026-12-10', paid: true },
    { type: 'expense' as const, amount: 100, date: '2026-12-12', paid: true }
  ]
  assert.equal(getMonthOpeningBalance('2027-01', entries, { '2026-12': 1000 }), 1200)
})

test('does not roll unpaid income or unpaid payments into actual cashflow', () => {
  const entries = [
    { type: 'income' as const, amount: 500, date: '2026-12-05', paid: false },
    { type: 'payment' as const, amount: 200, date: '2026-12-10', paid: false },
    { type: 'expense' as const, amount: 100, date: '2026-12-12', paid: true }
  ]
  assert.equal(getMonthOpeningBalance('2027-01', entries, { '2026-12': 1000 }), 900)
})

test('a manually entered month opening balance overrides rollover', () => {
  const entries = [
    { type: 'income' as const, amount: 500, date: '2026-12-05', paid: true }
  ]
  assert.equal(getMonthOpeningBalance('2027-01', entries, { '2026-12': 1000, '2027-01': 2500 }), 2500)
})

test('handles December-to-January year boundaries', () => {
  const entries = [
    { type: 'income' as const, amount: 300, date: '2026-12-05', paid: true }
  ]
  assert.equal(getMonthOpeningBalance('2027-01', entries, { '2026-12': 700 }), 1000)
})

test('ignores entries dated after the selected month', () => {
  const entries = [
    { type: 'income' as const, amount: 999, date: '2027-02-05', paid: true }
  ]
  assert.equal(getMonthOpeningBalance('2027-01', entries, {}, 400), 400)
})

test('excludes removed transactions from actual cashflow rollover', () => {
  const entries = [
    { type: 'income' as const, amount: 500, date: '2026-12-05', paid: true },
    { type: 'payment' as const, amount: 200, date: '2026-12-10', paid: true, voided: true },
    { type: 'expense' as const, amount: 100, date: '2026-12-12', paid: true }
  ]
  assert.equal(getMonthOpeningBalance('2027-01', entries, { '2026-12': 1000 }), 1400)
})
