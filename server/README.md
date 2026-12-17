# LankaServe RMS Sync Server and Head Office Admin (Phase 2.1-3)

Node + TypeScript + Fastify + Postgres. Receives branch sync batches and stores them in cloud Postgres. **Not deployed automatically** - senior review required before production use.

## What exists

- `GET /health` - checks DB (`SELECT 1`) and returns `{ ok: true }` / `503`.
- `POST /v1/branches/connect` - exchanges a one-time branch code for a random 32-byte bearer token.
- `POST /v1/sync/push` - authenticated sync batch ingest (idempotent by `batchId`).
- Postgres migrations in `server/migrations/`.
- Docker Compose: `postgres`, `api`, `backup`, `proxy` (Caddy HTTPS/reverse proxy).

## Safety / review

- Ask a senior to review before deploying.
- Do **not** create paid AWS resources without owner approval.
- Codes/tokens are stored as SHA-256 hashes only; raw values are never stored.
- Sync endpoints never accept `branch_id` from request body; branch is resolved from bearer token.

## Local run (Docker)

```bash
cd server
cp .env.example .env
# set POSTGRES_PASSWORD (and DOMAIN for real TLS)
docker compose up --build
```

Health check:

```bash
curl -k https://localhost/health
```

## Local run (without Docker)

Requires Postgres and `DATABASE_URL`.

```bash
cd server
npm install
npm run migrate
npm run dev
# http://localhost:3000/health
```

## Create a branch connect code (one-time, 24h)

```bash
cd server
npm run branch:create -- BR1 "Main Branch"
```

Prints a one-time `connectCode` once. Only its hash is stored.

## Web admin (`/admin`)

The same server also serves the React + Vite head-office website from `admin/dist`
(or from `ADMIN_DIST` when set). Locally:

```bash
# from the repository root
npm run admin:install
npm run admin:build
# then run the server (server/): npm run dev
# open http://localhost:3000/admin
```

In Docker the admin app is built and served automatically at `https://<DOMAIN>/admin`.

Create the first owner/admin account with the command-line script (prints only the new account, never the password):

```bash
cd server
npm run owner:create -- owner "<strong-password>" "Owner Name"
# in Docker:
# docker compose exec api node dist/scripts/create-owner.js owner "<strong-password>" "Owner Name"
```

Security notes:

- Passwords use `scrypt` with the same 64-byte key and 16-byte hex salt settings as the desktop app.
- Sessions use a random token in an `HttpOnly; Secure; SameSite=Strict` cookie; only its SHA-256 hash is stored.
- Sign-in is limited to 5 failed attempts per username per 15 minutes.
- Every admin endpoint validates the session server-side; every change is written to `admin_audit_logs`.
- The branch sync token is resolved server-side; passing another branch's `branch`/`branchId` on pull returns `403`.

## Revoke a token

```bash
cd server
npm run branch:revoke-token -- "<TOKEN>"
```

## S3 backup bucket (owner approval required)

Do not create paid resources without owner approval. Recommended:

- private bucket, block public access
- versioning ON
- server-side encryption ON
- lifecycle expiration per retention policy (owner-approved)
- IAM for backup sidecar: `s3:PutObject` only (no delete) for backup prefix

## Restore a backup into an empty database (verification)

1. Start empty Postgres:

```bash
docker run --rm -d --name lankaserve-restore-test -e POSTGRES_PASSWORD=test -e POSTGRES_DB=lankaserve_sync -p 5433:5432 postgres:16-alpine
```

2. Restore:

```bash
gunzip -c /path/to/lankaserve_sync_<timestamp>.sql.gz | docker exec -i lankaserve-restore-test psql -U postgres -d lankaserve_sync
```

3. Verify:

```bash
docker exec -i lankaserve-restore-test psql -U postgres -d lankaserve_sync -c "SELECT COUNT(*) FROM schema_migrations;"
docker exec -i lankaserve-restore-test psql -U postgres -d lankaserve_sync -c "SELECT COUNT(*) FROM branches;"
```

4. Clean up:

```bash
docker rm -f lankaserve-restore-test
```

Record backup filename, restore date, and verification counts in ops log.

## Deploy to EC2 (senior + owner approval)

- Owner approval required for AWS costs/resources.
- Senior review required for TLS/network/security.
- Provision EC2, install Docker, copy `server/` + `.env`, set DNS `DOMAIN`, run `docker compose up -d --build`.
- Confirm `https://<domain>/health` returns `{ "ok": true }`.
