# PeoHouseholdBudget

A private-by-design household budget PWA for two Android users.

## Current status

**Local-first foundation and sync protocol groundwork.** The app provides an installable React PWA with an IndexedDB-backed household ledger. Client-side AES-256-GCM snapshot encryption, versioned sync envelopes, entity-level change tracking, tombstones and conflict reporting are implemented and unit-tested. Shared household changes are now stamped locally as they occur; device-specific member selection is excluded from sync snapshots. A live sync transport, household key exchange/device pairing, recovery, production threat review and push notifications are not implemented yet. Do not enter sensitive or real financial information until those pieces are complete.

## Technology

- React + TypeScript + Vite
- IndexedDB for on-device persistence
- Web Crypto API for client-side AES-256-GCM encryption
- Versioned sync envelopes with authenticated metadata
- Entity-level change tracking and merge primitives with conflict reporting and deletion tombstones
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
- The current local prototype stores data in this browser's IndexedDB and does not sync it.
- The sync encryption and merge modules are foundations, not a live sync system. Device pairing/key exchange, key recovery, transport authentication, conflict-resolution UI, and a dedicated security review are still required before real household use.
- Push reminders will require a trusted notification scheduler; a browser-only timer is not reliable when the app is closed.

## Product principles

- Offline-first, no paid database subscription.
- ZAR currency and Africa/Johannesburg timezone.
- Clear distinction between actual available funds and projected month-end funds.
- Every financial entry records who created it.
- Never claim that a payment was completed merely because it was checked on another device.
