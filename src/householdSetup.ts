import { createDeviceCredential, createHouseholdAdminCredential } from './deviceCredential'
import { createHouseholdKey } from './encryption'
import { protectDeviceCredential, protectHouseholdKey } from './keyVault'
import { createPairingInvite, acceptPairingInvite } from './pairing'
import { syncHousehold } from './syncEngine'
import { saveSyncSettings, type StoredSyncSettings } from './syncSettings'
import type { SyncableData } from './syncModel'

export async function createSharedHousehold<T extends SyncableData>(input: {
  baseUrl: string
  appUrl: string
  passphrase: string
  data: T
}): Promise<{ settings: StoredSyncSettings; data: T; revision: number }> {
  const householdId = crypto.randomUUID()
  const deviceId = crypto.randomUUID()
  const householdKey = await createHouseholdKey()
  const deviceCredential = createDeviceCredential()
  const adminCredential = createHouseholdAdminCredential()
  const settings: StoredSyncSettings = {
    version: 1,
    baseUrl: input.baseUrl,
    householdId,
    deviceId,
    protectedHouseholdKey: await protectHouseholdKey(householdKey, input.passphrase),
    protectedDeviceCredential: await protectDeviceCredential(deviceCredential, input.passphrase),
    protectedAdminCredential: await protectDeviceCredential(adminCredential, input.passphrase)
  }
  const outcome = await syncHousehold(input.data, {
    baseUrl: input.baseUrl, householdId, deviceId, householdKey,
    deviceCredential, adminToken: adminCredential, createIfMissing: true
  })
  await saveSyncSettings(settings)
  return { settings, data: outcome.data, revision: outcome.revision }
}

export async function createHouseholdInvitation(input: {
  settings: StoredSyncSettings
  passphrase: string
  appUrl: string
}): Promise<string> {
  const { unlockSyncCredentials } = await import('./syncSettings')
  const { createPairingInvite } = await import('./pairing')
  const secrets = await unlockSyncCredentials(input.settings, input.passphrase)
  if (!secrets.adminCredential) throw new Error('Only the household administrator can create invitations.')
  const invite = await createPairingInvite({
    baseUrl: input.settings.baseUrl,
    appUrl: input.appUrl,
    householdId: input.settings.householdId,
    householdKey: secrets.householdKey,
    masterToken: secrets.adminCredential,
    issuerDeviceId: input.settings.deviceId
  })
  return invite.url
}

export async function joinSharedHousehold(input: {
  fragment: string
  baseUrl: string
  passphrase: string
}): Promise<StoredSyncSettings> {
  const accepted = await acceptPairingInvite(input)
  const settings: StoredSyncSettings = {
    version: 1,
    baseUrl: input.baseUrl,
    householdId: accepted.householdId,
    deviceId: accepted.deviceId,
    protectedHouseholdKey: accepted.protectedHouseholdKey,
    protectedDeviceCredential: accepted.protectedDeviceCredential
  }
  await saveSyncSettings(settings)
  return settings
}
