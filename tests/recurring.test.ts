import { test } from 'node:test'
import assert from 'node:assert/strict'
import { generateRecurringEntries } from '../src/recurring'

const rule = {
  id: 'salary', type: 'income' as const, title: 'Salary', amount: 19000,
  category: 'Income', startDate: '2026-11-25', dayOfMonth: 25, active: true, createdBy: 'Juan'
}

test('generates monthly occurrences through the selected month', () => {
  const entries = generateRecurringEntries([rule], [], '2027-02')
  assert.deepEqual(entries.map(entry => entry.date), ['2026-11-25', '2026-12-25', '2027-01-25', '2027-02-25'])
  assert.equal(entries.every(entry => entry.paid === false && entry.recurring), true)
})

test('does not duplicate existing occurrences', () => {
  const first = generateRecurringEntries([rule], [], '2026-12')
  const next = generateRecurringEntries([rule], first, '2026-12')
  assert.equal(next.length, 0)
})

test('clamps a day 31 occurrence to the final day of shorter months', () => {
  const endOfMonth = { ...rule, dayOfMonth: 31, startDate: '2027-01-31' }
  const entries = generateRecurringEntries([endOfMonth], [], '2027-02')
  assert.deepEqual(entries.map(entry => entry.date), ['2027-01-31', '2027-02-28'])
})

test('does not generate inactive rules or months before a rule starts', () => {
  assert.equal(generateRecurringEntries([{ ...rule, active: false }], [], '2027-01').length, 0)
  assert.equal(generateRecurringEntries([rule], [], '2026-10').length, 0)
})
