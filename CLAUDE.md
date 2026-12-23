# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

LankaServe RMS: an offline-first restaurant POS for Sri Lankan restaurants (React 19 + Vite, Electron, SQLite via better-sqlite3).

@RULES.md
##pasta
## Commands

```bash
npm run dev               # renderer only, in a browser (localhost:5173), backed by browserMock
npm run electron:dev      # full desktop app
npm run build             # tsc -b + vite build (renderer type-check)
npm run electron:compile  # main/preload type-check + emit to dist-electron/ (CommonJS)
npm run lint              # oxlint
npm run test:foundation   # service tests: auth, RBAC, features, settings, audit, backup
npm run test:tables       # service tests: tables, reservations, table orders
npm run test:ipc          # end-to-end IPC through a hidden sandboxed window
npm run test:tables:ui    # UI QA of the tables screen (exits 0 even on failure; read the output)
```

There is no test framework or name filter. Each suite is a script in `scripts/` that runs against compiled `dist-electron/` and a temp database. Service tests must run under Electron's Node (the `run-*-test.cjs` wrappers set `ELECTRON_RUN_AS_NODE=1`) so the `better-sqlite3` native module matches. To run one case, comment out the other `test(...)` blocks.

## Architecture

```
src/ (React) → window.electronAPI → electron/preload → electron/ipc → electron/services → DatabaseAdapter → SQLite
```

The renderer is sandboxed and never touches SQLite or Node. `docs/` describes the foundation layer (auth, RBAC, feature flags, backup) but predates the tables, products and POS-sales work.

**Adding or changing an IPC method** touches all of: the service, a handler in `electron/ipc/`, `electron/preload/index.ts`, `src/types/electron-api.d.ts`, and `src/services/browserMock.ts`. The mock implements the same `ElectronApi` type and is used whenever `window.electronAPI` is absent. Renderer code gets the API through `getElectronApi()` and `unwrap()` from `src/services/ipc.ts`.

**Main-process rules**
- Handlers return `{ ok, data } | { ok, error, code }` via `handleIpc` / `handleIpcAsync`. Throw `AppError` for messages the user should see; anything else is replaced with a generic message.
- Treat IPC arguments as `unknown` and validate them. Permission checks (`requirePermission`) happen in the main process; renderer gating is cosmetic.
- Feature-flagged writes call `assertFeatureWritable()`; mutations call `recordAudit()`.
- Database access goes through `sqliteAdapter`.
- `datetime('now')` stores UTC without a zone marker; add `Z` when parsing it in the renderer.
- The tables snapshot carries open orders plus recent history only (`RECENT_ORDERS` in `tables-shared.ts`). Use `readOrder(id)` for a specific order and `CustomerRecord.orderCount` / `lastOrderAt` for totals.

**Migrations and seeds** (`database/migrations/`, `database/seeds/`) are applied in filename order at startup and recorded by filename, so editing an already-applied file has no effect on an existing database: add a new one. Seeds use `INSERT OR IGNORE`. `database/schema/` is reference only.

**Renderer shell.** `src/features/shell/` owns routing (`HashRouter`). A new screen needs entries in `navigation.ts` (nav item, `ROUTE_PATHS`, `resolveRoute`, `pathForView`) and in `AppShell.tsx` (permission gate and `<Route>`). Without a signed-in session the shell runs in demo mode: all features on, `DEMO_PERMISSIONS` applied.

**What is actually persisted.** Auth, settings, feature flags, tables/reservations/table orders and POS sale creation go through IPC. The POS catalog and Products screen (`pos/data/sampleData.ts` plus localStorage), dashboard and orders screens use demo data. There is no products backend yet: migration 005 creates the `product_categories` and `products` tables, but no service or IPC reads them.
