import { createDeviceCredential, hashDeviceCredential } from './deviceCredential'
import { createHouseholdInvite, readHouseholdInvite } from './householdInvite'
import { protectDeviceCredential, protectHouseholdKey, type ProtectedHouseholdKey } from './keyVault'
import { acceptRemoteInvite, createRemoteInvite } from './syncClient'

export type PairingInviteResult = {
  url: string
  inviteId: string
  deviceId: string
  expiresAt: number
}

/** Register a one-time invite with the Worker, then place its secrets only in the URL fragment. */
export async function createPairingInvite(input: {
  baseUrl: string
  appUrl: string
  householdId: string
  householdKey: string
  masterToken: string
  issuerDeviceId: string
  now?: number
}): Promise<PairingInviteResult> {
  const now = input.now ?? Date.now()
  const inviteId = crypto.randomUUID()
  const deviceId = crypto.randomUUID()
  const deviceCredential = createDeviceCredential()
  const expiresAt = now + 24 * 60 * 60 * 1000
  const deviceTokenHash = await hashDeviceCredential(deviceCredential)

  await createRemoteInvite(input.baseUrl, input.householdId, input.masterToken, {
    inviteId, deviceId, deviceTokenHash, expiresAt
  })

  const url = createHouseholdInvite({
    householdId: input.householdId,
    householdKey: input.householdKey,
    issuerDeviceId: input.issuerDeviceId,
    inviteId,
    deviceId,
    deviceCredential
  }, input.appUrl, now)

  return { url, inviteId, deviceId, expiresAt }
}

export type AcceptedPairing = {
  householdId: string
  deviceId: string
  protectedHouseholdKey: ProtectedHouseholdKey
  protectedDeviceCredential: ProtectedHouseholdKey
}

/** Accept a one-time invite and immediately protect both secrets for local storage. */
export async function acceptPairingInvite(input: {
  fragment: string
  baseUrl: string
  passphrase: string
  now?: number
}): Promise<AcceptedPairing> {
  if (input.passphrase.length < 12) throw new Error('Use a passphrase of at least 12 characters.')
  const invite = readHouseholdInvite(input.fragment, input.now)
  const deviceTokenHash = await hashDeviceCredential(invite.deviceCredential)
  const accepted = await acceptRemoteInvite(input.baseUrl, invite.inviteId, deviceTokenHash)
  if (accepted.householdId !== invite.householdId || accepted.deviceId !== invite.deviceId || accepted.status !== 'active') {
    throw new Error('The invitation response did not match this device.')
  }
  const [protectedHouseholdKey, protectedDeviceCredential] = await Promise.all([
    protectHouseholdKey(invite.householdKey, input.passphrase),
    protectDeviceCredential(invite.deviceCredential, input.passphrase)
  ])
  return {
    householdId: invite.householdId,
    deviceId: invite.deviceId,
    protectedHouseholdKey,
    protectedDeviceCredential
  }
}
