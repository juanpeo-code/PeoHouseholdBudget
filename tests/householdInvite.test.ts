import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { createHouseholdInvite, readHouseholdInvite } from '../src/householdInvite'

const householdKey = btoa(String.fromCharCode(...new Uint8Array(32).fill(7)))
const now = 1_798_000_000_000

describe('household invitation links', () => {
  it('keeps the invitation payload in the URL fragment and round-trips it', () => {
    const link = createHouseholdInvite({
      householdId: 'household-123',
      householdKey,
      issuerDeviceId: 'device-juan',
      inviteId: 'invite-123',
      deviceId: 'device-tracey',
      deviceCredential: 'A'.repeat(43)
    }, 'https://juanpeo-code.github.io/PeoHouseholdBudget/', now)
    const url = new URL(link)
    assert.equal(url.search, '')
    assert.ok(url.hash.startsWith('#invite='))
    const invite = readHouseholdInvite(url.hash, now + 1000)
    assert.equal(invite.householdId, 'household-123')
    assert.equal(invite.householdKey, householdKey)
    assert.equal(invite.issuerDeviceId, 'device-juan')
    assert.equal(invite.inviteId, 'invite-123')
    assert.equal(invite.deviceId, 'device-tracey')
    assert.equal(invite.deviceCredential, 'A'.repeat(43))
  })

  it('rejects expired invitations', () => {
    const link = createHouseholdInvite({ householdId: 'h', householdKey, issuerDeviceId: 'd', inviteId: 'invite-1', deviceId: 'device-2', deviceCredential: 'B'.repeat(43) }, 'https://example.com', now)
    assert.throws(() => readHouseholdInvite(new URL(link).hash, now + 24 * 60 * 60 * 1000), /expired/)
  })

  it('rejects non-HTTPS invitation origins', () => {
    assert.throws(() => createHouseholdInvite({ householdId: 'h', householdKey, issuerDeviceId: 'd', inviteId: 'invite-1', deviceId: 'device-2', deviceCredential: 'B'.repeat(43) }, 'http://example.com', now), /HTTPS/)
  })

  it('rejects malformed invitation fragments', () => {
    assert.throws(() => readHouseholdInvite('#invite=not-valid***', now), /invalid or corrupted/)
    assert.throws(() => readHouseholdInvite('#other=value', now), /No household invitation/)
  })
})
