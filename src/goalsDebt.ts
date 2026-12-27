export type SavingsGoal = {
  id: string
  name: string
  targetAmount: number
  savedAmount: number
  targetDate?: string
  createdBy: string
}

export type DebtAccount = {
  id: string
  name: string
  kind: 'credit-card' | 'loan' | 'other'
  balance: number
  creditLimit?: number
  interestRate?: number
  minimumPayment?: number
  createdBy: string
}

export function getGoalProgress(goal: Pick<SavingsGoal, 'savedAmount' | 'targetAmount'>): number {
  if (goal.targetAmount <= 0) return 0
  return Math.min(100, Math.max(0, (goal.savedAmount / goal.targetAmount) * 100))
}

export function getDebtUtilisation(debt: Pick<DebtAccount, 'balance' | 'creditLimit'>): number | null {
  if (!debt.creditLimit || debt.creditLimit <= 0) return null
  return Math.min(100, Math.max(0, (debt.balance / debt.creditLimit) * 100))
}

export function getTotalDebt(debts: DebtAccount[]): number {
  return debts.reduce((total, debt) => total + Math.max(0, debt.balance), 0)
}

export function getTotalSaved(goals: SavingsGoal[]): number {
  return goals.reduce((total, goal) => total + Math.max(0, goal.savedAmount), 0)
}
