export type RecurringRule = {
  id: string
  type: 'income' | 'payment'
  title: string
  amount: number
  category: string
  startDate: string
  dayOfMonth: number
  active: boolean
  createdBy: string
}

export type RecurringEntry = {
  id: string
  type: 'income' | 'payment' | 'expense'
  title: string
  amount: number
  category: string
  date: string
  paid: boolean
  recurring: boolean
  createdBy: string
  recurringRuleId?: string
  recurrenceMonth?: string
}

function monthNumber(month: string): number {
  const [year, number] = month.split('-').map(Number)
  return year * 12 + number - 1
}

function monthKey(value: number): string {
  const year = Math.floor(value / 12)
  const month = value % 12 + 1
  return year + '-' + String(month).padStart(2, '0')
}

export function generateRecurringEntries(
  rules: RecurringRule[],
  existingEntries: RecurringEntry[],
  throughMonth: string
): RecurringEntry[] {
  const generated: RecurringEntry[] = []
  const existing = new Set(existingEntries
    .filter(entry => entry.recurringRuleId && entry.recurrenceMonth)
    .map(entry => entry.recurringRuleId + ':' + entry.recurrenceMonth))
  const end = monthNumber(throughMonth)

  for (const rule of rules) {
    if (!rule.active || !Number.isFinite(rule.amount) || rule.amount <= 0) continue
    const start = monthNumber(rule.startDate.slice(0, 7))
    if (!Number.isFinite(start) || start > end) continue
    for (let current = start; current <= end; current++) {
      const occurrenceMonth = monthKey(current)
      const key = rule.id + ':' + occurrenceMonth
      if (existing.has(key)) continue
      const [year, month] = occurrenceMonth.split('-').map(Number)
      const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate()
      const day = Math.min(Math.max(1, Math.floor(rule.dayOfMonth)), lastDay)
      generated.push({
        id: 'rec-' + rule.id + '-' + occurrenceMonth,
        type: rule.type,
        title: rule.title,
        amount: rule.amount,
        category: rule.category,
        date: occurrenceMonth + '-' + String(day).padStart(2, '0'),
        paid: false,
        recurring: true,
        createdBy: rule.createdBy,
        recurringRuleId: rule.id,
        recurrenceMonth: occurrenceMonth
      })
      existing.add(key)
    }
  }
  return generated
}
