import { test } from 'node:test'
import assert from 'node:assert/strict'
import { getDebtUtilisation, getGoalProgress, getTotalDebt, getTotalSaved } from '../src/goalsDebt'

test('calculates savings goal progress and caps it at 100 percent', () => {
  assert.equal(getGoalProgress({ savedAmount: 250, targetAmount: 1000 }), 25)
  assert.equal(getGoalProgress({ savedAmount: 1200, targetAmount: 1000 }), 100)
})

test('returns zero progress for an invalid target', () => {
  assert.equal(getGoalProgress({ savedAmount: 100, targetAmount: 0 }), 0)
})

test('calculates credit utilisation and handles missing limits', () => {
  assert.equal(getDebtUtilisation({ balance: 2500, creditLimit: 10000 }), 25)
  assert.equal(getDebtUtilisation({ balance: 2500 }), null)
})

test('totals savings and debt independently', () => {
  assert.equal(getTotalSaved([
    { id: '1', name: 'Emergency fund', targetAmount: 10000, savedAmount: 2500, createdBy: 'Juan' },
    { id: '2', name: 'Holiday', targetAmount: 5000, savedAmount: 1000, createdBy: 'Tracey' }
  ]), 3500)
  assert.equal(getTotalDebt([
    { id: '1', name: 'Credit card', kind: 'credit-card', balance: 8000, createdBy: 'Juan' },
    { id: '2', name: 'Vehicle', kind: 'loan', balance: 120000, createdBy: 'Juan' }
  ]), 128000)
})
