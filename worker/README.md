# PeoHouseholdBudget sync service

This Worker stores only encrypted snapshot envelopes. It never receives the household AES encryption key. The app derives a separate master bearer credential; paired devices can receive independent random device credentials. The Worker stores only SHA-256 verifiers.

## Prerequisites

- A free Cloudflare account
- Node.js 20+
- Wrangler CLI (run with `npx wrangler`)

## Create the D1 database

From this directory:

```bash
npx wrangler login
npx wrangler d1 create peohouseholdbudget-sync
```

Copy the returned database ID into `wrangler.toml` in place of `REPLACE_WITH_CLOUDFLARE_D1_DATABASE_ID`.

Apply migrations and deploy:

```bash
npx wrangler d1 migrations apply peohouseholdbudget-sync --remote
npx wrangler deploy
```

## Device management API

- `POST /v1/households` — create a household using the master bearer credential.
- `POST /v1/households/:id/devices` — master-authenticated registration of a device ID and random device token. The raw token is never stored.
- `GET /v1/households/:id/devices` — list device IDs, status and timestamps; credentials are never returned.
- `DELETE /v1/households/:id/devices/:deviceId` — revoke one active device.
- `POST /v1/households/:id/invites` — create a 24-hour invitation using a device ID, invite ID and SHA-256 credential verifier; the raw device credential is never sent to the Worker.
- `POST /v1/invites/:inviteId/accept` — atomically accept an invitation once and activate its device credential. Expiry and single-use status are enforced by D1.
- `GET /v1/households/:id` and `PUT /v1/households/:id` — fetch/publish encrypted snapshots using a device credential or, temporarily, the legacy master credential.

The master credential remains an administrative recovery credential. Existing app clients still use it; the app must be updated to issue and use per-device credentials before the legacy path can be removed. Device tokens are bearer secrets and must only be stored in protected local storage.

The invitation API and D1 lifecycle are implemented. The app-side pairing screen and end-to-end integration are still outstanding. The invitation payload carries the raw device credential and household encryption key only in the URL fragment; the raw device credential is hashed locally before server registration and acceptance. The Worker stores only the verifier, enforces a maximum 24-hour expiry, and consumes each invitation once.

This is a sync transport foundation, not a completed production security review. Rate controls, recovery, backups and two-device testing remain outstanding.
