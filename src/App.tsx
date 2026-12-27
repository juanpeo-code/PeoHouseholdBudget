import { useEffect, useMemo, useState } from 'react'
import { getMonthOpeningBalance } from './finance'
import GoalsDebt from './GoalsDebt'
import type { DebtAccount, SavingsGoal } from './goalsDebt'
import { generateRecurringEntries } from './recurring'
import { stampChangedEntities } from './syncModel'
import { changeLocalPassphrase, inspectLocalVault, protectLocalData, saveEncryptedLocalData, unlockLocalData } from './localStorage'
import { createEncryptedBackup, restoreEncryptedBackup } from './backup'
import type { LocalVaultStatus } from './localStorage'
import type { SyncRecord } from './sync'
import type { RecurringRule } from './recurring'
import { createSharedHousehold, createHouseholdInvitation, joinSharedHousehold } from './householdSetup'
import { loadSyncSettings, unlockSyncCredentials, type StoredSyncSettings } from './syncSettings'
import { syncHousehold } from './syncEngine'
import { listRemoteDevices, revokeRemoteDevice, type RemoteDevice } from './syncClient'
import {
  Activity, ArrowDownLeft, ArrowUpRight, Bell, CalendarDays, Check, CheckCircle2,
  ChevronDown, Clock3, CreditCard, House, ListChecks, Plus,
  Receipt, Repeat2, Settings2, ShoppingBag, Target, TrendingUp, Wallet, X
} from 'lucide-react'

type EntryType = 'income' | 'payment' | 'expense'
type Entry = {
  id: string
  type: EntryType
  title: string
  amount: number
  category: string
  date: string
  paid: boolean
  recurring: boolean
  createdBy: string
  recurringRuleId?: string
  recurrenceMonth?: string
  voided?: boolean
}
type HouseholdRequest = {
  id: string
  title: string
  assignedTo: string
  reminderAt: string
  status: 'pending' | 'accepted' | 'completed' | 'cancelled'
  createdBy: string
  createdAt: string
}
type AppData = {
  entries: Entry[]
  requests: HouseholdRequest[]
  startingBalance: number
  monthlyBalances?: Record<string, number>
  categoryBudgets?: Record<string, number>
  member: string
  categories: string[]
  savingsGoals?: SavingsGoal[]
  debts?: DebtAccount[]
  recurringRules?: RecurringRule[]
  syncRecords?: Record<string, SyncRecord<unknown>>
}
const DEFAULT_CATEGORIES = ['Groceries', 'Utilities', 'Transport', 'Medical', 'School & children', 'Home', 'Subscriptions', 'Savings', 'Debt', 'Personal', 'Other']
const EMPTY: AppData = { entries: [], requests: [], startingBalance: 0, member: 'Juan', categories: DEFAULT_CATEGORIES, savingsGoals: [], debts: [], recurringRules: [] }

const money = (value: number) => new Intl.NumberFormat('en-ZA', { style: 'currency', currency: 'ZAR', maximumFractionDigits: 0 }).format(value)
const today = () => new Date().toISOString().slice(0, 10)
const currentMonth = () => today().slice(0, 7)
const newId = () => crypto.randomUUID()

