# Frontend Prompt 24 — Medicine Store Admin Panel

## Objective
Build the **Medicine Store Admin** workspace inside the ERP Admin Panel (React, Vite, TypeScript, Tailwind, Shadcn UI, TanStack Table, Recharts, React Hook Form, Zod).

## Routes
- `/store-admin/:websiteId/products` — Product CRUD, variants, pricing, status (`DRAFT`, `ACTIVE`, `INACTIVE`, `ARCHIVED`), Rx flag
- `/store-admin/:websiteId/categories` — Tree categories/subcategories (cycle-safe)
- `/store-admin/:websiteId/bulk-import` — Download blank / 5-sample Excel template, upload 400-product Excel, inspect dry-run validation preview (errors/warnings), confirm import, download error Excel
- `/store-admin/:websiteId/inventory` — Stock adjustments (mandatory reason), batch entry & expiry dates, low-stock alerts, expiring batches, movement ledger
- `/store-admin/:websiteId/orders` — Order table, status transitions, prescription review approval/rejection gate, manual shipment creation (courier/AWB/tracking URL), partial/full refunds
- `/store-admin/:websiteId/enquiries` — Contact enquiries & internal remarks
- `/store-admin/:websiteId/coupons` — Coupon management
- `/store-admin/:websiteId/reports` — Sales, COD vs Online, refunds, CSV export

## Actual Backend APIs
Base: `/api/v1/store-admin/:websiteId` (requires ERP `Bearer` token with scoped `STORE_*` capabilities)
- `POST/PATCH /categories`
- `POST/GET/PATCH /products`, `POST /products/:productId/variants`
- `GET /products/import-template?sample=true|false`
- `POST /products/bulk-import/preview`, `POST /products/bulk-import/:jobId/confirm`, `GET /products/bulk-import/:jobId/errors`
- `POST /inventory/adjust`, `POST /inventory/batches`, `GET /inventory/{low-stock|expiring|movements}`
- `POST /coupons`
- `GET /orders`, `PATCH /orders/:orderId/status`, `POST /orders/:orderId/prescription-review`
- `POST /orders/:orderId/shipments`, `PATCH /shipments/:shipmentId/status`, `POST /orders/:orderId/refunds`
- `GET/PATCH /enquiries`, `GET /reports`, `GET /reports/orders.csv`

## Regulatory Warning Banner
Show an explicit notice when `saleEligibility = PRESCRIPTION_REQUIRED` indicating online sale remains disabled server-side (`RX_ONLINE_SALE_DISABLED`) until regulatory approval is enabled via `STORE_ONLINE_PRESCRIPTION_SALE_ENABLED`.
