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
- `GET /v1/households/:id` and `PUT /v1/households/:id` — fetch/publish encrypted snapshots using a device credential or, temporarily, the legacy master credential.

The master credential remains an administrative recovery credential. Existing app clients still use it; the app must be updated to issue and use per-device credentials before the legacy path can be removed. Device tokens are bearer secrets and must only be stored in protected local storage.

Invitation-link integration is not yet complete. A future invite flow must register a random device token, carry it only in the URL fragment, enforce expiry and one-time acceptance server-side, and never expose it to the hosting server.

This is a sync transport foundation, not a completed production security review. Rate controls, recovery, backups and two-device testing remain outstanding.
