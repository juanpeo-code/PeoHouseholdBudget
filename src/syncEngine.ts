import { decryptSnapshot, encryptSnapshot } from './encryption'
import { mergeHouseholdData, toSharedHouseholdSnapshot, type SharedHouseholdSnapshot, type SyncableData } from './syncModel'
import { fetchRemoteSnapshot, pushRemoteSnapshot, registerRemoteDevice, registerRemoteHousehold, SyncApiError } from './syncClient'
import type { SyncConflict } from './sync'

export type SyncConfiguration = {
  baseUrl: string
  householdId: string
  deviceId: string
  deviceCredential: string
  /** Administrator-only secret, required only when creating a new remote household. */
  adminToken?: string
  householdKey: string
  /** True only on the device creating the household for the first time. */
  createIfMissing?: boolean
}

export type SyncOutcome<T extends SyncableData> = {
  data: T
  revision: number
  uploaded: boolean
  conflicts: SyncConflict<unknown>[]
}

function canonical(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value) ?? 'undefined'
  if (Array.isArray(value)) return '[' + value.map(canonical).join(',') + ']'
  const record = value as Record<string, unknown>
  return '{' + Object.keys(record).sort().map(key => JSON.stringify(key) + ':' + canonical(record[key])).join(',') + '}'
}

/**
 * Perform one safe sync round. On optimistic concurrency conflicts, refetch,
 * merge again, and retry instead of overwriting the other device's update.
 */
export async function syncHousehold<T extends SyncableData>(
  localData: T,
  config: SyncConfiguration,
  now = () => new Date().toISOString()
): Promise<SyncOutcome<T>> {
  if (!config.baseUrl || !config.householdId || !config.deviceId || !config.deviceCredential || !config.householdKey || (config.createIfMissing && !config.adminToken)) {
    throw new Error('Sync configuration is incomplete.')
  }

  let data = localData
  const conflicts: SyncConflict<unknown>[] = []
  let uploaded = false

  // The creator registers before the first GET; later devices only join an existing ID.
  if (config.createIfMissing) {
    try {
      await registerRemoteHousehold(config.baseUrl, config.householdId, config.adminToken!)
    } catch (error) {
      if (!(error instanceof SyncApiError) || error.status !== 409) throw error
    }
    try {
      await registerRemoteDevice(config.baseUrl, config.householdId, config.adminToken!, config.deviceId, config.deviceCredential)
    } catch (error) {
      if (!(error instanceof SyncApiError) || error.status !== 409) throw error
    }
  }

  for (let attempt = 0; attempt < 4; attempt++) {
    const remote = await fetchRemoteSnapshot(config.baseUrl, config.householdId, config.deviceCredential)
    if (!remote.envelope && remote.revision === 0 && !config.createIfMissing) {
      throw new Error('This household has not published its first encrypted snapshot yet.')
    }

    if (remote.envelope) {
      const remoteData = await decryptSnapshot<SharedHouseholdSnapshot<T>>(remote.envelope, config.householdKey)
      const merged = mergeHouseholdData(data, remoteData)
      data = merged.data
      conflicts.push(...merged.conflicts)
      if (canonical(data.syncRecords ?? {}) === canonical(remoteData.syncRecords ?? {})) {
        return { data, revision: remote.revision, uploaded, conflicts }
      }
    } else if (remote.revision !== 0) {
      throw new Error('The sync service returned an inconsistent snapshot revision.')
    }

    const nextRevision = remote.revision + 1
    const envelope = await encryptSnapshot(
      toSharedHouseholdSnapshot(data),
      {
        householdId: config.householdId,
        deviceId: config.deviceId,
        revision: nextRevision,
        parentRevision: remote.revision,
        createdAt: now()
      },
      config.householdKey
    )

    try {
      const result = await pushRemoteSnapshot(config.baseUrl, config.householdId, config.deviceCredential, envelope)
      uploaded = true
      return { data, revision: result.revision, uploaded, conflicts }
    } catch (error) {
      if (error instanceof SyncApiError && error.status === 409 && attempt < 3) continue
      throw error
    }
  }

  throw new Error('Sync could not settle after repeated concurrent changes. Try again.')
}
