# Idempotent POS Sale Processing — Report

Branch: `vertion2.0`. No branch switch, commit, push, merge or production build. All tests ran under Electron's Node against disposable temp databases; no restaurant production database was opened.

## 1. Files modified

| File | Change |
| --- | --- |
| `database/migrations/038_pos_sale_idempotency.sql` | **New additive migration:** `idempotency_key`, `idempotency_request_hash` and partial unique index on `pos_sales`. |
| `electron/services/pos-sales-service.ts` | Parse/validate optional `idempotencyKey`, compute SHA-256 request fingerprint, replay-or-create inside one SQLite transaction, handle unique-key race, persist key/hash; preserved existing billing, numbering, barcode, audit and branch/permission rules. |
| `src/features/pos/POSPage.tsx` | Generate one UUID per logical checkout submission and send it as `idempotencyKey`; persist the pending checkout intent before IPC, prompt to recover unconfirmed payments on restart, and clear it only after a confirmed sale or explicit discard. |
| `src/features/pos/pending-checkout.ts` | **New:** pending checkout storage, validation, cleanup and key generation helpers. |
| `tests/pending-checkout.test.ts` | **New:** 4 small unit tests for pending storage round-trip, corrupt data, blocked storage and key generation. |
| `scripts/test/production-regression-test.cjs` | Added 8 targeted idempotency regression cases (cases 5–12). |
| `scripts/test/platform-test.cjs` | Updated legacy upgrade test to account for migration 038 and assert existing sale rows keep `NULL` idempotency keys. |
| `docs/production/BUG_REPORT.md`, `docs/production/TEST_RESULTS.md`, `docs/production/DEPLOYMENT_CHECKLIST.md` | Updated RISK-001 status, test results and deployment checks. |

`electron/ipc/index.ts`, `electron/preload/index.ts`, `src/types/electron-api.d.ts` and `src/services/browserMock.ts` needed no change: the existing `pos:createSale` channel already forwards the whole `input` object as `unknown` and returns `PosSaleRecord`.

## 2. Database migration

`038_pos_sale_idempotency.sql` is strictly additive:

```sql
ALTER TABLE pos_sales ADD COLUMN idempotency_key TEXT;
ALTER TABLE pos_sales ADD COLUMN idempotency_request_hash TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS idx_pos_sales_idempotency_key
  ON pos_sales(idempotency_key)
  WHERE idempotency_key IS NOT NULL;
```

- Existing sales keep their IDs, receipt numbers, amounts and `NULL` keys; multiple `NULL` keys are allowed by the partial index.
- No existing column, trigger, cloud sync outbox trigger or sync column list (`sync-service.ts` `TABLE_SPECS`) is changed. The head-office sync continues to push the same `pos_sales` columns, so cloud servers without migration 038 are unaffected.
- Backup validation/restore (`test:foundation`, `test:settings`) covers the migrated schema.

## 3. Idempotency design

1. **Key generation:** the renderer generates a random key (UUID v4 via `crypto.randomUUID`, with CSPRNG `getRandomValues` and non-crypto fallbacks) when checkout begins for a cart, stores it in a ref keyed by a cart/order-type/payment-method signature, and sends it with `pos.createSale`. Double-clicks and retries of the same logical checkout reuse the key. Before invoking IPC, the renderer persists `{ idempotencyKey, signature, payload }` in `localStorage` (`lankaserve.pos.pending-checkout`) and clears it only after a confirmed sale or explicit discard.
1a. **Renderer crash recovery:** on startup or when starting a new checkout with an unconfirmed pending intent, the POS shows an "Unconfirmed payment" dialog with the amount, method and key. "Check payment / retry" resends the exact stored payload and key; if the original sale committed, the service returns the original receipt; if it never committed, exactly one sale is created. "Discard" clears the pending intent.
2. **Legacy compatibility:** `idempotencyKey` is optional in the service. When absent (older callers/tests), the service generates a `randomUUID()` and stores it on the sale, preserving existing behavior without breaking any existing test.
3. **Request fingerprint:** SHA-256 of canonical JSON containing actor user ID, resolved write branch ID, order type, payment method, payment reference, terminal ID, note, screen total, tendered amount and every normalized line (product ID, name, unit price, quantity, modifiers, variant ID, option choice IDs).
4. **Atomic check-and-create:** the idempotency lookup, menu/price/total validation, receipt counter increment, `pos_sales` insert, `bill_barcodes`, `pos_sale_lines` and `audit_logs` insert all occur inside one `sqliteAdapter.transaction`. Because `createPosSale` has no `await`, the Electron main process serializes concurrent IPC calls, and the SQLite unique index protects against multiple connections/processes.
5. **Replay:** when a key is found and `assertBranchAccess` plus the fingerprint match, the original `PosSaleRecord` (ID, receipt number, barcode, lines, amounts, status) is returned. No receipt/order counter is consumed, no barcode is generated, no line/barcode/audit row is inserted and no second payment is recorded. Replay happens before product availability and current tax/service-charge recomputation, so a retry after a successful commit still returns the original receipt even if settings or menu prices changed later.
6. **Conflict:** if a key exists with a different fingerprint (including different actor or branch content), the service throws `AppError('IDEMPOTENCY_CONFLICT', 'This sale was already submitted with different details. Please start a new sale.')`. A branch-scoped caller attempting another branch's key receives `FORBIDDEN` first, preserving branch isolation.
7. **Unique-violation race:** if a concurrent connection inserts the same key after our transaction's lookup, SQLite rejects the insert with `SQLITE_CONSTRAINT_UNIQUE` on `pos_sales.idempotency_key`; the rollback reverts every sale side effect and the catch path resolves/replays the original row with the same fingerprint verification.

