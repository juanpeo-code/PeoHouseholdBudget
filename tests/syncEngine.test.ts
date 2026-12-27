import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { createHouseholdKey } from '../src/encryption'
import { createDeviceCredential } from '../src/deviceCredential'
import { syncHousehold } from '../src/syncEngine'
import { stampChangedEntities } from '../src/syncModel'

describe('encrypted household sync orchestration', () => {
  it('creates a household snapshot and merges a second device without overwriting independent edits', async () => {
    const originalFetch = globalThis.fetch
    let exists = false
    let revision = 0
    let envelope: Record<string, unknown> | null = null
    globalThis.fetch = async (input, init = {}) => {
      const url = new URL(String(input))
      const method = init.method ?? 'GET'
      if (url.pathname === '/v1/households' && method === 'POST') {
        if (exists) return new Response(JSON.stringify({ error: 'Household already exists.' }), { status: 409 })
        exists = true
        return new Response(JSON.stringify({ householdId: '12345678-1234-1234-1234-123456789abc', revision: 0 }), { status: 201 })
      }
      if (url.pathname.endsWith('/devices') && method === 'POST') return new Response(JSON.stringify({ deviceId: 'device-juan', status: 'active' }), { status: 201 })
      if (url.pathname.endsWith('/12345678-1234-1234-1234-123456789abc') && method === 'GET') {
        if (!exists) return new Response(JSON.stringify({ error: 'Unauthorized.' }), { status: 401 })
        return new Response(JSON.stringify({ revision, envelope }), { status: 200 })
      }
      if (url.pathname.endsWith('/12345678-1234-1234-1234-123456789abc') && method === 'PUT') {
        const body = JSON.parse(String(init.body)) as { envelope: { revision: number; parentRevision: number } }
        if (body.envelope.parentRevision !== revision) return new Response(JSON.stringify({ error: 'Revision conflict.' }), { status: 409 })
        envelope = body.envelope
        revision = body.envelope.revision
        return new Response(JSON.stringify({ revision }), { status: 200 })
      }
      return new Response(JSON.stringify({ error: 'Not found.' }), { status: 404 })
    }

    try {
      const householdId = '12345678-1234-1234-1234-123456789abc'
      const householdKey = await createHouseholdKey()
      const adminToken = createDeviceCredential()
      const firstDeviceCredential = createDeviceCredential()
      const base = {
        entries: [{ id: 'salary', title: 'Salary', amount: 1000 }],
        requests: [],
        savingsGoals: [],
        debts: [],
        recurringRules: [],
        categories: ['Groceries'],
        startingBalance: 100,
        monthlyBalances: {},
        categoryBudgets: {},
        member: 'Juan'
      }
      const firstDevice = stampChangedEntities({ ...base, entries: [], categories: [] }, base, 'Juan', '2026-12-27T10:00:00.000Z')
      const first = await syncHousehold(firstDevice, {
        baseUrl: 'https://sync.test',
        householdId,
        deviceId: 'device-juan',
        adminToken,
        deviceCredential: firstDeviceCredential,
        householdKey,
        createIfMissing: true
      }, () => '2026-12-27T10:01:00.000Z')
      assert.equal(first.revision, 1)
      assert.equal(first.uploaded, true)

      const traceyLocal = stampChangedEntities({ ...base, requests: [] }, {
        ...base,
        requests: [{ id: 'request-1', title: 'Buy groceries' }],
        member: 'Tracey'
      }, 'Tracey', '2026-12-27T10:02:00.000Z')
      const second = await syncHousehold(traceyLocal, {
        baseUrl: 'https://sync.test',
        householdId,
        deviceId: 'device-tracey',
        deviceCredential: createDeviceCredential(),
        householdKey
      }, () => '2026-12-27T10:03:00.000Z')
      assert.equal(second.revision, 2)
      assert.equal(second.data.entries[0].amount, 1000)
      assert.equal(second.data.requests[0].title, 'Buy groceries')
      assert.equal(second.data.member, 'Tracey')
    } finally {
      globalThis.fetch = originalFetch
    }
  })
})
