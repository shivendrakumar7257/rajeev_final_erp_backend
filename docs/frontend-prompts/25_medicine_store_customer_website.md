# Frontend Prompt 25 — Medicine Store Customer Website

## Objective
Build or integrate the **Medicine Store customer-facing e-commerce frontend** (React, Vite, TypeScript, Tailwind, Shadcn UI, Zustand for guest token persistence, TanStack Query, React Hook Form, Zod). Always send header `X-Website-Code: <STORE_CODE>` on every request.

## Authentication Model (Separate from ERP & Patient Portal!)
- **Guest shopping**: Call `POST /api/v1/store/auth/guest-session` and persist `guestToken` in `localStorage`. Send `X-Guest-Token` header on cart/wishlist/checkout requests.
- **Customer login with automatic cart merge**: Send `X-Guest-Token` on `POST /api/v1/store/auth/login` — backend merges guest cart & wishlist automatically!
- Store `accessToken` separately from any ERP or Patient Portal tokens.

## Routes & APIs
| Page | API Endpoints |
| --- | --- |
| Home / Catalog | `GET /api/v1/store/categories`, `GET /api/v1/store/products?page=&limit=&search=&category=&featured=` |
| Product Detail | `GET /api/v1/store/products/:slug` |
| Cart | `GET /api/v1/store/cart`, `POST /api/v1/store/cart/items`, `PATCH /api/v1/store/cart/items/:itemId`, `DELETE /api/v1/store/cart`, `POST /api/v1/store/cart/coupon` |
| Wishlist | `GET/POST /api/v1/store/wishlist`, `DELETE /api/v1/store/wishlist/:productId` |
| Checkout | `POST /api/v1/store/checkout` (`COD` or `RAZORPAY` + `idempotencyKey`), `POST /api/v1/store/payments/verify` |
| Guest Tracking | `GET /api/v1/store/orders/track?orderNumber=&trackingToken=` (show `trackingToken` securely on confirmation page!) |
| Account / Profile | `POST /auth/signup`, `POST /auth/login`, `POST /auth/refresh`, `POST /auth/logout`, `GET/PATCH /auth/profile`, `PATCH /auth/change-password` |
| Addresses | `GET/POST /api/v1/store/addresses`, `DELETE /api/v1/store/addresses/:addressId` |
| My Orders & Invoices | `GET /api/v1/store/orders`, `GET /api/v1/store/orders/:orderId/invoice` (PDF download), `GET /api/v1/store/payments` |
| Contact | `POST /api/v1/store/contact` |

Never calculate authoritative totals client-side — always render `summary` returned by `/store/cart` and `/store/checkout`.
