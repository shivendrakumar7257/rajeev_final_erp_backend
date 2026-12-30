# Frontend Prompt 27 — Dr. Rajeev Wellness Academy Student Website (`drrajeevwellnessacademy.com`)

## Objective
Build or integrate the **Wellness Academy student-facing LMS frontend** (React, Vite, TypeScript, Tailwind, Shadcn UI, TanStack Query, React Hook Form, Zod). Always send header `X-Website-Code: DRW-ACADEMY` (or configured website code).

## Authentication Model (Separate from ERP, Patient Portal & Medicine Store!)
- `POST /api/v1/academy/auth/signup`
- `POST /api/v1/academy/auth/login`
- `POST /api/v1/academy/auth/refresh`
- `POST /api/v1/academy/auth/logout`, `POST /api/v1/academy/auth/logout-all`
- `GET /api/v1/academy/auth/profile`, `PATCH /api/v1/academy/auth/change-password`

## Routes & APIs
- **Public Catalog**: `GET /api/v1/academy/categories`, `GET /api/v1/academy/courses?category=&language=&search=&featured=`, `GET /api/v1/academy/courses/:slug` (no private video/PDF keys returned!)
- **Purchase & Razorpay**: `POST /api/v1/academy/purchases` -> open Razorpay Checkout -> `POST /api/v1/academy/payments/verify`
- **Student Dashboard / My Courses**: `GET /api/v1/academy/my-courses` (displays live `isCurrentlyActive`, `expiresAt`, `progressPercent`)
- **Course Player**: `GET /api/v1/academy/content/courses/:courseId`, `GET /api/v1/academy/content/assets/:assetId` (returns short-lived signed URL bounded by remaining course access OR dev `streamEndpoint`), `POST /api/v1/academy/progress`
- **Invoices**: `GET /api/v1/academy/invoices/:purchaseId` (PDF download)

Handle `403 COURSE_ACCESS_EXPIRED` with a clear renewal prompt.
