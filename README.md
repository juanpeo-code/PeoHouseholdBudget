# PeoHouseholdBudget

A private-by-design household budget PWA for two Android users.

## Current status

**Milestone 1 — local-first application foundation.** This initial version provides an installable React PWA with an IndexedDB-backed household ledger. It is a local prototype: household sharing, end-to-end encrypted synchronisation, invitations and push notifications are not implemented yet. Do not enter sensitive or real financial information until the security and sync milestones are complete.

## Technology

- React + TypeScript + Vite
- IndexedDB for on-device persistence
- Web Crypto API planned for end-to-end encryption
- Google Sheets + Apps Script considered for zero-cost encrypted sync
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
- End-to-end encryption, device pairing, recovery, and conflict handling require a dedicated security review before real household use.
- Push reminders will require a trusted notification scheduler; a browser-only timer is not reliable when the app is closed.

## Product principles

- Offline-first, no paid database subscription.
- ZAR currency and Africa/Johannesburg timezone.
- Clear distinction between actual available funds and projected month-end funds.
- Every financial entry records who created it.
- Never claim that a payment was completed merely because it was checked on another device.
