# Senior security review and remediation: auth, RBAC, backup, reservations and IPC

**Status:** review complete. All nine findings were reviewed with the owner; the owner selected all five fix groups, and they have been implemented and verified. No remote push or commit was made.

## Scope and trust model

Reviewed:

- `electron/services/auth-service.ts`
- `electron/services/rbac-service.ts`
- `electron/services/backup-service.ts`
- `electron/services/reservations-service.ts`
- `electron/services/error-handling.ts`
- `electron/services/feature-service.ts`
- `electron/services/tables-service.ts` and `electron/services/tables-shared.ts` where the IPC surface exposes table data
- `electron/ipc/index.ts` and `electron/ipc/tables-handlers.ts`

The renderer is sandboxed, but any renderer JavaScript can call every method exposed by the preload bridge. The main process is therefore the real trust boundary: every state-changing IPC handler must derive the actor from the session token, validate payloads and enforce permissions/feature flags. Renderer gating is cosmetic.

## Findings table

Line numbers refer to the code **after** remediation. The "before" behaviour is the result of the original bad-input probes.

| ID | File / lines | Original behaviour and probe result | Severity | Status / fix |
| :--- | :--- | :--- | :--- | :--- |
| S1 | `electron/ipc/tables-handlers.ts:50`; `electron/services/tables-service.ts:188-216` | `tables:preview` had **no token or permission check** and returned `readSnapshot()` from the live SQLite database. A direct service probe without a session returned a real reservation with customer name and phone (`Priya Wickramasinghe`, `077 118 6620`). | **Medium** (local PII exposure before sign-in) | **Fixed.** `getTablesPreview()` still reads the live floor plan but replaces reservation/customer names with `Guest`, clears phones, emails, notes, special requests, table notes, order notes/labels and activity details. `scripts/test/tables-service-test.cjs` case 2 asserts the preview is sanitised while the signed-in snapshot still has real data. |
| S2 | `electron/services/auth-service.ts:18-20,68-78,123-137,278-300`; `electron/services/reservations-service.ts:38-49,153-161` | Minimum lengths only. Probes accepted a 10,000-character username in `setupOwner`/`createUser`, a 10,000-character password, a 10,000-character full name, and 10,000-character reservation customer name/phone. Long passwords also made scrypt work disproportionately large. | **Medium** | **Fixed.** Username ≤ 64, password ≤ 128, full name ≤ 120; reservation name ≤ 120, phone ≤ 40, notes/special requests ≤ 1000. Covered by `test:foundation` cases 5–6 and `test:tables` case 5. |
| S3 | `electron/services/rbac-service.ts:101-115`; `electron/ipc/index.ts:145` | `assignRoleToUser` checked `ROLE_KEYS` but not `Number.isInteger(userId)` or target-user existence. The IPC handler accepted `typeof userId === 'number'`, so `NaN` reached the service. Probe: returned success, added **no** role row, but audited `user:NaN`. Negative id failed at the FK as a generic error. | **Medium** (integrity/audit pollution; no privilege escalation observed) | **Fixed.** Service rejects non-integers with `VALIDATION_ERROR` and missing users with `NOT_FOUND` before insert/audit; IPC checks `Number.isInteger`. `test:foundation` case 8 asserts no `user:NaN` audit row is written. |
| S4 | `electron/services/backup-service.ts:37-58`; `electron/services/error-handling.ts:13-20` | Damaged backups were rejected before the live DB was touched, but validation threw raw `SQLITE_NOTADB`, `SQLITE_CORRUPT` or `SQLITE_ERROR` from `better-sqlite3`. Probes: garbage → `SQLITE_NOTADB`; 1 KB truncation → `SQLITE_CORRUPT`; schema-less SQLite → `SQLITE_ERROR`. `handleIpc` replaced these with a generic message, so the operator got no reason. | **Low** | **Fixed.** All validation/open/integrity/schema failures become `AppError('INVALID_BACKUP', 'Backup failed its integrity check.')`. `test:foundation` case 13b restores a garbage file, expects `INVALID_BACKUP`, and confirms the live DB is still readable. |
| S5 | `electron/services/auth-service.ts:18-28,82-100,176-190,216-240` | No rate limiting, lockout or backoff on failed logins, and expired/revoked session rows were never pruned. Failed attempts were audited, which helped detection but did not stop guessing. | **Low** (offline/local threat model) | **Fixed.** In-memory per-username counter: five failures trigger a 30-second `RATE_LIMITED` window; success clears the state. `validateSession` opportunistically deletes expired/revoked sessions. `test:foundation` case 8b covers the lockout. |
| S6 | `electron/services/backup-service.ts:104-148` | Restore validation happened before the copy, which was good. If a later step failed, the original DB was copied back and reopened. However, if `openDatabase` inside the `catch` itself threw, `finally` still deleted the `.pre-restore` copy, leaving no open handle until restart. | **Low** | **Fixed.** A `databaseReopened` flag keeps the `.pre-restore` copy until a handle is open again, including on the rollback path. |
| S7 | `electron/services/backup-service.ts:29,61-69` | Backup filenames used one-second resolution. Two backups in the same second overwrote the earlier file while `backup_history` still recorded both paths. | **Low** | **Fixed.** Filenames now include an 8-hex-character random suffix. `test:foundation` case 12 creates two backups and asserts distinct paths. |
| S8 | `electron/services/auth-service.ts:356-366` | The service accepted a string `userId`; SQLite coerced it to an integer. A direct probe with `'1'` deactivated user 1 successfully. The IPC handler rejected non-numbers, so it was not reachable through the bridge. | **Informational** | **Fixed.** `setUserActive` now enforces `Number.isInteger(userId)`. Covered by `test:foundation` case 8. |
| S9 | `electron/services/reservations-service.ts:169-172` versus `electron/services/tables-service.ts:178-186` | `listReservations` required `tables.view` but did not call `assertFeatureWritable('tables')`, while `getTablesSnapshot` did through `requireTablesActor`. Consistency issue rather than new access. | **Informational** | **Fixed.** `listReservations` now uses `requireTablesActor(token, 'tables.view')`. `test:tables` case 12 asserts both `FORBIDDEN` for a cashier and `FEATURE_DISABLED` when tables are off. |

