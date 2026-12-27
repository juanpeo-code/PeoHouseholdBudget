# PeoHouseholdBudget sync service

This Worker stores only encrypted snapshot envelopes. It never receives the household AES encryption key. The app derives a separate bearer token with HKDF; the Worker stores only its SHA-256 verifier.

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

Apply the schema and deploy:

```bash
npx wrangler d1 migrations apply peohouseholdbudget-sync --remote
npx wrangler deploy
```

The deployed URL will look like `https://peohouseholdbudget-sync.<your-subdomain>.workers.dev`. Keep this URL; the app will need it when the pairing/sync UI is implemented.

## API

- `GET /health` — service health check.
- `POST /v1/households` — register a random household ID. Requires a bearer token.
- `GET /v1/households/:id` — retrieve the current encrypted envelope and revision.
- `PUT /v1/households/:id` — store the next encrypted envelope using optimistic revision checks.

The Worker enforces the configured CORS origins, bearer-token verification, a 2 MB snapshot limit, household ID matching and sequential revisions. Simultaneous writes based on the same revision produce a conflict rather than silently overwriting each other.

## Security boundaries

- The bearer token is derived from the household key with HKDF and is distinct from the AES-256-GCM encryption key.
- The server stores only a SHA-256 token verifier and ciphertext.
- HTTPS is provided by Cloudflare.
- This is a sync transport foundation, not a completed production security review. Pairing, key recovery, device revocation, abuse/rate controls, backups and end-to-end application integration are still required.
- Never commit a household key, invite secret, bearer token or real household data.
