# Frontend Prompt 21 — Centralized Website Hub Admin Panel

## Objective
Build the **Website Hub** admin section inside the existing Dr. Rajeev's Abhi Healthcare ERP Admin Panel (React + Vite + TypeScript + Tailwind CSS + Shadcn UI + React Router + Axios + TanStack Query + React Hook Form + Zod + Lucide React + Recharts + TanStack Table). Do **not** use Next.js.

## Existing Frontend Inspection
- Inspect sidebar navigation, Axios instance with Bearer JWT interceptor, and auth context before adding routes.
- Reuse existing ERP login — **do not** create a separate website admin login.

## Sidebar & Routes
- `/website-hub` — Overview Dashboard (date presets: Today, 7d, 30d, Month, FY, Custom)
- `/website-hub/websites` — Registered Websites list & create/edit modal
- `/website-hub/websites/:websiteId` — Settings, primary/alternate domains, status (Active/Inactive/Archived/Restore), change history
- `/website-hub/websites/:websiteId/admins` — Assign existing ERP users with granular capabilities
- `/website-hub/media` — Media library (`PUBLIC_WEBSITE_MEDIA` vs private classifications, safe delete)

## Actual Backend APIs
| Action | Method | Path |
| --- | --- | --- |
| Sidebar selector (permitted websites + features) | GET | `/api/v1/website-hub/selector` |
| Dashboard metrics (verified payments only) | GET | `/api/v1/website-hub/dashboard?websiteId=&preset=&from=&to=` |
| Create website | POST | `/api/v1/website-hub/websites` |
| List websites | GET | `/api/v1/website-hub/websites?page=&limit=&status=&websiteType=&search=` |
| Website details | GET | `/api/v1/website-hub/websites/:websiteId` |
| Update website/domains/features | PATCH | `/api/v1/website-hub/websites/:websiteId` |
| Status transition | PATCH | `/api/v1/website-hub/websites/:websiteId/status` |
| Change history | GET | `/api/v1/website-hub/websites/:websiteId/history` |
| List assigned admins | GET | `/api/v1/website-hub/websites/:websiteId/admins` |
| Assign admin + capabilities | POST | `/api/v1/website-hub/websites/:websiteId/admins` |
| Revoke admin | DELETE | `/api/v1/website-hub/websites/:websiteId/admins/:userId` |
| Upload media | POST | `/api/v1/website-hub/media` (`multipart/form-data`) |
| List media | GET | `/api/v1/website-hub/media?websiteId=` |
| Delete unreferenced media | DELETE | `/api/v1/website-hub/media/:assetId` |

## Required Capabilities & UX States
- Filter sidebar items dynamically using `/website-hub/selector` (`enabledFeatures` & `capabilities`).
- Display `generatedPublicApiKey` once on creation inside a copy-safe modal.
- Handle `409 DOMAIN_ALREADY_REGISTERED`, `409 VERSION_CONFLICT`, `409 MEDIA_IN_USE`, and `403 WEBSITE_CAPABILITY_DENIED` with clear toasts/banners.
- Include loading skeletons, empty states, pagination, and responsive tables.