## What is working well

- **Password handling:** `hashPassword` (`auth-service.ts:101-105`) uses a fresh 16-byte random salt and scrypt with a 64-byte key. `verifyPassword` (`:107-111`) uses `crypto.timingSafeEqual` with a length check. No password or salt is returned by `listUsers`/`identityFor`.
- **Session handling:** login issues a 32-byte random token, stores only its SHA-256 hash and sets an 8-hour expiry (`auth-service.ts:176-214`). `validateSession` (`:216-240`) rejects missing/non-string tokens, revoked sessions, expired sessions and inactive users, and now prunes stale rows. Probe results: `null`/numeric tokens → `UNAUTHORIZED`; 10,000-char token → `SESSION_EXPIRED`.
- **Permission checks are in the main process:** handlers call `requirePermission(token, ...)` or `requireTablesActor(token, ...)` and pass the returned identity; renderer-supplied actor objects are ignored. Forged service-level actors were rejected in probes (`createUser` → `FORBIDDEN: users.manage`; `restoreBackup` → `FORBIDDEN: backup.restore`). `rbac-service.ts:95-99` is the common guard.
- **No SQL injection observed:** SQL in the reviewed services uses bound parameters, including reservation conflict checks and backup history writes.
- **Reservation validation and state rules:** `parseCreateInput`/`parseUpdateInput` (`reservations-service.ts:141-173`) reject non-object input, non-integer guest counts, out-of-range guests, bad table ids, invalid dates and wrong-typed notes. Probes confirmed `-1`, `NaN`, `1.5`, `'2'` and `21` guests are rejected; invalid/oversized dates are rejected; table ids must be integers. Assignment, check-in, seating, completion and cancellation each check current status and table/order conflicts inside a transaction.
- **Backup restore containment:** `restoreBackup` (`backup-service.ts:104-118`) resolves both paths and allows only a file directly inside the configured backup folder. Probe: `../evil.db` → `VALIDATION_ERROR`; live DB stayed readable after every failed restore.
- **Error boundary:** `handleIpc`/`handleIpcAsync` (`error-handling.ts:13-44`) catch all thrown values and return `{ ok, data } | { ok, error, code }`; only `AppError` messages are exposed to the renderer.
- **Feature flags on writes:** `requireTablesActor` combines session validation with `assertFeatureWritable('tables')` (`tables-shared.ts:168-172`), so disabled features block table/reservation mutations even if renderer controls are hidden incorrectly.

## Questions answered

### Can permissions be bypassed with a forged actor?

No. `electron/ipc/index.ts` and `electron/ipc/tables-handlers.ts` always call `requirePermission(token, permission)` or `requireTablesActor(token, permission)` and use the identity returned from the validated session. Renderer-supplied extra arguments are never accepted as the actor. Service functions that take an `ActorContext` also re-check permissions, so a forged actor passed by mistake inside the main process is rejected (verified by probe). Target ids are now validated too (S3, S8), so invalid ids cannot pollute audits or mutate another user by coercion.

### Are types validated at IPC and service boundaries?

Yes after remediation. `electron/ipc/index.ts` checks top-level object/number/string types and now rejects non-integer role targets; the reservation parsers check field-level types, ranges and maximum text lengths. Plain `Error` throws from handlers are sanitised by `publicError`, so internal type errors do not leak to the renderer.

### Can someone sign in without a password?

No. `login` requires a trimmed username of 3–64 characters and a password of 8–128 characters, queries only `is_active = 1` users, and verifies the scrypt hash before issuing a session. `setupOwner` is intentionally unauthenticated for first-run bootstrap but only succeeds while `users` is empty, and is closed forever once an owner exists. Failed guesses are now rate limited (S5).

### What happens when a damaged backup is restored?

Validation runs before the live DB is replaced: garbage, truncated and schema-less files are rejected with `INVALID_BACKUP`, path traversal is rejected with `VALIDATION_ERROR`, and the live database remained readable after every failed restore probe. The pre-restore copy is retained if reopening fails (S6).

## Verification performed

Probes were run against compiled `dist-electron/` services on throwaway temp databases with Electron's Node runtime (`ELECTRON_RUN_AS_NODE=1`). They exercised empty/wrong-typed/oversized credentials and tokens, forged actors, user ids (`NaN`, `Infinity`, negative, string), malformed role lists, reservation ids/guests/times/text/table ids, backup path traversal, garbage/truncated/schema-less backups, and the unauthenticated tables preview.

All suites pass after remediation: `npm run lint -- --deny-warnings`, `npm run build`, `npm run electron:compile`, `test:foundation` 18/18, `test:pos` 10/10, `test:settings` 10/10, `test:time` 6/6, `test:tables` 16/16, `test:tables:lines` 5/5, `test:ipc`, and `test:tables:ui` 20/20. `artifacts/` was restored with `git checkout artifacts/` after the UI run.
