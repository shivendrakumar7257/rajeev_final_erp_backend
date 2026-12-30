export function buildPhase24OpenApiTags(): Array<{ name: string; description: string }> {
  return [
    {
      name: 'Phase 24A — Website Hub Admin',
      description: 'Centralized multi-website registration, domain normalization, scoped admin permissions, selector API, dashboard, and media management',
    },
    {
      name: 'Phase 24B — Blog, Event & Gallery',
      description: 'Website-scoped Blog categories & blogs (draft/publish/schedule/SEO), Clinic-only Events, Gallery albums/media, and public content APIs',
    },
    {
      name: 'Phase 24C — Medicine Store Admin',
      description: 'Products, categories, variants, 400-product Excel bulk import, inventory/batches, orders, prescription review, shipments, refunds, coupons, enquiries, reports',
    },
    {
      name: 'Phase 24C — Medicine Store Customer',
      description: 'Separate customer JWT authentication, guest shopping & cart merge, catalog, wishlist, addresses, checkout, Razorpay/COD, tracking, PDF invoices',
    },
    {
      name: 'Phase 24D — Wellness Academy Admin',
      description: 'Course categories, courses, modules, chapters, private video/PDF assets & multipart S3 upload, students, enrolments, refunds, reports',
    },
    {
      name: 'Phase 24D — Wellness Academy Student',
      description: 'Separate student JWT authentication, public courses, Razorpay course purchase, exact-expiry protected streaming & signed URLs, progress, invoices',
    },
  ];
}

