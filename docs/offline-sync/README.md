# Offline-first multi-branch: design

Status: draft for the owner's approval. Written 2026-12-09.

## Before you start (read this if you are new)

**Set up your machine**

1. Clone the repository and run `npm install`.
2. Run `npm run electron:dev`. The desktop app should open.
3. Run `npm run test:foundation`, `npm run test:tables` and `npm run test:ipc`. All should pass before you change anything. If they don't, ask for help.
4. Read `CLAUDE.md` and `RULES.md` in the repository.

**How to do one task**

1. Move the ClickUp subtask to "in progress".
2. Make a branch: `git switch main && git pull --ff-only && git switch -c feat/1.1-short-name`.
3. Write the test first, and watch it fail.
4. Make the change until the test passes.
5. Run `npm run lint -- --deny-warnings`, `npx tsc -b`, `npm run electron:compile` and the three test commands.
6. Open a pull request that says what changed and how you checked it. Move the task to "review".

**How tests work here**

There is no test library. Tests are plain scripts in `scripts/test/`, such as `scripts/test/foundation-test.cjs` and `scripts/test/tables-service-test.cjs`. Add a `test('name', () => { ... })` block that uses `assert`. They run on a temporary database, never your real one.

**Ask for help when**

- You are stuck for more than half a day.
- A step doesn't match the code you see.
- A task says "ask a senior to review".
- You are about to delete data or change something the task didn't mention.

**Words used**

| Word | Meaning |
|---|---|
| Renderer | The screens (React), in `src/` |
| Main process | The part with database access, in `electron/` |
| IPC | How a screen asks the main process to do something |
| Migration | A numbered SQL file that changes the database, in `database/migrations/` |
| Seed | A SQL file that adds starting data, in `database/seeds/` |
| `uid` | A random ID that is unique across all branches |
| Sync | Copying data between a branch PC and the cloud |
| Outbox | A list of changes still waiting to be sent |

## Why

One owner runs several restaurant branches. A till must never stop because the internet is down. Anything done offline must reach the cloud by itself once the connection returns, without staff doing anything. Head office manages the menu and rules for all branches.

## Goals

1. Every till task works with no internet.
2. Nothing is lost or counted twice, whether the connection drops, the app closes or the power fails.
3. Head office manages menu, prices, tax and service charge from a website.
4. The owner switches what each branch may do on or off, per branch.
5. Tills and tablets in a branch share tables and orders with no internet.

## Not goals

- Selling from a tablet that has lost Wi-Fi to the branch PC.
- Two places editing the same record and merging the result.
- Online ordering by customers.
- Selling this to other businesses (one owner only, so no tenant separation).

## It has failed if

- Staff must press "sync", or a sale waits for the network.
- Syncing stops for days and nobody notices.
- A sale appears twice, or not at all, in head office reports.

## The picture

```
 Head office (browser) ──► EC2: web admin + API + Postgres ──► nightly backup to S3
                                   ▲            │
                       sales, staff│            │menu, prices, tax, permissions
                                   │            ▼
                      Branch PC: Electron app + SQLite  (the branch's source of truth)
                                   ▲
                             Wi-Fi │ (works without internet)
                        tills and tablets (browser)
```

## Approaches considered

| Approach | Trade-off |
|---|---|
| **A. Our own sync queue (chosen)** | We write and test it. The current database code stays. |
| B. Ready-made sync tool (e.g. PowerSync) | Less sync code, but likely a large backend rewrite and another service to run. |
| C. Postgres in every branch with database replication | Two-way replication is fragile; every branch PC needs a database server. |

## Who owns each piece of data

Each record has **one** writer, so there are no conflicts to resolve.

| Data | Written by | Direction |
|---|---|---|
| Sales, table orders, bill splits, reservations, customers, table activity, audit log | Branch | up |
| Floor plan (zones, tables), waiter sections | Branch | up |
| Global menu: categories, products, prices | Head office | down |
| Tax, service charge, cash rounding | Head office (branch only if allowed) | down |
| Branch permissions and feature switches | Head office | down |
| Sold-out flags and local price overrides | Branch | up |
| Local menu items (if allowed) | That branch | up |
| Manager accounts | Head office | down |
| Cashier, waiter and other staff accounts | Branch | up |
| Sessions, backup history, printer and terminal settings | Branch PC only | never |

Customers belong to one branch in this version. Sharing them between branches is a later decision.

## Branch permissions (the owner's switches)

The owner sets a default for all branches and can override it for any one branch.

| Key | What the branch may do | Default |
|---|---|---|
| `menu.markSoldOut` | Mark a menu item sold out | on |
| `menu.addLocalItems` | Add items that exist only in this branch | off |
| `menu.editLocalItems` | Edit or archive its own items | off |
| `menu.overridePrices` | Change the price of a head office item | off |
| `staff.manageLocal` | Create and disable its own cashiers, waiters and kitchen staff | on |
| `billing.overrideRates` | Change tax, service charge and rounding | off |
| `features.manageLocal` | Turn optional features (tables, inventory, ...) on or off | off |

Rules:

- Effective value = branch override if set, otherwise the default.
- The branch PC stores the effective values and enforces them **offline**. A change takes effect at that branch's next sync.
- The check runs in the main process (`assertPolicy(key)`, like `assertFeatureWritable`). Hiding a button is not enforcement.
- Head office can also set which optional features (the existing `feature_definitions`) are on for each branch.

When a switch is turned **off**:

| Switch | What happens to what the branch already did |
|---|---|
| `menu.addLocalItems` | Existing local items stay and can still be sold. No new ones. |
| `menu.editLocalItems` | Existing items become read-only. |
| `menu.overridePrices` | Overrides are ignored and the head office price returns. They are kept, in case it is turned on again. |
| `billing.overrideRates` | Head office rates return. |
| `menu.markSoldOut`, `staff.manageLocal`, `features.manageLocal` | Current state stays; the branch can't change it. |

## Rules for all work

Read `RULES.md` and `CLAUDE.md` first. In short:

- Work on a branch. Builds come from `main` only.
- `npm run lint -- --deny-warnings` must pass.
- Never edit an applied migration; add a new file.
- A new IPC method touches: service, `electron/ipc/`, `electron/preload/index.ts`, `src/types/electron-api.d.ts`, `src/services/browserMock.ts`.
- No query inside a loop. Index what you filter on.
- Each task ends with a test that fails without the change. Add cases to `scripts/` (no test framework).

## Phases

| # | Document | Result | Depends on |
|---|---|---|---|
| 1 | [Foundation](1-foundation.md) | Data is safe to sync; sales are correct | — |
| 2 | [Cloud and upload](2-cloud-and-upload.md) | Branch data reaches the cloud | 1 |
| 3 | [Menu and head office](3-menu-and-head-office.md) | Real menu, web admin, branch switches | 2 |
| 4 | [Tablets](4-tablets.md) | Tills and tablets on branch Wi-Fi | 1 |

Do them in this order. Finish and review each phase before starting the next.

## Decisions to confirm before starting

These are proposals, not yet agreed.

1. Turning off `menu.overridePrices` restores head office prices.
2. Customers are not shared between branches.
3. Staff password hashes are synced to the cloud (over HTTPS), so a replaced branch PC gets its staff back.
4. A "not synced" warning appears after 4 hours.
5. The server is written in Node with Fastify and `pg`, in a `server/` folder in this repository.
6. A domain name is available for the server (needed for HTTPS).
