# PeoHouseholdBudget sync service

This Worker stores only encrypted snapshot envelopes. It never receives the household AES encryption key. The household administrator holds a separate random administrator credential. Each device has its own independent random credential. The Worker stores only SHA-256 verifiers; household encryption keys are never used as authentication credentials.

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
- `GET /v1/households/:id` and `PUT /v1/households/:id` — fetch/publish encrypted snapshots using an active device credential only.

The administrator credential is restricted to household registration, invitation creation and device management. It cannot read or write snapshots. Snapshot access requires an active per-device credential, and revoking a device immediately blocks its future sync requests. Device credentials must only be stored in protected local storage.

The invitation API and D1 lifecycle are implemented. The app Settings screen now supports household creation, one-time invitation generation and acceptance, manual encrypted sync, device listing and revocation. The Worker still needs to be deployed and tested against two real Android devices. The invitation payload carries the raw device credential and household encryption key only in the URL fragment; the raw device credential is hashed locally before server registration and acceptance. The Worker stores only the verifier, enforces a maximum 24-hour expiry, and consumes each invitation once.

This is a sync transport foundation, not a completed production security review. Rate limiting/abuse controls, administrator recovery, two-device testing and independent security review remain outstanding. Snapshot uploads enforce a 2 MB limit against both the declared Content-Length and the actual request body.


## Automated deployment

The GitHub Actions workflow `.github/workflows/deploy-worker.yml` applies remote D1 migrations and deploys this Worker when files under `worker/` change. Configure the repository Actions secrets `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` before triggering it.