Permissions are unchanged: `requireContextPermission(actor, 'pos.access')` still runs on every call, including replays, and `resolveWriteBranchId` / `assertBranchAccess` still govern branch ownership.

## 4. Duplicate submission test results

`npm run test:production` — **12/12 checks passed** (cases 5–12 added for this task):

| Scenario | Case | Result |
| --- | --- | --- |
| Same request submitted three times (same key) | 5 | PASS — same sale ID/receipt/barcode, 1 `pos_sales`, 1 `bill_barcodes`, 1 line set, 1 audit, counter unchanged on replays |
| Two identical requests submitted simultaneously | 6 | PASS — `Promise.all` returned same ID/receipt, 1 row |
| Same key reused with different total / different lines | 7 | PASS — `IDEMPOTENCY_CONFLICT`, no extra sale |
| Branch isolation and different cashiers on replay | 8 | PASS — cross-branch `FORBIDDEN`, different actor in same branch `IDEMPOTENCY_CONFLICT`, one row |
| Two different sales by same cashier | 9 | PASS — distinct IDs, receipt numbers, barcodes |
| Transaction fails halfway through (forced audit-insert abort) | 10 | PASS — no `pos_sales` row for the key, receipt counter rolled back; retry with same key succeeds once |
| Database-level uniqueness | 11 | PASS — duplicate key update rejected with `SQLITE_CONSTRAINT_UNIQUE` |
| Application/database restart after successful sale | 12 | PASS — close/reopen DB, changed tax setting, same key replay returned original sale and kept one row |

Also passed: `npm test` 58/58 (including 4 pending-checkout persistence tests), `npm run test:pos` 12/12, `npm run test:platform` 5/5, `test:foundation` 18/18, `test:products` 15/15, `test:tables` 20/20, `test:tables:lines` 5/5, `test:inventory` 8/8, `test:staff` 9/9, `test:sync` 12/12, `test:settings` 11/11, `test:access` 18/18, `test:rbac` 17/17, `test:phase3` 11/11, `test:demo-accounts` 3/3, `test:time` 6/6. `npx tsc -b`, `npm run electron:compile` and `npm run lint -- --deny-warnings` all exited 0.

## 5. Financial integrity guarantees

- One key cannot produce two paid `pos_sales`, two receipt numbers, two barcodes, two payments or two audit entries.
- The database unique index is the final enforcement boundary even if application-level checks race.
- Every failed or partially failed sale rolls back the sale, lines, barcode, audit entry and receipt counter together.
- Existing financial calculation rules, integer-cent storage, discounts, tax, rounding and receipt numbering are unchanged.
- Completed financial records are never edited on replay; the request-control columns are additive and excluded from cloud sync.

## 6. Remaining limitations

- **Local browser storage dependency:** crash recovery relies on `localStorage` (`lankaserve.pos.pending-checkout`) to restore the original key and payload after a restart. If storage is disabled, full or cleared before recovery, the backend still protects any retry that resends the original key, but a fresh session cannot recover it automatically.
- **Legacy callers without a key:** older/API clients that omit `idempotencyKey` still work and get a stored generated key, but they cannot deduplicate retries of their own requests until they supply a stable key.
- **Browser demo mock:** `src/services/browserMock.ts` remains a simple localStorage mock and does not implement idempotency; production Electron uses the real service.
- **Conflict handling:** a `IDEMPOTENCY_CONFLICT` (same key used with different details or another actor/branch) still requires starting a new checkout intent; the unconfirmed-payment recovery flow only replays the exact stored payload.
- **Hardware / headless limits:** physical receipt printer, `test:ipc` and interactive UI QA were not exercised for this change; verified via service, compile, lint and Vitest suites on disposable databases.
- **Production build:** not run on `vertion2.0` per `RULES.md`.
