# Frontend Prompt 22 — Blog, Event & Gallery Management

## Objective
Implement reusable website-scoped **Blog**, **Event** (Clinic only), and **Gallery** management screens inside the ERP Admin Panel using React, Vite, TypeScript, Tailwind, Shadcn UI, React Hook Form, Zod, TanStack Query, and TanStack Table.

## Feature Gating
- Render **Blog** tab only if selected website has `BLOG` in `enabledFeatures` (Clinic, Autoimmune, Autism).
- Render **Event** tab only if selected website has `EVENT` in `enabledFeatures` (**Dr. Rajeev Clinic only**).
- Render **Gallery** tab only if selected website has `GALLERY` in `enabledFeatures` (Clinic, Autoimmune, Autism).

## Routes
- `/website-hub/:websiteId/blogs` — List, filter (status, category, search), draft, duplicate, publish, schedule, unpublish, archive
- `/website-hub/:websiteId/blog-categories` — Category CRUD with reassignment modal before archiving
- `/website-hub/:websiteId/events` — Clinic-only event list with phase badge (`UPCOMING`, `ONGOING`, `PAST`), create/edit, publish/cancel/archive
- `/website-hub/:websiteId/gallery` — Album grid, bulk image upload, drag-reorder items, publish/archive

## Actual Backend APIs
- `POST/GET /api/v1/website-hub/blog-categories/:websiteId`
- `POST /api/v1/website-hub/blog-categories/:websiteId/:categoryId/archive` (`{ reassignToCategoryId }`)
- `POST/GET /api/v1/website-hub/blogs/:websiteId`
- `PATCH /api/v1/website-hub/blogs/:websiteId/:blogId`
- `POST /api/v1/website-hub/blogs/:websiteId/:blogId/{duplicate|publish|schedule|status}`
- `POST/GET /api/v1/website-hub/events/:websiteId`
- `PATCH /api/v1/website-hub/events/:websiteId/:eventId/status`
- `POST/GET /api/v1/website-hub/gallery/:websiteId/albums`
- `PATCH /api/v1/website-hub/gallery/:websiteId/albums/:albumId/status`
- `POST /api/v1/website-hub/gallery/:websiteId/albums/:albumId/items`
- `PATCH /api/v1/website-hub/gallery/:websiteId/albums/:albumId/reorder`

## Notes & Security
- Rich text is sanitized server-side; still use a safe preview renderer.
- Blogs always start as `DRAFT` and require explicit `WEBSITE_BLOG_PUBLISH` permission to publish.
- Only `PUBLIC_WEBSITE_MEDIA` assets may be attached to gallery albums; never expose clinical/patient files.
