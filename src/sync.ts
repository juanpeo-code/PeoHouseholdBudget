export type SyncRecord<T> = {
  id: string
  updatedAt: string
  updatedBy: string
  deletedAt?: string
  value: T
}

export type SyncConflict<T> = {
  id: string
  local: SyncRecord<T>
  remote: SyncRecord<T>
  selected: 'local' | 'remote'
}

export type MergeResult<T> = {
  records: SyncRecord<T>[]
  conflicts: SyncConflict<T>[]
}

function stableValue(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value)
  if (Array.isArray(value)) return '[' + value.map(stableValue).join(',') + ']'
  const record = value as Record<string, unknown>
  return '{' + Object.keys(record).sort().map(key => JSON.stringify(key) + ':' + stableValue(record[key])).join(',') + '}'
}

function compareRecords<T>(local: SyncRecord<T>, remote: SyncRecord<T>): number {
  const timeDifference = Date.parse(local.updatedAt) - Date.parse(remote.updatedAt)
  if (Number.isFinite(timeDifference) && timeDifference !== 0) return timeDifference
  const actorDifference = local.updatedBy.localeCompare(remote.updatedBy)
  if (actorDifference !== 0) return actorDifference
  return stableValue(local).localeCompare(stableValue(remote))
}

/**
 * Merge entity records by stable ID. Deletions are represented by tombstones,
 * so an older copy cannot resurrect a record deleted on another device.
 * Equal-time divergent edits are reported instead of being silently hidden.
 */
export function mergeSyncRecords<T>(
  localRecords: SyncRecord<T>[],
  remoteRecords: SyncRecord<T>[]
): MergeResult<T> {
  const merged = new Map<string, SyncRecord<T>>()
  const conflicts: SyncConflict<T>[] = []

  for (const record of localRecords) merged.set(record.id, record)

  for (const remote of remoteRecords) {
    const local = merged.get(remote.id)
    if (!local) {
      merged.set(remote.id, remote)
      continue
    }

    const sameVersion = Date.parse(local.updatedAt) === Date.parse(remote.updatedAt)
    const divergent = stableValue(local) !== stableValue(remote)
    const comparison = compareRecords(local, remote)
    const selected = comparison >= 0 ? 'local' : 'remote'

    if (sameVersion && divergent) {
      conflicts.push({ id: remote.id, local, remote, selected })
    }
    if (selected === 'remote') merged.set(remote.id, remote)
  }

  return {
    records: [...merged.values()].sort((a, b) => a.id.localeCompare(b.id)),
    conflicts
  }
}

export type SyncEnvelope = {
  version: 1
  householdId: string
  deviceId: string
  revision: number
  parentRevision: number
  createdAt: string
  iv: string
  ciphertext: string
}

export function validateSyncEnvelope(value: unknown): value is SyncEnvelope {
  if (!value || typeof value !== 'object') return false
  const envelope = value as Record<string, unknown>
  return envelope.version === 1
    && typeof envelope.householdId === 'string' && envelope.householdId.length > 0
    && typeof envelope.deviceId === 'string' && envelope.deviceId.length > 0
    && Number.isSafeInteger(envelope.revision) && Number(envelope.revision) > 0
    && Number.isSafeInteger(envelope.parentRevision) && Number(envelope.parentRevision) >= 0
    && typeof envelope.createdAt === 'string'
    && typeof envelope.iv === 'string' && typeof envelope.ciphertext === 'string'
}
