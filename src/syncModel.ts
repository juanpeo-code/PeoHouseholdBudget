import { mergeSyncRecords, type SyncRecord, type SyncConflict } from './sync'

type Identified = { id: string }
export type SyncableData = {
  entries: Identified[]
  requests: Identified[]
  savingsGoals?: Identified[]
  debts?: Identified[]
  recurringRules?: Identified[]
  categories: string[]
  startingBalance: number
  monthlyBalances?: Record<string, number>
  categoryBudgets?: Record<string, number>
  syncRecords?: Record<string, SyncRecord<unknown>>
  member: string
}

const COLLECTIONS = ['entries', 'requests', 'savingsGoals', 'debts', 'recurringRules'] as const
function stable(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value) ?? 'undefined'
  if (Array.isArray(value)) return '[' + value.map(stable).join(',') + ']'
  const object = value as Record<string, unknown>
  return '{' + Object.keys(object).sort().map(key => JSON.stringify(key) + ':' + stable(object[key])).join(',') + '}'
}

function recordKey(collection: string, id: string): string {
  return collection + ':' + id
}

/**
 * Stamp only shared data that actually changed. The selected member is a
 * device-local preference and is deliberately excluded from replication.
 * Removed entities receive tombstones so a later merge cannot resurrect them.
 */
export function stampChangedEntities<T extends SyncableData>(
  previous: T,
  next: T,
  actor: string,
  updatedAt = new Date().toISOString()
): T {
  const records: Record<string, SyncRecord<unknown>> = { ...(previous.syncRecords ?? {}), ...(next.syncRecords ?? {}) }

  for (const collection of COLLECTIONS) {
    const before = (previous[collection] ?? []) as Identified[]
    const after = (next[collection] ?? []) as Identified[]
    const beforeById = new Map(before.map(item => [item.id, item]))
    const afterById = new Map(after.map(item => [item.id, item]))

    for (const item of after) {
      const old = beforeById.get(item.id)
      if (!old || stable(old) !== stable(item)) {
        records[recordKey(collection, item.id)] = { id: recordKey(collection, item.id), updatedAt, updatedBy: actor, value: item }
      }
    }
    for (const item of before) {
      if (!afterById.has(item.id)) {
        records[recordKey(collection, item.id)] = {
          id: recordKey(collection, item.id), updatedAt, updatedBy: actor, deletedAt: updatedAt, value: item
        }
      }
    }
  }

  const beforeCategories = new Set(previous.categories)
  const afterCategories = new Set(next.categories)
  for (const category of afterCategories) {
    if (!beforeCategories.has(category)) {
      records[recordKey('categories', category)] = { id: recordKey('categories', category), updatedAt, updatedBy: actor, value: category }
    }
  }
  for (const category of beforeCategories) {
    if (!afterCategories.has(category)) {
      records[recordKey('categories', category)] = { id: recordKey('categories', category), updatedAt, updatedBy: actor, deletedAt: updatedAt, value: category }
    }
  }

  const scalarChanges: Array<[string, unknown, unknown]> = [
    ['settings:startingBalance', previous.startingBalance, next.startingBalance]
  ]
  const beforeMonthly = previous.monthlyBalances ?? {}
  const afterMonthly = next.monthlyBalances ?? {}
  for (const key of new Set([...Object.keys(beforeMonthly), ...Object.keys(afterMonthly)])) {
    scalarChanges.push(['monthlyBalances:' + key, beforeMonthly[key], afterMonthly[key]])
  }
  const beforeBudgets = previous.categoryBudgets ?? {}
  const afterBudgets = next.categoryBudgets ?? {}
  for (const key of new Set([...Object.keys(beforeBudgets), ...Object.keys(afterBudgets)])) {
    scalarChanges.push(['categoryBudgets:' + key, beforeBudgets[key], afterBudgets[key]])
  }
  for (const [id, before, after] of scalarChanges) {
    if (stable(before) !== stable(after)) {
      records[id] = { id, updatedAt, updatedBy: actor, value: after ?? null, ...(after === undefined ? { deletedAt: updatedAt } : {}) }
    }
  }

  return { ...next, syncRecords: records }
}

export type SharedHouseholdSnapshot<T extends SyncableData = SyncableData> = Omit<T, 'member' | 'syncRecords'> & {
  syncRecords: Record<string, SyncRecord<unknown>>
}

/** Strip device-only state before encryption or transmission. */
export function toSharedHouseholdSnapshot<T extends SyncableData>(data: T): SharedHouseholdSnapshot<T> {
  const syncRecords = data.syncRecords ?? {}
  const shared = { ...data } as Record<string, unknown>
  delete shared.member
  delete shared.syncRecords
  return { ...shared, syncRecords } as SharedHouseholdSnapshot<T>
}

