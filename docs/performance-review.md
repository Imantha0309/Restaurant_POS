# Performance review (27 Dec 2026)

Read-only review by a React specialist. Query timings were measured on a dev Mac with synthetic data through Python's SQLite; everything else is from reading the code. The app was not profiled.

## Findings, by user impact

| # | Problem | Where | Status |
|---|---------|-------|--------|
| 1 | POS reloads the whole menu, with inlined images, every 5 s; policy re-queried per product | `useProductCatalog.ts`, `products-service.ts` | fixed (images cached, policy read once, polling replaced by refresh on focus) |
| 2 | Tables screen rebuilds and re-renders the full snapshot every 2 s (95 ms at 100k orders) | `useTablesData.ts`, `tables-shared.ts` | fixed (no re-render when unchanged, 5 s interval, index, reservations bounded) |
| 3 | Kitchen queries scan all order history every 2 s (36 ms vs 0.2 ms at 100k) | `kitchen-service.ts` | fixed |
| 4 | QR scanner decodes a 1280x720 frame on every animation frame | `QRScanDialog.tsx` | fixed (5/s, 640 px); try a real receipt |
| 5 | Every product card re-renders per keystroke and cart change | `POSPage.tsx`, `ProductGrid.tsx` | fixed |
| 6 | Sync status re-renders the whole shell every 15 s | `useSyncStatus.ts` | fixed |
| 7 | Layout editing re-renders the Tables page on every pointer move | `TablesPage.tsx`, `FloorPlan.tsx` | fixed |
| 8 | Dashboard loads the whole tables preview for five counts | `TableStatusPanel.tsx` | fixed (`tables:summary` IPC) |
| 9 | First photo sync can send 500 rows of inline base64 in one request with a 20 s timeout | `sync-service.ts` | fixed (batches capped at 4 MB) |

## Bugs found on the way

| Problem | Where | Status |
|---------|-------|--------|
| Seeded menu photos never resolve (wrong glob path); source images are oversized | `pos/menuImages.ts` | fixed (path corrected, images resized to 400 px) |
| Held orders can be lost: photo data URLs fill localStorage, and the error is swallowed | `POSPage.tsx` | fixed |
| Table order picker uses demo products, not the real menu | `TablesPage.tsx` | fixed; still adds base price, without size or options |

## Dead files (deleted)

`POSPage.bak`, `preload/index.bak`, `preload/index.ts.orig`, `BarcodeScanDialog.tsx`, `DeliveryPlatformSelector.tsx`
