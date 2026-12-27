type CashflowEntry = {
  type: 'income' | 'payment' | 'expense'
  amount: number
  date: string
  paid: boolean
  voided?: boolean
}

function shiftMonth(month: string, offset: number): string {
  const [year, monthNumber] = month.split('-').map(Number)
  const date = new Date(Date.UTC(year, monthNumber - 1 + offset, 1))
  return date.toISOString().slice(0, 7)
}

/**
 * Determines the selected month's opening balance.
 * Explicit monthly balances take priority; otherwise actual cashflow rolls
 * forward from the previous month. The legacy startingBalance is the fallback
 * starting point for older locally saved data.
 */
export function getMonthOpeningBalance(
  selectedMonth: string,
  entries: CashflowEntry[],
  monthlyBalances: Record<string, number>,
  legacyStartingBalance = 0
): number {
  const relevantMonths = [
    selectedMonth,
    ...entries.map(entry => entry.date.slice(0, 7)),
    ...Object.keys(monthlyBalances)
  ].filter(value => /^\d{4}-\d{2}$/.test(value) && value <= selectedMonth).sort()

  const firstMonth = relevantMonths[0] ?? selectedMonth
  let month = firstMonth
  let closingBalance = legacyStartingBalance

  while (month <= selectedMonth) {
    const openingBalance = Object.prototype.hasOwnProperty.call(monthlyBalances, month)
      ? monthlyBalances[month]
      : closingBalance

    const monthEntries = entries.filter(entry => !entry.voided && entry.date.startsWith(month))
    const received = monthEntries
      .filter(entry => entry.type === 'income' && entry.paid)
      .reduce((sum, entry) => sum + entry.amount, 0)
    const paidPayments = monthEntries
      .filter(entry => entry.type === 'payment' && entry.paid)
      .reduce((sum, entry) => sum + entry.amount, 0)
    const expenses = monthEntries
      .filter(entry => entry.type === 'expense')
      .reduce((sum, entry) => sum + entry.amount, 0)

    closingBalance = openingBalance + received - paidPayments - expenses
    if (month === selectedMonth) return openingBalance
    month = shiftMonth(month, 1)
  }

  return closingBalance
}
