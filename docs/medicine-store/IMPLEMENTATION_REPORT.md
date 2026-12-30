# Medicine Store — Implementation & Workflows

## Architecture
- Separate customer authentication realm (`store-auth.service.ts`) + opaque guest sessions with automatic cart & wishlist merge on login.
- `store-catalog.service.ts`: Cycle-safe categories/subcategories, products, variants with deterministic `attributeKey` uniqueness, product price/status change history.
- `store-bulk-import.service.ts`: ExcelJS `.xlsx` upload & dry-run validation for 400+ products. Detects duplicate SKUs (DB + intra-file), invalid/inverted prices, missing/external images, generates downloadable blank & 5-sample Excel templates + error Excel reports.
- `store-inventory.service.ts`: Batch & expiry tracking, immutable movement ledger (`OPENING`, `PURCHASE_RECEIPT`, `ADJUSTMENT_IN/OUT`, `RESERVATION`, `SALE`, `RETURN`, `DAMAGE`, `EXPIRY`), PostgreSQL CHECK constraints (`stock_quantity >= 0`, `reserved_quantity <= stock_quantity`).
- `store-orders.service.ts`: Transactional checkout with `FOR UPDATE` row lock preventing overselling, expired-batch check, fail-closed `STORE_ONLINE_PRESCRIPTION_SALE_ENABLED=false` gate for regulated items, Razorpay verification deduplicating stock deduction, manual/courier shipments, excess-refund guard, CSV exports.
- Commercial billing uses `CommerceInvoice` / `CommercePayment` / `CommerceRefund` (no hospital `Patient` record required) while reusing Phase 20 `paymentGateway`.
