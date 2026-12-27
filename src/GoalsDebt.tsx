import { useState } from 'react'
import type { FormEvent } from 'react'
import { Plus, Target, CreditCard, PiggyBank, TrendingDown } from 'lucide-react'
import type { DebtAccount, SavingsGoal } from './goalsDebt'
import { getDebtUtilisation, getGoalProgress, getTotalDebt, getTotalSaved } from './goalsDebt'

type Props = {
  goals: SavingsGoal[]
  debts: DebtAccount[]
  member: string
  onAddGoal: (goal: SavingsGoal) => void
  onAddDebt: (debt: DebtAccount) => void
  onUpdateGoal: (id: string, savedAmount: number) => void
  onUpdateDebt: (id: string, balance: number) => void
}

const money = (value: number) => new Intl.NumberFormat('en-ZA', { style: 'currency', currency: 'ZAR', maximumFractionDigits: 0 }).format(value)
const makeId = () => crypto.randomUUID()

export default function GoalsDebt({ goals, debts, member, onAddGoal, onAddDebt, onUpdateGoal, onUpdateDebt }: Props) {
  const [form, setForm] = useState<'goal' | 'debt' | null>(null)
  const [name, setName] = useState('')
  const [amount, setAmount] = useState('')
  const [target, setTarget] = useState('')
  const [kind, setKind] = useState<DebtAccount['kind']>('credit-card')
  const [limit, setLimit] = useState('')
  const [rate, setRate] = useState('')
  const [minimum, setMinimum] = useState('')
  const [targetDate, setTargetDate] = useState('')

  function closeForm() {
    setForm(null); setName(''); setAmount(''); setTarget(''); setLimit(''); setRate(''); setMinimum(''); setTargetDate('')
  }
  function submit(e: FormEvent) {
    e.preventDefault()
    const value = Number(amount)
    if (!name.trim() || !Number.isFinite(value) || value < 0) return
    if (form === 'goal') {
      const targetAmount = Number(target)
      if (!Number.isFinite(targetAmount) || targetAmount <= 0) return
      onAddGoal({ id: makeId(), name: name.trim(), targetAmount, savedAmount: value, targetDate: targetDate || undefined, createdBy: member })
    } else if (form === 'debt') {
      onAddDebt({
        id: makeId(), name: name.trim(), kind, balance: value,
        creditLimit: limit === '' ? undefined : Number(limit),
        interestRate: rate === '' ? undefined : Number(rate),
        minimumPayment: minimum === '' ? undefined : Number(minimum),
        createdBy: member
      })
    }
    closeForm()
  }

  return <div className="goals-debt-page">
    <section className="stat-grid">
      <div className="stat-card"><div className="stat-icon income-icon"><PiggyBank size={18}/></div><div><span>Total saved across goals</span><strong>{money(getTotalSaved(goals))}</strong><small>Tracked separately from available cash</small></div></div>
      <div className="stat-card"><div className="stat-icon payment-icon"><CreditCard size={18}/></div><div><span>Total outstanding debt</span><strong>{money(getTotalDebt(debts))}</strong><small>Balances are not monthly payments</small></div></div>
      <div className="stat-card"><div className="stat-icon request-icon"><Target size={18}/></div><div><span>Active savings goals</span><strong>{goals.length}</strong><small>{debts.length} debt accounts tracked</small></div></div>
    </section>

    <div className="section-heading"><div><h2>Savings goals</h2><p>Track progress towards the things your household is saving for.</p></div><button className="primary-button" onClick={() => setForm('goal')}><Plus size={16}/> Add goal</button></div>
    {goals.length ? <div className="goal-grid">{goals.map(goal => {
      const progress = getGoalProgress(goal)
      return <article className="goal-card" key={goal.id}>
        <div className="goal-card-top"><div className="goal-icon"><Target size={18}/></div><span>{progress.toFixed(0)}%</span></div>
        <h3>{goal.name}</h3><div className="goal-amounts"><strong>{money(goal.savedAmount)}</strong><span>of {money(goal.targetAmount)}</span></div>
        <div className="progress-track"><div className="progress-fill" style={{ width: progress + '%' }}/></div>
        <div className="goal-foot"><span>{money(Math.max(0, goal.targetAmount - goal.savedAmount))} to go</span><span>{goal.targetDate ? 'Target ' + new Date(goal.targetDate + 'T12:00:00').toLocaleDateString('en-ZA') : 'No target date'}</span></div>
        <form className="inline-update" onSubmit={e => { e.preventDefault(); const input = e.currentTarget.elements.namedItem('saved') as HTMLInputElement; const next = Number(input.value); if (Number.isFinite(next) && next >= 0) onUpdateGoal(goal.id, next); input.value = '' }}>
          <input name="saved" type="number" min="0" step="0.01" placeholder="Update saved balance" aria-label={'Update saved balance for ' + goal.name}/>
          <button className="secondary-button" type="submit">Update</button>
        </form>
      </article>
    })}</div> : <div className="empty-state goal-empty"><div className="empty-icon"><PiggyBank size={22}/></div><strong>No savings goals yet</strong><span>Create a goal such as an emergency fund, holiday or school savings target.</span><button className="secondary-button" onClick={() => setForm('goal')}><Plus size={15}/> Create first goal</button></div>}

    <div className="section-heading"><div><h2>Debt accounts</h2><p>Keep credit cards and loans visible without counting their balances as monthly expenses.</p></div><button className="secondary-button" onClick={() => setForm('debt')}><Plus size={16}/> Add debt</button></div>
    {debts.length ? <div className="debt-list">{debts.map(debt => {
      const utilisation = getDebtUtilisation(debt)
      return <article className="debt-card" key={debt.id}>
        <div className="debt-icon"><CreditCard size={19}/></div><div className="debt-main"><strong>{debt.name}</strong><span>{debt.kind === 'credit-card' ? 'Credit card' : debt.kind === 'loan' ? 'Loan' : 'Other debt'}{debt.interestRate !== undefined ? ' · ' + debt.interestRate + '% interest' : ''}{debt.minimumPayment !== undefined ? ' · Min. ' + money(debt.minimumPayment) : ''}</span>
          {utilisation !== null && <><div className="progress-track debt-progress"><div className="progress-fill debt-fill" style={{ width: utilisation + '%' }}/></div><small>{utilisation.toFixed(0)}% of {money(debt.creditLimit!)} credit limit used</small></>}
        </div><div className="debt-balance"><strong>{money(debt.balance)}</strong><span>Outstanding</span></div>
        <form className="debt-update" onSubmit={e => { e.preventDefault(); const input = e.currentTarget.elements.namedItem('balance') as HTMLInputElement; const next = Number(input.value); if (Number.isFinite(next) && next >= 0) onUpdateDebt(debt.id, next); input.value = '' }}>
          <input name="balance" type="number" min="0" step="0.01" placeholder="New balance" aria-label={'Update balance for ' + debt.name}/>
          <button className="secondary-button" type="submit">Update</button>
        </form>
      </article>
    })}</div> : <div className="empty-state"><div className="empty-icon"><TrendingDown size={22}/></div><strong>No debt accounts tracked</strong><span>Add your credit cards, vehicle finance or other loans to monitor outstanding balances.</span></div>}

    <div className="notice info"><TrendingDown size={17}/><span>Important: these are tracking balances only. Updating a savings or debt balance does not create a cash transaction. Record money actually paid or transferred in Transactions once, to keep available cash accurate.</span></div>

    {form && <div className="modal-backdrop" onMouseDown={e => { if (e.target === e.currentTarget) closeForm() }}><section className="modal"><div className="modal-header"><div><span className="eyebrow">HOUSEHOLD FINANCIAL TRACKING</span><h2>{form === 'goal' ? 'Create savings goal' : 'Add debt account'}</h2></div><button className="icon-button" onClick={closeForm} aria-label="Close">×</button></div>
      <form onSubmit={submit}>
        <label className="field-label">Name<input required value={name} onChange={e => setName(e.target.value)} placeholder={form === 'goal' ? 'e.g. Emergency fund' : 'e.g. Credit card'}/></label>
        {form === 'goal' ? <>
          <label className="field-label">Target amount (ZAR)<input required type="number" min="0.01" step="0.01" value={target} onChange={e => setTarget(e.target.value)} placeholder="0.00"/></label>
          <label className="field-label">Already saved (ZAR)<input required type="number" min="0" step="0.01" value={amount} onChange={e => setAmount(e.target.value)} placeholder="0.00"/></label>
          <label className="field-label">Target date (optional)<input type="date" value={targetDate} onChange={e => setTargetDate(e.target.value)}/></label>
        </> : <>
          <label className="field-label">Account type<select value={kind} onChange={e => setKind(e.target.value as DebtAccount['kind'])}><option value="credit-card">Credit card</option><option value="loan">Loan / vehicle finance</option><option value="other">Other debt</option></select></label>
          <label className="field-label">Outstanding balance (ZAR)<input required type="number" min="0" step="0.01" value={amount} onChange={e => setAmount(e.target.value)} placeholder="0.00"/></label>
          {kind === 'credit-card' && <label className="field-label">Credit limit (optional)<input type="number" min="0" step="0.01" value={limit} onChange={e => setLimit(e.target.value)} placeholder="0.00"/></label>}
          <label className="field-label">Interest rate % (optional)<input type="number" min="0" step="0.01" value={rate} onChange={e => setRate(e.target.value)} placeholder="e.g. 19.5"/></label>
          <label className="field-label">Minimum monthly payment (optional)<input type="number" min="0" step="0.01" value={minimum} onChange={e => setMinimum(e.target.value)} placeholder="0.00"/></label>
        </>}
        <div className="modal-actions"><button type="button" className="secondary-button" onClick={closeForm}>Cancel</button><button type="submit" className="primary-button"><Plus size={15}/> Save {form === 'goal' ? 'goal' : 'debt'}</button></div>
      </form>
    </section></div>}
  </div>
}
