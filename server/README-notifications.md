# Report notifications

The Fastify server sends daily, monthly, and yearly PDF sales reports to the Owner. WhatsApp uses OpenWA in the test phase. Email is the fallback. The provider interface also supports Meta Cloud API later.

## Safety

- The POS/Electron app has no WhatsApp configuration and no OpenWA API key.
- OpenWA runs as a separate optional Compose service (`profiles: ["openwa"]`) with no public host port and its own data volume.
- `NOTIFY_TEST_MODE=true` is the default. It allows only `NOTIFY_TEST_WHATSAPP_NUMBER` (+94717141515 by default). Any other recipient is rejected before a provider call.
- Do not connect the restaurant production WhatsApp number in this phase.
- OpenWA keys stay in server environment variables only. They are sent in the `X-API-Key` header and never in URLs or logs.
- OpenWA is unofficial. Keep `NOTIFY_PROVIDER=meta` and SMTP fallback ready for production.

## Setup (test number only)

1. Put the test SIM in a separate phone and connect it to a dedicated OpenWA session. Never scan the production restaurant number.
2. Start OpenWA (optional profile):
   `cd server && docker compose --profile openwa up -d openwa`
3. Create an OPERATOR API key and a session in OpenWA. Read the first admin key with:
   `docker compose exec openwa cat /app/data/.api-key`
4. Set server variables in `server/.env`:
   - `NOTIFY_PROVIDER=openwa`
   - `NOTIFY_TEST_MODE=true`
   - `NOTIFY_TEST_WHATSAPP_NUMBER=+94717141515`
   - `NOTIFY_OWNER_WHATSAPP=+94717141515`
   - `OPENWA_BASE_URL=http://openwa:2785`
   - `OPENWA_API_KEY=...`
   - `OPENWA_SESSION_ID=...`
   - optional SMTP fallback: `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD`, `NOTIFY_EMAIL_FROM`, `NOTIFY_OWNER_EMAIL`
5. Run migrations (`npm run migrate`) to apply `003_notifications.sql`.

## Behaviour

- Scheduler creates one job per active branch for the previous Colombo day/month/year. Existing jobs are not duplicated.
- Worker sends PDF through OpenWA `POST /api/sessions/:sessionId/messages/send-document` as base64 with `Idempotency-Key` and `application/pdf`.
- Retryable errors (session not ready, 429, 5xx) retry with backoff up to `NOTIFY_MAX_ATTEMPTS`.
- Non-retryable errors, max attempts, or an uncertain outcome trigger the email fallback with the same PDF.
- Health checks call OpenWA `/api/health/ready` and read the session state. Results are stored in `notification_health`.
- Delivery attempts are stored in `notification_deliveries` with masked recipient and provider message ID.
- `201` from OpenWA means accepted, not delivered.

## Admin endpoints (owner/admin session required)

- `GET /v1/admin/notifications/health`
- `POST /v1/admin/notifications/health/check`
- `GET /v1/admin/notifications/settings`
- `PUT /v1/admin/notifications/settings` body `{ "ownerWhatsApp": "...", "ownerEmail": "..." }`
- `POST /v1/admin/notifications/test-send` body `{ "branchId": "" }` (sends to configured owner through the normal job path)
- `GET /v1/admin/notifications/jobs`
- `GET /v1/admin/notifications/deliveries`
