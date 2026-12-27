# PeoHouseholdBudget

A private-by-design household budget PWA for two Android users.

## Current status

**Local-first foundation and sync protocol groundwork.** The app provides an installable React PWA with an IndexedDB-backed household ledger. Client-side AES-256-GCM snapshot encryption, versioned sync envelopes, entity-level change tracking, tombstones, independent-device merge logic and a retry-safe sync orchestration layer are implemented and unit-tested (including a mocked two-device integration test). Shared household changes are stamped locally as they occur; device-specific member selection is excluded from sync snapshots. The sync engine is not yet connected to the app UI, the Cloudflare Worker is not deployed, and the pairing UI, Cloudflare deployment, recovery, production threat review and push notifications are not implemented yet. Pairing codecs, encrypted local credential storage, client-side pairing orchestration and server-side one-time invitation endpoints now exist as un-deployed foundations. Do not enter sensitive or real financial information until those pieces are complete.

## Technology

- React + TypeScript + Vite
- IndexedDB for on-device persistence
- Web Crypto API for client-side AES-256-GCM encryption
- Versioned sync envelopes with authenticated metadata
- Entity-level change tracking and merge primitives with conflict reporting and deletion tombstones
- Retry-safe encrypted sync orchestration with optimistic concurrency handling
- Device-local preferences kept separate from shared household data
- Cloudflare Workers + D1 is the selected zero-cost sync transport candidate (deployment still requires the household owner's Cloudflare account)
- Firebase Cloud Messaging considered for push notifications
- GitHub Pages for static hosting

## Development

```bash
npm install
npm run dev
```

Build and type-check:

```bash
npm run build
```

## Deployment

The GitHub Actions workflow builds the PWA and deploys it to GitHub Pages. Enable Pages in repository Settings → Pages → Build and deployment → GitHub Actions if it is not already enabled.

## Privacy and security

- Never commit household records, credentials, encryption keys, service-account keys, or private configuration.
- The app now encrypts the complete local budget snapshot in IndexedDB with AES-256-GCM. A passphrase-derived PBKDF2 wrapping key protects the random local encryption key. Existing plaintext prototype data is migrated into an encrypted record and replaced in a single IndexedDB transaction; the app requires a passphrase to unlock on each fresh session. The app does not yet sync this data.
- Local encryption is implemented but has not yet received an independent security review. Keep the passphrase safe: there is no password-reset or recovery flow yet. The app UI now connects to the sync engine and pairing flow, but the Cloudflare Worker is not deployed and live two-device validation has not yet been performed. The conflict policy is deterministic but has no user-facing resolution screen; key recovery, Cloudflare deployment and a dedicated security review are still required before real household use. The Worker now separates administrator credentials from per-device snapshot credentials; only active device credentials can read/write snapshots, while the administrator credential is limited to registration and device management.
- Push reminders will require a trusted notification scheduler; a browser-only timer is not reliable when the app is closed.

## Product principles

- Offline-first, no paid database subscription.
- ZAR currency and Africa/Johannesburg timezone.
- Clear distinction between actual available funds and projected month-end funds.
- Every financial entry records who created it.
- Never claim that a payment was completed merely because it was checked on another device.


## Encrypted backups

The Settings screen can export a JSON backup containing the encrypted household snapshot and its passphrase-protected encryption key. Restore verifies the passphrase, authenticates/decrypts the snapshot, and validates the budget structure before replacing local records in one IndexedDB transaction. A failed validation or authentication does not intentionally replace the existing budget. Store exported files separately from the phone and keep the passphrase safe; losing both the device and passphrase means the backup cannot be decrypted. Backups are encrypted, but this implementation has not yet received an independent security review.


## Passphrase management

The Settings screen supports changing the local passphrase. The app first unlocks the existing household key with the current passphrase, then protects that same key with a fresh salt and IV under the new passphrase. The encrypted budget snapshot itself is not re-encrypted. The operation is serialized with local writes and commits the replacement vault record transactionally. Losing the passphrase still means the local data and backups cannot be decrypted; there is no password-reset or account-recovery service.


## Sync credential storage groundwork

The client can persist sync-service metadata separately from the encrypted budget snapshot. Household/device IDs and the HTTPS service URL are stored as non-secret metadata; device and optional administrator bearer credentials are encrypted with the same passphrase-protected key-vault mechanism. Raw credentials are returned only when explicitly unlocked and are not written to IndexedDB. Passphrase rotation re-wraps these credentials atomically with the local household key. Restoring a portable backup clears device-specific sync credentials so an old device identity cannot be reused accidentally. The Settings screen now exposes household creation, one-time pairing invitations, invitation acceptance, manual sync, device listing and device revocation. Actual sync requires the household owner to deploy the Worker and D1 database first.
