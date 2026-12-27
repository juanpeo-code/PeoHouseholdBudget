import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { createDeviceCredential, hashDeviceCredential, isValidDeviceCredential } from '../src/deviceCredential'

describe('per-device credentials', () => {
  it('creates a 256-bit URL-safe token', () => {
    const token = createDeviceCredential(bytes => bytes.fill(9))
    assert.equal(token.length, 43)
    assert.match(token, /^[A-Za-z0-9_-]+$/)
    assert.equal(isValidDeviceCredential(token), true)
  })

  it('rejects malformed credentials and invalid random output', () => {
    assert.equal(isValidDeviceCredential('short'), false)
    assert.throws(() => createDeviceCredential(() => new Uint8Array(8)), /32 random bytes/)
  })
})

  
  it('hashes a credential into a SHA-256 verifier without sending the raw token', async () => {
    const token = createDeviceCredential(bytes => bytes.fill(3))
    const hash = await hashDeviceCredential(token)
    assert.match(hash, /^[a-f0-9]{64}$/)
    assert.notEqual(hash, token)
    assert.equal(hash, await hashDeviceCredential(token))
    await assert.rejects(() => hashDeviceCredential('invalid'))
  })
