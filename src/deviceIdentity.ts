export type KeyValueStorage = Pick<Storage, 'getItem' | 'setItem'>

const DEVICE_ID_KEY = 'peohousehold.device-id'

/**
 * Return a stable, non-secret identifier for this browser installation.
 * It is only a label for sync metadata; it is not an authentication credential.
 */
export function getOrCreateDeviceId(
  storage: KeyValueStorage = localStorage,
  randomId: () => string = () => crypto.randomUUID()
): string {
  const existing = storage.getItem(DEVICE_ID_KEY)
  if (existing && /^[0-9a-f]{8}-[0-9a-f-]{27,}$/i.test(existing)) return existing

  const created = randomId()
  if (!/^[0-9a-f]{8}-[0-9a-f-]{27,}$/i.test(created)) {
    throw new Error('The device identifier generator returned an invalid ID.')
  }
  storage.setItem(DEVICE_ID_KEY, created)
  return created
}