export default function App() {
  const [data, setData] = useState<AppData>(EMPTY)
  const updateData = (updater: (previous: AppData) => AppData) => setData(previous => {
    const next = updater(previous)
    return stampChangedEntities(previous, next, previous.member)
  })
  const [ready, setReady] = useState(false)
  const [vaultStatus, setVaultStatus] = useState<LocalVaultStatus | null>(null)
  const [unlocked, setUnlocked] = useState(false)
  const [encryptionKey, setEncryptionKey] = useState('')
  const [passphrase, setPassphrase] = useState('')
  const [passphraseConfirm, setPassphraseConfirm] = useState('')
  const [vaultError, setVaultError] = useState('')
  const [tab, setTab] = useState('Overview')
  const [showForm, setShowForm] = useState<EntryType | 'request' | null>(null)
  const [editingEntryId, setEditingEntryId] = useState<string | null>(null)
  const [editingRuleId, setEditingRuleId] = useState<string | null>(null)
  const [month, setMonth] = useState(currentMonth())
  const [formTitle, setFormTitle] = useState('')
  const [formAmount, setFormAmount] = useState('')
  const [formCategory, setFormCategory] = useState(DEFAULT_CATEGORIES[0])
  const [formDate, setFormDate] = useState(today())
  const [formRecurring, setFormRecurring] = useState(false)
  const [formAssigned, setFormAssigned] = useState('Juan')
  const [formReminder, setFormReminder] = useState('')
  const [newCategory, setNewCategory] = useState('')
  const [saveError, setSaveError] = useState('')
  const [backupMessage, setBackupMessage] = useState('')
  const [backupBusy, setBackupBusy] = useState(false)
  const [currentPassphrase, setCurrentPassphrase] = useState('')
  const [newPassphrase, setNewPassphrase] = useState('')
  const [confirmNewPassphrase, setConfirmNewPassphrase] = useState('')
  const [syncSettings, setSyncSettings] = useState<StoredSyncSettings | null>(null)
  const [syncMessage, setSyncMessage] = useState('')
  const [syncBusy, setSyncBusy] = useState(false)
  const [inviteUrl, setInviteUrl] = useState('')
  const [remoteDevices, setRemoteDevices] = useState<RemoteDevice[]>([])

  useEffect(() => {
    inspectLocalVault().then(info => setVaultStatus(info.status))
      .catch(() => setVaultError('Could not open local storage on this device.'))
      .finally(() => setReady(true))
  }, [])
  async function openProtectedBudget() {
    setVaultError('')
    if (passphrase.length < 12) {
      setVaultError('Use a passphrase of at least 12 characters.')
      return
    }
    try {
      if (vaultStatus === 'new' || vaultStatus === 'legacy') {
        if (passphrase !== passphraseConfirm) {
          setVaultError('The passphrases do not match.')
          return
        }
        await protectLocalData(passphrase, EMPTY)
      }
      const opened = await unlockLocalData(passphrase)
      const loaded = opened.data as AppData
      if (!loaded || !Array.isArray(loaded.entries) || !Array.isArray(loaded.requests)) {
        throw new Error('The saved household budget has an invalid data format.')
      }
      const baseline: AppData = { ...EMPTY, entries: [], requests: [], savingsGoals: [], debts: [], recurringRules: [], categories: [] }
      setData(stampChangedEntities(baseline, { ...EMPTY, ...loaded }, loaded.member))
      setEncryptionKey(opened.householdKey)
      setUnlocked(true)
      setPassphrase('')
      setPassphraseConfirm('')
    } catch {
      setVaultError(vaultStatus === 'locked' ? 'Could not unlock. Check your passphrase and try again.' : 'Could not protect this device. Your existing data has not been intentionally cleared.')
    }
  }
  useEffect(() => {
    if (ready && unlocked) loadSyncSettings().then(setSyncSettings).catch(() => setSyncMessage('Could not read saved sync settings.'))
  }, [ready, unlocked])
  useEffect(() => {
    if (ready && unlocked && encryptionKey) saveEncryptedLocalData(data, encryptionKey).catch(() => setSaveError('Encrypted changes could not be saved locally.'))
  }, [data, ready, unlocked, encryptionKey])
  async function updatePassphrase() {
    if (backupBusy) return
    if (newPassphrase.length < 12) { setBackupMessage('Use a new passphrase of at least 12 characters.'); return }
    if (newPassphrase !== confirmNewPassphrase) { setBackupMessage('The new passphrases do not match.'); return }
    setBackupBusy(true)
    setBackupMessage('')
    try {
      await changeLocalPassphrase(currentPassphrase, newPassphrase)
      setCurrentPassphrase('')
      setNewPassphrase('')
      setConfirmNewPassphrase('')
      setBackupMessage('Passphrase changed. Your budget encryption key and encrypted records were preserved.')
    } catch (error) {
      setBackupMessage(error instanceof Error ? error.message : 'Could not change the passphrase.')
    } finally { setBackupBusy(false) }
  }

  async function setupSharedHousehold() {
    if (syncBusy || syncSettings) return
    const baseUrl = window.prompt('Enter your deployed Cloudflare Worker URL (for example https://your-worker.workers.dev):')
    if (!baseUrl) return
    const secret = window.prompt('Enter this budget’s current passphrase to protect the shared household keys:')
    if (!secret) return
    setSyncBusy(true); setSyncMessage('Creating the encrypted household…')
    try {
      const result = await createSharedHousehold({ baseUrl, appUrl: window.location.href.split('#')[0], passphrase: secret, data })
      setSyncSettings(result.settings)
      setData(result.data)
      setSyncMessage('Household created and first encrypted snapshot uploaded. You can now invite the second device.')
    } catch (error) { setSyncMessage(error instanceof Error ? error.message : 'Household setup failed.') }
    finally { setSyncBusy(false) }
  }

  async function makeHouseholdInvite() {
    if (!syncSettings || syncBusy) return
    const secret = window.prompt('Enter the current budget passphrase to unlock the household invitation key:')
    if (!secret) return
    setSyncBusy(true); setSyncMessage('Creating a one-time invitation…')
    try {
      const url = await createHouseholdInvitation({ settings: syncSettings, passphrase: secret, appUrl: window.location.href.split('#')[0] })
      setInviteUrl(url)
      setSyncMessage('Invitation created. Share this link privately; it expires after 24 hours and can only be used once.')
    } catch (error) { setSyncMessage(error instanceof Error ? error.message : 'Invitation creation failed.') }
    finally { setSyncBusy(false) }
  }

  async function acceptHouseholdInvite() {
    if (syncBusy) return
    const inviteLink = window.location.hash.includes('invite=')
      ? window.location.hash
      : window.prompt('Paste the complete household invitation link:')
    if (!inviteLink) return
    const fragment = inviteLink.startsWith('#') ? inviteLink : (() => { try { return new URL(inviteLink).hash } catch { return '' } })()
    if (!fragment.includes('invite=')) { setSyncMessage('That does not look like a valid invitation link.'); return }
    const baseUrl = window.prompt('Enter the Cloudflare Worker URL supplied by the household owner:')
    if (!baseUrl) return
    const secret = window.prompt('Create a passphrase of at least 12 characters for this device’s local protection:')
    if (!secret) return
    const hasLocalData = data.entries.length > 0 || data.requests.length > 0 || (data.savingsGoals?.length ?? 0) > 0 || (data.debts?.length ?? 0) > 0
    if (hasLocalData && !window.confirm('Joining will replace this device’s current budget with the shared household budget. Export a backup first if you need to keep it. Continue?')) return
    setSyncBusy(true); setSyncMessage('Validating and accepting the invitation…')
    try {
      const settings = await joinSharedHousehold({ fragment, baseUrl, passphrase: secret })
      setSyncSettings(settings)
      const cleanLocal = { ...EMPTY, member: data.member, entries: [], requests: [], categories: [], savingsGoals: [], debts: [], recurringRules: [], startingBalance: 0, monthlyBalances: {}, categoryBudgets: {}, syncRecords: {} }
      const credentials = await unlockSyncCredentials(settings, secret)
      const outcome = await syncHousehold(cleanLocal, { baseUrl: settings.baseUrl, householdId: settings.householdId, deviceId: settings.deviceId, deviceCredential: credentials.deviceCredential, householdKey: credentials.householdKey })
      setData(outcome.data)
      setEncryptionKey((await unlockLocalData(secret)).householdKey)
      window.history.replaceState(null, '', window.location.pathname + window.location.search)
      setInviteUrl('')
      setSyncMessage('This device joined the household and downloaded its encrypted budget.')
    } catch (error) { setSyncMessage(error instanceof Error ? error.message : 'Could not join the household.') }
    finally { setSyncBusy(false) }
  }

  async function runHouseholdSync() {
    if (!syncSettings || syncBusy) return
    const secret = window.prompt('Enter the current budget passphrase to unlock sync for this session:')
    if (!secret) return
    setSyncBusy(true); setSyncMessage('Synchronising encrypted household data…')
    try {
      const credentials = await unlockSyncCredentials(syncSettings, secret)
      const outcome = await syncHousehold(data, {
        baseUrl: syncSettings.baseUrl, householdId: syncSettings.householdId,
        deviceId: syncSettings.deviceId, deviceCredential: credentials.deviceCredential,
        householdKey: credentials.householdKey
      })
      setData(outcome.data)
      setSyncMessage('Sync complete. ' + (outcome.uploaded ? 'Changes uploaded.' : 'Already up to date.') + (outcome.conflicts.length ? ' ' + outcome.conflicts.length + ' conflict(s) were detected; the current merge policy selected a deterministic version.' : ''))
    } catch (error) { setSyncMessage(error instanceof Error ? error.message : 'Synchronisation failed.') }
    finally { setSyncBusy(false) }
  }

  async function refreshDevices() {
    if (!syncSettings || syncBusy) return
    const secret = window.prompt('Administrator passphrase required to view household devices:')
    if (!secret) return
    setSyncBusy(true)
    try {
      const credentials = await unlockSyncCredentials(syncSettings, secret)
      if (!credentials.adminCredential) throw new Error('This device does not have administrator permissions.')
      setRemoteDevices(await listRemoteDevices(syncSettings.baseUrl, syncSettings.householdId, credentials.adminCredential))
    } catch (error) { setSyncMessage(error instanceof Error ? error.message : 'Could not load devices.') }
    finally { setSyncBusy(false) }
  }

  async function removeHouseholdDevice(deviceId: string) {
    if (!syncSettings || syncBusy || deviceId === syncSettings.deviceId) return
    const secret = window.prompt('Administrator passphrase required to revoke this device:')
    if (!secret) return
    if (!window.confirm('Revoke this device? It will no longer be able to synchronise.')) return
    setSyncBusy(true)
    try {
      const credentials = await unlockSyncCredentials(syncSettings, secret)
      if (!credentials.adminCredential) throw new Error('This device does not have administrator permissions.')
      await revokeRemoteDevice(syncSettings.baseUrl, syncSettings.householdId, credentials.adminCredential, deviceId)
      await refreshDevicesAfterRevocation()
      setSyncMessage('Device access revoked.')
    } catch (error) { setSyncMessage(error instanceof Error ? error.message : 'Could not revoke device.') }
    finally { setSyncBusy(false) }
  }

  async function refreshDevicesAfterRevocation() {
    if (!syncSettings) return
    const secret = window.prompt('Confirm administrator passphrase to refresh the device list:')
    if (!secret) return
    const credentials = await unlockSyncCredentials(syncSettings, secret)
    if (credentials.adminCredential) setRemoteDevices(await listRemoteDevices(syncSettings.baseUrl, syncSettings.householdId, credentials.adminCredential))
  }

  async function exportBackup() {
    if (!encryptionKey || backupBusy) return
    setBackupBusy(true)
    setBackupMessage('')
    try {
      const contents = await createEncryptedBackup(encryptionKey)
      const blob = new Blob([contents], { type: 'application/json' })
      const url = URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = url
      link.download = 'PeoHouseholdBudget-backup-' + today() + '.json'
      link.click()
      URL.revokeObjectURL(url)
      setBackupMessage('Encrypted backup exported. Store it somewhere private and separate from this phone.')
    } catch (error) {
      setBackupMessage(error instanceof Error ? error.message : 'Backup export failed.')
    } finally { setBackupBusy(false) }
  }

  async function importBackup(file: File | undefined) {
    if (!file || backupBusy) return
    const backupPassphrase = window.prompt('Enter the passphrase used when this backup was created:')
    if (!backupPassphrase) return
    setBackupBusy(true)
    setBackupMessage('')
    try {
      const restored = await restoreEncryptedBackup(await file.text(), backupPassphrase) as AppData
      const opened = await unlockLocalData(backupPassphrase)
      setData(stampChangedEntities({ ...EMPTY, entries: [], requests: [], categories: [] }, { ...EMPTY, ...restored }, restored.member))
      setEncryptionKey(opened.householdKey)
      setUnlocked(true)
      setBackupMessage('Backup restored and verified successfully.')
    } catch (error) {
      setBackupMessage(error instanceof Error ? error.message : 'Backup restore failed. Existing data was not replaced.')
    } finally { setBackupBusy(false) }
  }

  useEffect(() => {
    if (!ready || !unlocked) return
    const generated = generateRecurringEntries(data.recurringRules ?? [], data.entries, month)
    if (generated.length) updateData(prev => ({ ...prev, entries: [...prev.entries, ...generated] }))
  }, [ready, month, data.recurringRules, data.entries])

  const entries = useMemo(() => data.entries.filter(item => !item.voided && item.date.startsWith(month)), [data.entries, month])
  const income = entries.filter(x => x.type === 'income')
  const payments = entries.filter(x => x.type === 'payment')
  const expenses = entries.filter(x => x.type === 'expense')
  const openingBalance = getMonthOpeningBalance(month, data.entries, data.monthlyBalances ?? {}, data.startingBalance)
  const actual = openingBalance + income.filter(x => x.paid).reduce((s, x) => s + x.amount, 0)
    - payments.filter(x => x.paid).reduce((s, x) => s + x.amount, 0)
    - expenses.reduce((s, x) => s + x.amount, 0)
  const projected = openingBalance + income.reduce((s, x) => s + x.amount, 0)
    - payments.reduce((s, x) => s + x.amount, 0)
    - expenses.reduce((s, x) => s + x.amount, 0)
  const totalIncome = income.reduce((s, x) => s + x.amount, 0)
  const totalOutgoings = [...payments, ...expenses].reduce((s, x) => s + x.amount, 0)
  const pendingRequests = data.requests.filter(x => x.status === 'pending' || x.status === 'accepted')
  const categorySpending = data.categories.map(category => ({
    category,
    spent: expenses.filter(item => item.category === category).reduce((sum, item) => sum + item.amount, 0),
    limit: data.categoryBudgets?.[category] ?? 0
  })).filter(item => item.spent > 0 || item.limit > 0)
  const previousMonth = (() => {
    const [year, monthNumber] = month.split('-').map(Number)
    return new Date(Date.UTC(year, monthNumber - 2, 1)).toISOString().slice(0, 7)
  })()
  const previousEntries = data.entries.filter(item => !item.voided && item.date.startsWith(previousMonth))
  const previousIncome = previousEntries.filter(item => item.type === 'income').reduce((sum, item) => sum + item.amount, 0)
  const previousOutgoings = previousEntries.filter(item => item.type !== 'income').reduce((sum, item) => sum + item.amount, 0)


  function resetForm() {
    setFormTitle(''); setFormAmount(''); setFormDate(today()); setFormRecurring(false)
    setFormReminder(''); setFormAssigned(data.member); setShowForm(null)
    setEditingEntryId(null); setEditingRuleId(null)
  }
  function openEditEntry(item: Entry) {
    setEditingEntryId(item.id); setEditingRuleId(null); setShowForm(item.type)
    setFormTitle(item.title); setFormAmount(String(item.amount)); setFormCategory(item.category)
    setFormDate(item.date); setFormRecurring(false)
  }
  function openEditRule(rule: RecurringRule) {
    setEditingRuleId(rule.id); setEditingEntryId(null); setShowForm(null)
    setFormTitle(rule.title); setFormAmount(String(rule.amount)); setFormCategory(rule.category)
    const [year, monthNumber] = rule.startDate.slice(0, 7).split('-').map(Number)
    const lastDay = new Date(Date.UTC(year, monthNumber, 0)).getUTCDate()
    const day = Math.min(rule.dayOfMonth, lastDay)
    setFormDate(rule.startDate.slice(0, 7) + '-' + String(day).padStart(2, '0'))
  }
  function deleteEntry(id: string) {
    const item = data.entries.find(entry => entry.id === id)
    if (!item || !window.confirm('Remove this transaction from your budget? This action keeps an internal record so recurring entries are not recreated.')) return
    updateData(prev => ({ ...prev, entries: prev.entries.map(entry => entry.id === id ? { ...entry, voided: true } : entry) }))
  }
  function saveRecurringRule() {
    if (!editingRuleId || !formTitle.trim() || !Number.isFinite(Number(formAmount)) || Number(formAmount) <= 0) return
    const dayOfMonth = Number(formDate.slice(-2))
    const todayKey = today()
    updateData(prev => ({
      ...prev,
      recurringRules: (prev.recurringRules ?? []).map(rule => rule.id === editingRuleId ? { ...rule, title: formTitle.trim(), amount: Number(formAmount), category: formCategory, dayOfMonth } : rule),
      entries: prev.entries.map(entry => {
        if (entry.recurringRuleId !== editingRuleId || entry.paid || entry.voided || entry.date < todayKey) return entry
        const [year, monthNumber] = entry.recurrenceMonth!.split('-').map(Number)
        const lastDay = new Date(Date.UTC(year, monthNumber, 0)).getUTCDate()
        const day = Math.min(dayOfMonth, lastDay)
        return { ...entry, title: formTitle.trim(), amount: Number(formAmount), category: formCategory, date: entry.recurrenceMonth + '-' + String(day).padStart(2, '0') }
      })
    }))
    resetForm()
  }
  function addEntry() {
    if (!showForm || showForm === 'request' || !formTitle.trim() || !Number.isFinite(Number(formAmount)) || Number(formAmount) <= 0) return
    if (editingEntryId) {
      updateData(prev => ({ ...prev, entries: prev.entries.map(entry => entry.id === editingEntryId ? { ...entry, title: formTitle.trim(), amount: Number(formAmount), category: formCategory, date: formDate } : entry) }))
      resetForm()
      return
    }
    const duplicate = data.entries.find(entry => !entry.voided && entry.type === showForm && entry.title.trim().toLowerCase() === formTitle.trim().toLowerCase() && entry.amount === Number(formAmount) && entry.date === formDate)
    if (duplicate && !window.confirm('A transaction with the same type, description, amount and date already exists. Add another one anyway?')) return
    const rule: RecurringRule | null = formRecurring && (showForm === 'income' || showForm === 'payment') ? {
      id: newId(), type: showForm, title: formTitle.trim(), amount: Number(formAmount),
      category: formCategory, startDate: formDate, dayOfMonth: Number(formDate.slice(-2)),
      active: true, createdBy: data.member
    } : null
    const item: Entry = {
      id: newId(), type: showForm, title: formTitle.trim(), amount: Number(formAmount),
      category: formCategory, date: formDate, paid: false,
      recurring: !!rule, createdBy: data.member,
      ...(rule ? { recurringRuleId: rule.id, recurrenceMonth: formDate.slice(0, 7) } : {})
    }
    updateData(prev => ({
      ...prev,
      entries: [item, ...prev.entries],
      recurringRules: rule ? [...(prev.recurringRules ?? []), rule] : (prev.recurringRules ?? [])
    }))
    resetForm()
  }
  function addRequest() {
    if (!formTitle.trim() || !formReminder) return
    const item: HouseholdRequest = {
      id: newId(), title: formTitle.trim(), assignedTo: formAssigned, reminderAt: formReminder,
      status: 'pending', createdBy: data.member, createdAt: new Date().toISOString()
    }
    updateData(prev => ({ ...prev, requests: [item, ...prev.requests] }))
    resetForm()
  }
  function stopRecurringRule(id: string) {
    updateData(prev => ({ ...prev, recurringRules: (prev.recurringRules ?? []).map(rule => rule.id === id ? { ...rule, active: false } : rule) }))
  }
  function togglePaid(id: string) {
    updateData(prev => ({ ...prev, entries: prev.entries.map(x => x.id === id ? { ...x, paid: !x.paid } : x) }))
  }
  function updateRequest(id: string, status: HouseholdRequest['status']) {
    updateData(prev => ({ ...prev, requests: prev.requests.map(x => x.id === id ? { ...x, status } : x) }))
  }
  function addCustomCategory() {
    const name = newCategory.trim()
    if (name && !data.categories.includes(name)) updateData(prev => ({ ...prev, categories: [...prev.categories, name] }))
    setNewCategory('')
  }
  const nav = [
    { label: 'Overview', icon: House }, { label: 'Transactions', icon: Receipt },
    { label: 'Requests', icon: ListChecks }, { label: 'Goals & debt', icon: Target },
    { label: 'Reports', icon: TrendingUp }, { label: 'Settings', icon: Settings2 }
  ]
  if (!ready) return <main className="loading"><div className="brand-mark">P</div><p>Opening your household budget…</p></main>
  if (!unlocked) return <main className="loading"><section className="settings-card" style={{ width: 'min(92vw, 440px)', textAlign: 'left' }}>
    <div className="brand"><div className="brand-mark">P</div><div><strong>PeoHousehold</strong><span>PRIVATE HOUSEHOLD FINANCES</span></div></div>
    <h2>{vaultStatus === 'locked' ? 'Unlock your budget' : 'Protect this device'}</h2>
    <p>{vaultStatus === 'legacy' ? 'Your existing budget will be encrypted on this device before it is opened. The migration keeps your current records.' : vaultStatus === 'new' ? 'Create a private passphrase to encrypt your household budget on this device.' : 'Your financial records are encrypted at rest. Enter your passphrase to unlock them.'}</p>
    <form onSubmit={event => { event.preventDefault(); void openProtectedBudget() }}>
      <label className="field-label">Passphrase<input type="password" autoComplete="current-password" minLength={12} required value={passphrase} onChange={event => setPassphrase(event.target.value)} placeholder="At least 12 characters"/></label>
      {vaultStatus !== 'locked' && <label className="field-label">Confirm passphrase<input type="password" autoComplete="new-password" minLength={12} required value={passphraseConfirm} onChange={event => setPassphraseConfirm(event.target.value)} placeholder="Enter it again"/></label>}
      {vaultError && <div className="notice warning">{vaultError}</div>}
      <button type="submit" className="primary-button" style={{ width: '100%' }}>{vaultStatus === 'locked' ? 'Unlock budget' : 'Encrypt and continue'}</button>
    </form>
    <p className="muted small">Important: this passphrase cannot be reset by the app. If it is lost and no recovery copy exists, the encrypted data cannot be recovered.</p>
  </section></main>

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="brand"><div className="brand-mark">P</div><div><strong>PeoHousehold</strong><span>FAMILY FINANCES</span></div></div>
        <div className="household-chip"><span className="status-dot" /> Household space <ChevronDown size={15}/></div>
        <nav>{nav.map(item => <button key={item.label} className={tab === item.label ? 'nav-item active' : 'nav-item'} onClick={() => setTab(item.label)}><item.icon size={18}/>{item.label}{item.label === 'Requests' && pendingRequests.length > 0 && <span className="nav-count">{pendingRequests.length}</span>}</button>)}</nav>
        <div className="sidebar-bottom"><div className="sync-note"><span className="status-dot amber" /> Saved on this device</div><div className="profile"><div className="avatar">{data.member[0]}</div><div><strong>{data.member}</strong><span>Household member</span></div><button className="icon-button" onClick={() => setTab('Settings')} aria-label="Profile settings"><Settings2 size={17}/></button></div></div>
      </aside>

      <main className="main-content">
        <header className="topbar">
          <div><div className="eyebrow">YOUR HOUSEHOLD</div><h1>{tab === 'Overview' ? 'Good day, ' + data.member : tab}</h1></div>
          <div className="top-actions"><label className="member-select"><span>Viewing as</span><select value={data.member} onChange={e => updateData(p => ({ ...p, member: e.target.value }))}><option>Juan</option><option>Tracey</option></select></label><button className="icon-button notification-button" onClick={() => setTab('Requests')} aria-label="View requests"><Bell size={19}/>{pendingRequests.length > 0 && <i/>}</button></div>
        </header>

        {saveError && <div className="notice warning">{saveError}</div>}
        {tab === 'Overview' && <>
          <div className="welcome-row"><div><p className="muted">Here's where your household stands.</p><div className="month-picker"><CalendarDays size={16}/><input type="month" value={month} onChange={e => setMonth(e.target.value)}/></div></div><button className="primary-button" onClick={() => setShowForm('expense')}><Plus size={17}/> Add expense</button></div>
          <section className="balance-grid">
            <article className="balance-card primary-balance"><div className="card-label"><span>ACTUAL AVAILABLE</span><Wallet size={18}/></div><div className="balance-value">{money(actual)}</div><div className="balance-foot"><span className="live-dot"/> Based on received income and completed outgoings</div><div className="balance-watermark"><Wallet size={104}/></div></article>
            <article className="balance-card projected-card"><div className="card-label"><span>PROJECTED MONTH-END</span><TrendingUp size={18}/></div><div className="balance-value">{money(projected)}</div><div className="balance-foot">If all expected income and payments happen</div><div className="projection-pill">{projected >= actual ? '+' : ''}{money(projected - actual)} expected movement</div></article>
          </section>
          <section className="stat-grid">
            <div className="stat-card"><div className="stat-icon income-icon"><ArrowDownLeft size={18}/></div><div><span>Monthly income</span><strong>{money(totalIncome)}</strong><small>{income.filter(x => x.paid).length} of {income.length} received</small></div></div>
            <div className="stat-card"><div className="stat-icon payment-icon"><ArrowUpRight size={18}/></div><div><span>Payments & expenses</span><strong>{money(totalOutgoings)}</strong><small>{payments.filter(x => !x.paid).length} payments outstanding</small></div></div>
            <div className="stat-card"><div className="stat-icon request-icon"><ShoppingBag size={18}/></div><div><span>Open requests</span><strong>{pendingRequests.length}</strong><small>Household reminders</small></div></div>
          </section>
          <div className="section-heading"><div><h2>Monthly activity</h2><p>Income and outgoings for {new Date(month + '-02').toLocaleDateString('en-ZA', { month: 'long', year: 'numeric' })}</p></div><button className="text-button" onClick={() => setTab('Transactions')}>View transactions <ArrowUpRight size={15}/></button></div>
          <div className="activity-card">
            <div className="activity-row"><div className="activity-symbol income-icon"><ArrowDownLeft size={18}/></div><div className="activity-info"><strong>Income expected</strong><span>{income.length} entries</span></div><strong className="amount-positive">+{money(totalIncome)}</strong></div>
            <div className="activity-row"><div className="activity-symbol payment-icon"><Receipt size={18}/></div><div className="activity-info"><strong>Payments due</strong><span>{payments.length} entries · {payments.filter(x => !x.paid).length} unpaid</span></div><strong>-{money(payments.reduce((s,x)=>s+x.amount,0))}</strong></div>
            <div className="activity-row"><div className="activity-symbol expense-icon"><CreditCard size={18}/></div><div className="activity-info"><strong>Everyday spending</strong><span>{expenses.length} recorded expenses</span></div><strong>-{money(expenses.reduce((s,x)=>s+x.amount,0))}</strong></div>
            {entries.length === 0 && <div className="empty-state"><div className="empty-icon"><Activity size={22}/></div><strong>Your month starts here</strong><span>Add your income and expected payments to see your household position.</span><button className="secondary-button" onClick={() => setTab('Transactions')}>Add your first transaction</button></div>}
          </div>
          {pendingRequests.length > 0 && <><div className="section-heading"><div><h2>Household requests</h2><p>Things to remember for each other</p></div><button className="text-button" onClick={() => setTab('Requests')}>See all <ArrowUpRight size={15}/></button></div><div className="request-preview">{pendingRequests.slice(0,3).map(r => <div className="request-line" key={r.id}><div className="request-check"><Clock3 size={17}/></div><div><strong>{r.title}</strong><span>For {r.assignedTo} · {new Date(r.reminderAt).toLocaleString('en-ZA')}</span></div><span className="pending-tag">Pending</span></div>)}</div></>}
        </>}

        {tab === 'Transactions' && <><div className="page-intro"><p className="muted">Track every rand coming into and leaving your household.</p><div className="action-group"><button className="secondary-button" onClick={() => setShowForm('income')}><Plus size={16}/> Income</button><button className="secondary-button" onClick={() => setShowForm('payment')}><Plus size={16}/> Payment</button><button className="primary-button" onClick={() => setShowForm('expense')}><Plus size={16}/> Expense</button></div></div><div className="filter-row"><label className="month-picker"><CalendarDays size={16}/><input type="month" value={month} onChange={e => setMonth(e.target.value)}/></label><span className="muted small">{entries.length} transactions</span></div><div className="transaction-list">{entries.length ? entries.slice().sort((a,b)=>b.date.localeCompare(a.date)).map(item => <div className="transaction-row" key={item.id}><div className={'transaction-icon ' + item.type}>{item.type === 'income' ? <ArrowDownLeft size={18}/> : item.type === 'payment' ? <Receipt size={18}/> : <CreditCard size={18}/>}</div><div className="transaction-details"><strong>{item.title}</strong><span>{item.category} · {new Date(item.date + 'T12:00:00').toLocaleDateString('en-ZA')} · Added by {item.createdBy}{item.recurring ? ' · Recurring' : ''}</span></div><div className="transaction-end"><strong className={item.type === 'income' ? 'amount-positive' : ''}>{item.type === 'income' ? '+' : '−'}{money(item.amount)}</strong>{item.type !== 'expense' && <button className={item.paid ? 'paid-toggle checked' : 'paid-toggle'} onClick={() => togglePaid(item.id)}>{item.paid ? <><Check size={13}/> {item.type === 'income' ? 'Received' : 'Paid'}</> : 'Mark ' + (item.type === 'income' ? 'received' : 'paid')}</button>}<div className="transaction-actions"><button className="text-button" onClick={() => openEditEntry(item)}>Edit</button><button className="text-button danger-text" onClick={() => deleteEntry(item.id)}>Remove</button></div></div></div>) : <div className="empty-state"><div className="empty-icon"><Receipt size={22}/></div><strong>No transactions this month</strong><span>Start with your monthly salary, then add bills and everyday expenses.</span></div>}</div><div className="section-heading"><div><h2>Recurring monthly</h2><p>Active rules automatically add an expected entry when you view a later month.</p></div></div><div className="transaction-list">{(data.recurringRules ?? []).filter(rule => rule.active).length ? (data.recurringRules ?? []).filter(rule => rule.active).map(rule => <div className="transaction-row" key={rule.id}><div className="transaction-icon payment"><Repeat2 size={18}/></div><div className="transaction-details"><strong>{rule.title}</strong><span>{rule.type === 'income' ? 'Income' : 'Payment'} · {money(rule.amount)} · Day {rule.dayOfMonth} monthly · Started {rule.startDate}</span></div><div className="transaction-actions"><button className="text-button" onClick={() => openEditRule(rule)}>Edit</button><button className="secondary-button" onClick={() => stopRecurringRule(rule.id)}>Stop</button></div></div>) : <div className="empty-state"><strong>No active recurring rules</strong><span>Choose “Recurring monthly” when adding an income or payment to automate future entries.</span></div>}</div></>}

        {tab === 'Requests' && <><div className="page-intro"><p className="muted">Ask each other to pick something up, handle an errand or remember a task.</p><button className="primary-button" onClick={() => setShowForm('request')}><Plus size={17}/> New request</button></div><div className="request-list">{data.requests.length ? data.requests.map(r => <article className="request-card" key={r.id}><div className="request-card-icon"><ShoppingBag size={20}/></div><div className="request-card-main"><strong>{r.title}</strong><span>Assigned to {r.assignedTo} · Requested by {r.createdBy}</span><small><Bell size={13}/> Reminder: {new Date(r.reminderAt).toLocaleString('en-ZA')}</small></div><div className="request-controls"><span className={'status-tag ' + r.status}>{r.status}</span>{r.status !== 'completed' && r.status !== 'cancelled' && <button className="complete-button" onClick={() => updateRequest(r.id, 'completed')}><CheckCircle2 size={15}/> Complete</button>}</div></article>) : <div className="empty-state"><div className="empty-icon"><ListChecks size={22}/></div><strong>No household requests yet</strong><span>Send each other reminders for shopping, errands and little things that make home run smoothly.</span><button className="primary-button" onClick={() => setShowForm('request')}><Plus size={16}/> Create first request</button></div>}</div><div className="notice info"><Bell size={17}/><span>Reminder times are saved with each request. Automatic background push delivery will be enabled in a later milestone after the secure sync service is in place.</span></div></>}

        {tab === 'Goals & debt' && <GoalsDebt
          goals={data.savingsGoals ?? []}
          debts={data.debts ?? []}
          member={data.member}
          onAddGoal={goal => updateData(prev => ({ ...prev, savingsGoals: [...(prev.savingsGoals ?? []), goal] }))}
          onAddDebt={debt => updateData(prev => ({ ...prev, debts: [...(prev.debts ?? []), debt] }))}
          onUpdateGoal={(id, savedAmount) => updateData(prev => ({ ...prev, savingsGoals: (prev.savingsGoals ?? []).map(goal => goal.id === id ? { ...goal, savedAmount } : goal) }))}
          onUpdateDebt={(id, balance) => updateData(prev => ({ ...prev, debts: (prev.debts ?? []).map(debt => debt.id === id ? { ...debt, balance } : debt) }))}
        />}
        {tab === 'Reports' && <><div className="section-heading"><div><h2>Monthly comparison</h2><p>{new Date(month + '-02').toLocaleDateString('en-ZA', { month: 'long', year: 'numeric' })} compared with {new Date(previousMonth + '-02').toLocaleDateString('en-ZA', { month: 'long', year: 'numeric' })}</p></div><label className="month-picker"><CalendarDays size={16}/><input type="month" value={month} onChange={e=>setMonth(e.target.value)}/></label></div><section className="stat-grid"><div className="stat-card"><div><span>Income this month</span><strong>{money(totalIncome)}</strong><small>Previous: {money(previousIncome)}</small></div></div><div className="stat-card"><div><span>Outgoings this month</span><strong>{money(totalOutgoings)}</strong><small>Previous: {money(previousOutgoings)}</small></div></div><div className="stat-card"><div><span>Net cashflow</span><strong>{money(totalIncome-totalOutgoings)}</strong><small>Previous: {money(previousIncome-previousOutgoings)}</small></div></div></section><div className="section-heading"><div><h2>Spending by category</h2><p>Recorded expenses for the selected month, compared with each category's limit.</p></div></div><div className="transaction-list">{categorySpending.length ? categorySpending.map(item=><div className="transaction-row" key={item.category}><div className="transaction-details"><strong>{item.category}</strong><span>{item.limit > 0 ? (item.spent/item.limit*100).toFixed(0)+'% of '+money(item.limit)+' limit' : 'No monthly limit set'}</span></div><div className="transaction-end"><strong>{money(item.spent)}</strong>{item.limit > 0 && <span className={item.spent>item.limit?'status-tag cancelled':'status-tag completed'}>{item.spent>item.limit?'Over limit':'Within limit'}</span>}</div></div>) : <div className="empty-state"><strong>No spending recorded yet</strong><span>Expenses will appear here as you add them.</span></div>}</div></>}
        {tab === 'Settings' && <div className="settings-layout"><section className="settings-card"><div className="settings-title"><div><h2>Household settings</h2><p>Personalise this device's local workspace.</p></div><Settings2 size={20}/></div><label className="field-label">Your name on this device<select value={data.member} onChange={e => updateData(p=>({...p,member:e.target.value}))}><option>Juan</option><option>Tracey</option></select></label><label className="field-label">Opening balance for {new Date(month + '-02').toLocaleDateString('en-ZA', { month: 'long', year: 'numeric' })}<input type="number" step="0.01" value={data.monthlyBalances?.[month] ?? openingBalance} placeholder="0.00" onChange={e=>updateData(p=>({...p,monthlyBalances:{...(p.monthlyBalances ?? {}),[month]:Number(e.target.value)}}))}/><small>Set the cash available at the start of this month. If left unchanged, the app carries forward the previous month's actual closing balance.</small></label><div className="category-heading"><div><strong>Transaction categories</strong><span>Customise the categories available when adding entries.</span></div></div><div className="category-chips">{data.categories.map(c=><span key={c}>{c}</span>)}</div><div className="category-heading"><div><strong>Monthly category limits</strong><span>Set a spending ceiling for categories where you want an alert.</span></div></div><div className="budget-settings">{data.categories.map(category=><label className="field-label budget-field" key={category}>{category}<input aria-label={category + ' monthly limit'} type="number" min="0" step="0.01" placeholder="No limit" value={data.categoryBudgets?.[category] ?? ''} onChange={e=>updateData(p=>({...p,categoryBudgets:{...(p.categoryBudgets ?? {}),[category]:e.target.value===''?0:Number(e.target.value)}}))}/></label>)}</div><div className="inline-add"><input value={newCategory} onChange={e=>setNewCategory(e.target.value)} placeholder="New category"/><button className="secondary-button" onClick={addCustomCategory}><Plus size={15}/> Add</button></div></section><section className="settings-card privacy-card"><div className="privacy-symbol"><Activity size={20}/></div><h3>Local-first preview</h3><p>This version saves data in this browser on this phone. It does not yet share data with Tracey's device or encrypt records for cloud sync.</p><div className="privacy-line"><CheckCircle2 size={16}/> No paid database</div><div className="privacy-line"><CheckCircle2 size={16}/> Offline data storage</div><div className="category-heading"><div><strong>Shared household sync</strong><span>Connect this budget to another device using encrypted cloud snapshots.</span></div></div>{syncSettings ? <><div className="privacy-line"><CheckCircle2 size={16}/> Household connected · ID {syncSettings.householdId.slice(0,8)}…</div><div className="inline-add"><button className="secondary-button" disabled={syncBusy} onClick={runHouseholdSync}>{syncBusy ? 'Working…' : 'Sync now'}</button><button className="secondary-button" disabled={syncBusy} onClick={makeHouseholdInvite}>Invite another device</button><button className="secondary-button" disabled={syncBusy} onClick={refreshDevices}>Manage devices</button></div>{inviteUrl && <label className="field-label">Private invitation link<textarea readOnly rows={3} value={inviteUrl}/><button type="button" className="secondary-button" onClick={()=>{void navigator.clipboard.writeText(inviteUrl);setSyncMessage('Invitation link copied.')}}>Copy invitation link</button></label>}{remoteDevices.map(device=><div className="transaction-row" key={device.device_id}><div className="transaction-details"><strong>{device.device_id===syncSettings.deviceId?'This device':device.device_id.slice(0,8)+'…'}</strong><span>{device.status}</span></div>{device.status==='active' && device.device_id!==syncSettings.deviceId && <button className="secondary-button" disabled={syncBusy} onClick={()=>removeHouseholdDevice(device.device_id)}>Revoke</button>}</div>)}</> : <><p>Not connected to a shared household yet.</p><div className="inline-add"><button className="secondary-button" disabled={syncBusy} onClick={setupSharedHousehold}>Create shared household</button><button className="secondary-button" disabled={syncBusy} onClick={acceptHouseholdInvite}>Accept invitation</button></div></>}{syncMessage && <p className="privacy-line">{syncMessage}</p>}<small>Budget contents are encrypted on this device before upload. The sync service stores encrypted snapshots and limited device metadata. Both phones must be online and sync manually in this milestone.</small><div className="category-heading"><div><strong>Change passphrase</strong><span>Rotate the passphrase protecting this device’s encryption key.</span></div></div><label className="field-label">Current passphrase<input type="password" autoComplete="current-password" value={currentPassphrase} onChange={e=>setCurrentPassphrase(e.target.value)} /></label><label className="field-label">New passphrase<input type="password" autoComplete="new-password" minLength={12} value={newPassphrase} onChange={e=>setNewPassphrase(e.target.value)} /></label><label className="field-label">Confirm new passphrase<input type="password" autoComplete="new-password" minLength={12} value={confirmNewPassphrase} onChange={e=>setConfirmNewPassphrase(e.target.value)} /></label><button className="secondary-button" disabled={backupBusy || !currentPassphrase || !newPassphrase || !confirmNewPassphrase} onClick={updatePassphrase}>Change passphrase</button><div className="category-heading"><div><strong>Encrypted backup</strong><span>Export a protected copy or restore one from another device.</span></div></div><div className="inline-add"><button className="secondary-button" disabled={backupBusy} onClick={exportBackup}>{backupBusy ? 'Working…' : 'Export backup'}</button><label className="secondary-button">Restore backup<input type="file" accept="application/json,.json" disabled={backupBusy} onChange={e => { void importBackup(e.target.files?.[0]); e.currentTarget.value = '' }} style={{ display: 'none' }}/></label></div>{backupMessage && <p className="privacy-line">{backupMessage}</p>}<small>Backups contain encrypted records and a passphrase-protected key. Keep the passphrase safe; without it, the backup cannot be restored.</small><button className="secondary-button" onClick={() => { setEncryptionKey(''); setUnlocked(false); setData(EMPTY); setSaveError('') }}>Lock this budget</button><div className="privacy-line"><CheckCircle2 size={16}/> Local records encrypted at rest on this device</div><div className="privacy-line"><CheckCircle2 size={16}/> Encrypted household sync and device pairing foundation</div><div className="privacy-line pending"><Clock3 size={16}/> Scheduled push notifications — upcoming</div></section></div>}
      </main>

      {showForm && <div className="modal-backdrop" onMouseDown={e => { if (e.target === e.currentTarget) resetForm() }}><section className="modal"><div className="modal-header"><div><span className="eyebrow">HOUSEHOLD TRANSACTION</span><h2>{showForm === 'request' ? 'Create a request' : editingEntryId ? 'Edit transaction' : 'Add ' + showForm}</h2></div><button className="icon-button" onClick={resetForm}><X size={20}/></button></div>
        <form onSubmit={e=>{e.preventDefault(); showForm === 'request' ? addRequest() : addEntry()}}>
          <label className="field-label">{showForm === 'request' ? 'What needs to be done?' : 'Description'}<input autoFocus required value={formTitle} onChange={e=>setFormTitle(e.target.value)} placeholder={showForm === 'request' ? 'e.g. Pick up bread' : showForm === 'income' ? 'e.g. Monthly salary' : showForm === 'payment' ? 'e.g. Electricity' : 'e.g. Grocery shopping'}/></label>
          {showForm === 'request' ? <><label className="field-label">Assign to<select value={formAssigned} onChange={e=>setFormAssigned(e.target.value)}><option>Juan</option><option>Tracey</option></select></label><label className="field-label">Reminder date & time<input type="datetime-local" required value={formReminder} onChange={e=>setFormReminder(e.target.value)}/></label><div className="notice info compact"><Bell size={15}/> This reminder will be saved now. Push delivery will be added after sync infrastructure is ready.</div></> : <><label className="field-label">Amount (ZAR)<div className="amount-input"><span>R</span><input type="number" min="0.01" step="0.01" required value={formAmount} onChange={e=>setFormAmount(e.target.value)} placeholder="0.00"/></div></label><label className="field-label">Category<select value={formCategory} onChange={e=>setFormCategory(e.target.value)}>{data.categories.map(c=><option key={c}>{c}</option>)}</select></label><label className="field-label">Date<input type="date" required value={formDate} onChange={e=>setFormDate(e.target.value)}/></label>{showForm !== 'expense' && <label className="check-field"><input type="checkbox" checked={formRecurring} onChange={e=>setFormRecurring(e.target.checked)}/><span><Repeat2 size={15}/> Recurring monthly</span></label>}</>}
          <div className="modal-actions"><button type="button" className="secondary-button" onClick={resetForm}>Cancel</button><button type="submit" className="primary-button"><Plus size={16}/> {showForm === 'request' ? 'Create request' : editingEntryId ? 'Save changes' : 'Save ' + showForm}</button></div>
        </form>
      </section></div>}
      {editingRuleId && <div className="modal-backdrop" onMouseDown={e => { if (e.target === e.currentTarget) resetForm() }}><section className="modal"><div className="modal-header"><div><span className="eyebrow">RECURRING TRANSACTION</span><h2>Edit monthly rule</h2></div><button className="icon-button" onClick={resetForm} aria-label="Close"><X size={20}/></button></div><form onSubmit={e => { e.preventDefault(); saveRecurringRule() }}><label className="field-label">Description<input required value={formTitle} onChange={e => setFormTitle(e.target.value)}/></label><label className="field-label">Amount (ZAR)<input required type="number" min="0.01" step="0.01" value={formAmount} onChange={e => setFormAmount(e.target.value)}/></label><label className="field-label">Category<select value={formCategory} onChange={e => setFormCategory(e.target.value)}>{data.categories.map(c => <option key={c}>{c}</option>)}</select></label><label className="field-label">Monthly due day<input required type="date" value={formDate} onChange={e => setFormDate(e.target.value)}/><small>Only future unpaid occurrences are updated. Paid entries and past records remain unchanged.</small></label><div className="modal-actions"><button type="button" className="secondary-button" onClick={resetForm}>Cancel</button><button type="submit" className="primary-button">Save rule</button></div></form></section></div>}
      <nav className="mobile-nav">{nav.slice(0,5).map(item=><button key={item.label} className={tab===item.label?'selected':''} onClick={()=>setTab(item.label)}><item.icon size={19}/><span>{item.label === 'Overview' ? 'Home' : item.label === 'Transactions' ? 'Activity' : item.label === 'Requests' ? 'Requests' : item.label === 'Goals & debt' ? 'Goals' : 'Reports'}</span></button>)}</nav>
    </div>
  )
}
