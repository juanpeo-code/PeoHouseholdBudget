import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { getOrCreateDeviceId } from '../src/deviceIdentity'

function memoryStorage() {
  const values = new Map<string, string>()
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => { values.set(key, value) }
  }
}

describe('device identity', () => {
  it('creates and persists one stable identifier', () => {
    const storage = memoryStorage()
    let calls = 0
    const create = () => { calls++; return '12345678-1234-1234-1234-123456789abc' }
    const first = getOrCreateDeviceId(storage, create)
    const second = getOrCreateDeviceId(storage, create)
    assert.equal(first, second)
    assert.equal(calls, 1)
  })

  it('replaces malformed stored identifiers', () => {
    const storage = memoryStorage()
    storage.setItem('peohousehold.device-id', 'not-a-device-id')
    const id = getOrCreateDeviceId(storage, () => '12345678-1234-1234-1234-123456789abc')
    assert.equal(id, '12345678-1234-1234-1234-123456789abc')
  })
})