export function buildPhase24OpenApiPaths(apiPrefix: string): Record<string, unknown> {
  const erp = [{ bearerAuth: [] }];
  const ok = (description = 'OK') => ({ description });

  return {
    // 24A — Website Hub
    [`${apiPrefix}/website-hub/selector`]: { get: { tags: ['Phase 24A — Website Hub Admin'], security: erp, summary: 'List websites & features accessible to current ERP user', responses: { '200': ok() } } },
    [`${apiPrefix}/website-hub/dashboard`]: { get: { tags: ['Phase 24A — Website Hub Admin'], security: erp, summary: 'Website-wise dashboard metrics (verified payments only)', responses: { '200': ok() } } },
    [`${apiPrefix}/website-hub/websites`]: {
      post: { tags: ['Phase 24A — Website Hub Admin'], security: erp, summary: 'Register a new website (CLINIC, MEDICINE_STORE, WELLNESS_ACADEMY, AWARENESS)', responses: { '201': ok('Created') } },
      get: { tags: ['Phase 24A — Website Hub Admin'], security: erp, summary: 'List websites accessible to current user', responses: { '200': ok() } },
    },
    [`${apiPrefix}/website-hub/websites/{websiteId}`]: {
      get: { tags: ['Phase 24A — Website Hub Admin'], security: erp, summary: 'Get website details', responses: { '200': ok() } },
      patch: { tags: ['Phase 24A — Website Hub Admin'], security: erp, summary: 'Update website configuration/domains/features', responses: { '200': ok() } },
    },
    [`${apiPrefix}/website-hub/websites/{websiteId}/status`]: { patch: { tags: ['Phase 24A — Website Hub Admin'], security: erp, summary: 'Activate, deactivate, archive, or restore website', responses: { '200': ok() } } },
    [`${apiPrefix}/website-hub/websites/{websiteId}/history`]: { get: { tags: ['Phase 24A — Website Hub Admin'], security: erp, summary: 'View website change history', responses: { '200': ok() } } },
    [`${apiPrefix}/website-hub/websites/{websiteId}/admins`]: {
      get: { tags: ['Phase 24A — Website Hub Admin'], security: erp, summary: 'List assigned website admins and capabilities', responses: { '200': ok() } },
      post: { tags: ['Phase 24A — Website Hub Admin'], security: erp, summary: 'Assign existing ERP user with scoped capabilities', responses: { '200': ok() } },
    },
    [`${apiPrefix}/website-hub/websites/{websiteId}/admins/{userId}`]: { delete: { tags: ['Phase 24A — Website Hub Admin'], security: erp, summary: 'Revoke website admin assignment', responses: { '200': ok() } } },
    [`${apiPrefix}/website-hub/media`]: {
      post: { tags: ['Phase 24A — Website Hub Admin'], security: erp, summary: 'Upload storage-classified media with magic-byte verification & WebP/thumbnail', responses: { '201': ok('Created') } },
      get: { tags: ['Phase 24A — Website Hub Admin'], security: erp, summary: 'List media assets', responses: { '200': ok() } },
    },
    [`${apiPrefix}/website-hub/media/{assetId}`]: { delete: { tags: ['Phase 24A — Website Hub Admin'], security: erp, summary: 'Safely delete unreferenced media asset', responses: { '200': ok() } } },

    // 24B — Content Admin & Public
    [`${apiPrefix}/website-hub/blog-categories/{websiteId}`]: {
      post: { tags: ['Phase 24B — Blog, Event & Gallery'], security: erp, summary: 'Create website-scoped blog category', responses: { '201': ok('Created') } },
      get: { tags: ['Phase 24B — Blog, Event & Gallery'], security: erp, summary: 'List blog categories with counts', responses: { '200': ok() } },
    },
    [`${apiPrefix}/website-hub/blogs/{websiteId}`]: {
      post: { tags: ['Phase 24B — Blog, Event & Gallery'], security: erp, summary: 'Create blog draft (HTML sanitized server-side)', responses: { '201': ok('Created') } },
      get: { tags: ['Phase 24B — Blog, Event & Gallery'], security: erp, summary: 'List blogs (admin)', responses: { '200': ok() } },
    },
    [`${apiPrefix}/website-hub/blogs/{websiteId}/{blogId}/publish`]: { post: { tags: ['Phase 24B — Blog, Event & Gallery'], security: erp, summary: 'Publish blog (requires WEBSITE_BLOG_PUBLISH)', responses: { '200': ok() } } },
    [`${apiPrefix}/website-hub/blogs/{websiteId}/{blogId}/schedule`]: { post: { tags: ['Phase 24B — Blog, Event & Gallery'], security: erp, summary: 'Schedule future blog publication', responses: { '200': ok() } } },
    [`${apiPrefix}/website-hub/events/{websiteId}`]: {
      post: { tags: ['Phase 24B — Blog, Event & Gallery'], security: erp, summary: 'Create event (Clinic website only)', responses: { '201': ok('Created'), '403': ok('Unsupported feature') } },
      get: { tags: ['Phase 24B — Blog, Event & Gallery'], security: erp, summary: 'List events (admin)', responses: { '200': ok() } },
    },
    [`${apiPrefix}/website-hub/gallery/{websiteId}/albums`]: {
      post: { tags: ['Phase 24B — Blog, Event & Gallery'], security: erp, summary: 'Create gallery album', responses: { '201': ok('Created') } },
      get: { tags: ['Phase 24B — Blog, Event & Gallery'], security: erp, summary: 'List gallery albums', responses: { '200': ok() } },
    },
    [`${apiPrefix}/public/media/{assetId}`]: { get: { tags: ['Phase 24B — Blog, Event & Gallery'], summary: 'Stream strictly PUBLIC_WEBSITE_MEDIA only (rejects all private classes)', responses: { '200': ok(), '404': ok('Not found / private') } } },
    [`${apiPrefix}/public/websites/{websiteCode}/blogs`]: { get: { tags: ['Phase 24B — Blog, Event & Gallery'], summary: 'List published blogs for website', responses: { '200': ok() } } },
    [`${apiPrefix}/public/websites/{websiteCode}/blogs/{slug}`]: { get: { tags: ['Phase 24B — Blog, Event & Gallery'], summary: 'Get published blog detail & related blogs', responses: { '200': ok() } } },
    [`${apiPrefix}/public/websites/{websiteCode}/events`]: { get: { tags: ['Phase 24B — Blog, Event & Gallery'], summary: 'List published events with timezone-aware phase', responses: { '200': ok() } } },
    [`${apiPrefix}/public/websites/{websiteCode}/gallery`]: { get: { tags: ['Phase 24B — Blog, Event & Gallery'], summary: 'List published gallery albums', responses: { '200': ok() } } },

    // 24C — Store Admin
    [`${apiPrefix}/store-admin/{websiteId}/categories`]: { post: { tags: ['Phase 24C — Medicine Store Admin'], security: erp, summary: 'Create product category/subcategory', responses: { '201': ok('Created') } } },
    [`${apiPrefix}/store-admin/{websiteId}/products`]: {
      post: { tags: ['Phase 24C — Medicine Store Admin'], security: erp, summary: 'Create product with opening stock movement', responses: { '201': ok('Created') } },
      get: { tags: ['Phase 24C — Medicine Store Admin'], security: erp, summary: 'List products', responses: { '200': ok() } },
    },
    [`${apiPrefix}/store-admin/{websiteId}/products/{productId}/variants`]: { post: { tags: ['Phase 24C — Medicine Store Admin'], security: erp, summary: 'Create product variant', responses: { '201': ok('Created') } } },
    [`${apiPrefix}/store-admin/{websiteId}/products/import-template`]: { get: { tags: ['Phase 24C — Medicine Store Admin'], security: erp, summary: 'Download blank or 5-sample Excel import template', responses: { '200': ok() } } },
    [`${apiPrefix}/store-admin/{websiteId}/products/bulk-import/preview`]: { post: { tags: ['Phase 24C — Medicine Store Admin'], security: erp, summary: 'Upload Excel/CSV for dry-run row-level validation preview', responses: { '201': ok('Preview Ready') } } },
    [`${apiPrefix}/store-admin/{websiteId}/products/bulk-import/{jobId}/confirm`]: { post: { tags: ['Phase 24C — Medicine Store Admin'], security: erp, summary: 'Confirm and import validated rows idempotently', responses: { '200': ok() } } },
    [`${apiPrefix}/store-admin/{websiteId}/inventory/adjust`]: { post: { tags: ['Phase 24C — Medicine Store Admin'], security: erp, summary: 'Adjust product/variant stock with mandatory reason', responses: { '200': ok() } } },
    [`${apiPrefix}/store-admin/{websiteId}/orders`]: { get: { tags: ['Phase 24C — Medicine Store Admin'], security: erp, summary: 'List orders', responses: { '200': ok() } } },
    [`${apiPrefix}/store-admin/{websiteId}/orders/{orderId}/prescription-review`]: { post: { tags: ['Phase 24C — Medicine Store Admin'], security: erp, summary: 'Approve or reject prescription before fulfilment', responses: { '200': ok() } } },
    [`${apiPrefix}/store-admin/{websiteId}/orders/{orderId}/shipments`]: { post: { tags: ['Phase 24C — Medicine Store Admin'], security: erp, summary: 'Create manual/courier shipment', responses: { '201': ok('Created') } } },
    [`${apiPrefix}/store-admin/{websiteId}/orders/{orderId}/refunds`]: { post: { tags: ['Phase 24C — Medicine Store Admin'], security: erp, summary: 'Process partial or full refund', responses: { '200': ok() } } },
    [`${apiPrefix}/store-admin/{websiteId}/reports`]: { get: { tags: ['Phase 24C — Medicine Store Admin'], security: erp, summary: 'Store sales, orders, refunds, and inventory report', responses: { '200': ok() } } },
    [`${apiPrefix}/store-admin/{websiteId}/reports/orders.csv`]: { get: { tags: ['Phase 24C — Medicine Store Admin'], security: erp, summary: 'Export orders CSV (formula-safe)', responses: { '200': ok() } } },

    // 24C — Store Customer
    [`${apiPrefix}/store/auth/guest-session`]: { post: { tags: ['Phase 24C — Medicine Store Customer'], summary: 'Create guest shopping session token', responses: { '201': ok('Created') } } },
    [`${apiPrefix}/store/auth/signup`]: { post: { tags: ['Phase 24C — Medicine Store Customer'], summary: 'Register medicine store customer', responses: { '201': ok('Created') } } },
    [`${apiPrefix}/store/auth/login`]: { post: { tags: ['Phase 24C — Medicine Store Customer'], summary: 'Login & merge guest cart if X-Guest-Token present', responses: { '200': ok() } } },
    [`${apiPrefix}/store/products`]: { get: { tags: ['Phase 24C — Medicine Store Customer'], summary: 'Browse public medicine store catalog', responses: { '200': ok() } } },
    [`${apiPrefix}/store/cart`]: { get: { tags: ['Phase 24C — Medicine Store Customer'], summary: 'Get cart with server-calculated totals', responses: { '200': ok() } } },
    [`${apiPrefix}/store/cart/items`]: { post: { tags: ['Phase 24C — Medicine Store Customer'], summary: 'Add item to guest or customer cart', responses: { '200': ok() } } },
    [`${apiPrefix}/store/checkout`]: { post: { tags: ['Phase 24C — Medicine Store Customer'], summary: 'Transactional checkout with row-locked inventory reservation', responses: { '201': ok('Created') } } },
    [`${apiPrefix}/store/payments/verify`]: { post: { tags: ['Phase 24C — Medicine Store Customer'], summary: 'Verify Razorpay payment & deduct reserved stock exactly once', responses: { '200': ok() } } },
    [`${apiPrefix}/store/orders/track`]: { get: { tags: ['Phase 24C — Medicine Store Customer'], summary: 'Track guest order using orderNumber + trackingToken', responses: { '200': ok() } } },
    [`${apiPrefix}/store/orders/{orderId}/invoice`]: { get: { tags: ['Phase 24C — Medicine Store Customer'], summary: 'Download customer invoice PDF', responses: { '200': ok() } } },
    [`${apiPrefix}/store/contact`]: { post: { tags: ['Phase 24C — Medicine Store Customer'], summary: 'Submit contact enquiry', responses: { '201': ok('Created') } } },

    // 24D — Academy Admin
    [`${apiPrefix}/academy-admin/{websiteId}/courses`]: {
      post: { tags: ['Phase 24D — Wellness Academy Admin'], security: erp, summary: 'Create course draft', responses: { '201': ok('Created') } },
      get: { tags: ['Phase 24D — Wellness Academy Admin'], security: erp, summary: 'List courses (admin)', responses: { '200': ok() } },
    },
    [`${apiPrefix}/academy-admin/{websiteId}/courses/{courseId}/modules`]: { post: { tags: ['Phase 24D — Wellness Academy Admin'], security: erp, summary: 'Create course module', responses: { '201': ok('Created') } } },
    [`${apiPrefix}/academy-admin/{websiteId}/modules/{moduleId}/chapters`]: { post: { tags: ['Phase 24D — Wellness Academy Admin'], security: erp, summary: 'Create course chapter', responses: { '201': ok('Created') } } },
    [`${apiPrefix}/academy-admin/{websiteId}/chapters/{chapterId}/assets`]: { post: { tags: ['Phase 24D — Wellness Academy Admin'], security: erp, summary: 'Upload private course video/PDF asset', responses: { '201': ok('Created') } } },
    [`${apiPrefix}/academy-admin/{websiteId}/chapters/{chapterId}/assets/multipart/init`]: { post: { tags: ['Phase 24D — Wellness Academy Admin'], security: erp, summary: 'Init S3 multipart upload for large videos', responses: { '201': ok('Created') } } },
    [`${apiPrefix}/academy-admin/{websiteId}/students`]: { get: { tags: ['Phase 24D — Wellness Academy Admin'], security: erp, summary: 'List academy students (isolated from Clinic/Store admins)', responses: { '200': ok() } } },
    [`${apiPrefix}/academy-admin/{websiteId}/enrolments/{enrolmentId}/access`]: { patch: { tags: ['Phase 24D — Wellness Academy Admin'], security: erp, summary: 'Suspend, revoke, restore, or extend enrolment', responses: { '200': ok() } } },
    [`${apiPrefix}/academy-admin/{websiteId}/purchases/{purchaseId}/refund`]: { post: { tags: ['Phase 24D — Wellness Academy Admin'], security: erp, summary: 'Refund purchase and revoke course access', responses: { '200': ok() } } },
    [`${apiPrefix}/academy-admin/{websiteId}/reports`]: { get: { tags: ['Phase 24D — Wellness Academy Admin'], security: erp, summary: 'Academy revenue & enrolment report', responses: { '200': ok() } } },

    // 24D — Academy Student
    [`${apiPrefix}/academy/auth/signup`]: { post: { tags: ['Phase 24D — Wellness Academy Student'], summary: 'Register academy student', responses: { '201': ok('Created') } } },
    [`${apiPrefix}/academy/auth/login`]: { post: { tags: ['Phase 24D — Wellness Academy Student'], summary: 'Login academy student', responses: { '200': ok() } } },
    [`${apiPrefix}/academy/courses`]: { get: { tags: ['Phase 24D — Wellness Academy Student'], summary: 'List published public courses', responses: { '200': ok() } } },
    [`${apiPrefix}/academy/purchases`]: { post: { tags: ['Phase 24D — Wellness Academy Student'], summary: 'Create paid course purchase & Razorpay order', responses: { '201': ok('Created') } } },
    [`${apiPrefix}/academy/payments/verify`]: { post: { tags: ['Phase 24D — Wellness Academy Student'], summary: 'Verify payment & activate enrolment with exact Luxon expiry', responses: { '200': ok() } } },
    [`${apiPrefix}/academy/my-courses`]: { get: { tags: ['Phase 24D — Wellness Academy Student'], summary: 'List student enrolments with live access state & progress', responses: { '200': ok() } } },
    [`${apiPrefix}/academy/content/assets/{assetId}`]: { get: { tags: ['Phase 24D — Wellness Academy Student'], summary: 'Verify 10 live conditions & return bounded signed URL / stream endpoint', responses: { '200': ok(), '403': ok('Denied / Expired') } } },
    [`${apiPrefix}/academy/progress`]: { post: { tags: ['Phase 24D — Wellness Academy Student'], summary: 'Record playback position & lesson completion', responses: { '200': ok() } } },
    [`${apiPrefix}/academy/invoices/{purchaseId}`]: { get: { tags: ['Phase 24D — Wellness Academy Student'], summary: 'Download course invoice PDF', responses: { '200': ok() } } },
  };
}