/** Restore shared data without overwriting the receiving device's selected member. */
export function applySharedHouseholdSnapshot<T extends SyncableData>(local: T, snapshot: SharedHouseholdSnapshot<T>): T {
  return { ...local, ...snapshot, member: local.member, syncRecords: snapshot.syncRecords } as T
}


export type SyncRecordMerge = {
  records: Record<string, SyncRecord<unknown>>
  conflicts: SyncConflict<unknown>[]
}

/** Merge namespaced entity records without collisions between collections. */
export function mergeSyncRecordMaps(
  local: Record<string, SyncRecord<unknown>>,
  remote: Record<string, SyncRecord<unknown>>
): SyncRecordMerge {
  const merged = mergeSyncRecords(Object.values(local), Object.values(remote))
  return {
    records: Object.fromEntries(merged.records.map(record => [record.id, record])),
    conflicts: merged.conflicts
  }
}

/**
 * Merge two household datasets using the per-field/entity record log as the
 * authority. Unchanged device-local state is retained from the local copy.
 */
export function mergeHouseholdData<T extends SyncableData>(
  local: T,
  remote: SharedHouseholdSnapshot<T>
): { data: T; conflicts: SyncConflict<unknown>[] } {
  const merged = mergeSyncRecordMaps(local.syncRecords ?? {}, remote.syncRecords ?? {})
  const data = { ...local, syncRecords: merged.records } as T & Record<string, unknown>

  for (const collection of COLLECTIONS) {
    const prefix = collection + ':'
    const values = Object.values(merged.records)
      .filter(record => record.id.startsWith(prefix) && !record.deletedAt)
      .map(record => record.value as Identified)
    const localOrder = new Map(((local[collection] ?? []) as Identified[]).map((item, index) => [item.id, index]))
    const remoteOrder = new Map((((remote as unknown as Record<string, unknown>)[collection] as Identified[] | undefined) ?? []).map((item, index) => [item.id, index]))
    values.sort((a, b) => {
      const aOrder = localOrder.get(a.id) ?? ((remoteOrder.get(a.id) ?? Number.MAX_SAFE_INTEGER) + 1_000_000)
      const bOrder = localOrder.get(b.id) ?? ((remoteOrder.get(b.id) ?? Number.MAX_SAFE_INTEGER) + 1_000_000)
      return aOrder - bOrder || a.id.localeCompare(b.id)
    })
    ;(data as Record<string, unknown>)[collection] = values
  }

  const categoryRecords = Object.values(merged.records).filter(record => record.id.startsWith('categories:'))
  if (categoryRecords.length) {
    const categoryValues = categoryRecords.filter(record => !record.deletedAt).map(record => String(record.value))
    const localCategoryOrder = new Map(local.categories.map((value, index) => [value, index]))
    const remoteCategoryOrder = new Map((((remote as Record<string, unknown>).categories as string[] | undefined) ?? []).map((value, index) => [value, index]))
    data.categories = categoryValues.sort((a, b) => (localCategoryOrder.get(a) ?? ((remoteCategoryOrder.get(a) ?? Number.MAX_SAFE_INTEGER) + 1_000_000)) - (localCategoryOrder.get(b) ?? ((remoteCategoryOrder.get(b) ?? Number.MAX_SAFE_INTEGER) + 1_000_000)) || a.localeCompare(b))
  }

  const startingBalance = merged.records['settings:startingBalance']
  if (startingBalance && !startingBalance.deletedAt && typeof startingBalance.value === 'number') {
    data.startingBalance = startingBalance.value
  }

  const monthlyBalances: Record<string, number> = { ...(local.monthlyBalances ?? {}) }
  const categoryBudgets: Record<string, number> = { ...(local.categoryBudgets ?? {}) }
  for (const record of Object.values(merged.records)) {
    if (record.id.startsWith('monthlyBalances:')) {
      const key = record.id.slice('monthlyBalances:'.length)
      if (record.deletedAt || record.value === null) delete monthlyBalances[key]
      else if (typeof record.value === 'number') monthlyBalances[key] = record.value
    }
    if (record.id.startsWith('categoryBudgets:')) {
      const key = record.id.slice('categoryBudgets:'.length)
      if (record.deletedAt || record.value === null) delete categoryBudgets[key]
      else if (typeof record.value === 'number') categoryBudgets[key] = record.value
    }
  }
  data.monthlyBalances = monthlyBalances
  data.categoryBudgets = categoryBudgets

  return { data, conflicts: merged.conflicts }
}
