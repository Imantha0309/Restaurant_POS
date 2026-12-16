# LankaServe RMS Sync Server (Phase 2.1-2.3)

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
