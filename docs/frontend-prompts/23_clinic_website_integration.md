# Frontend Prompt 23 — Dr. Rajeev Clinic Website Integration (`drrajeevclinic.com`)

## Objective
Integrate the existing **Dr. Rajeev Clinic** public website with the live ERP backend **without redesigning the site**. Preserve existing UI, branding, fonts, logos, static pages, and responsive behavior. Replace only dynamic sections: **Blogs**, **Events**, **Gallery**, and **Appointment Booking**.

## Dynamic Public Content APIs
- `GET /api/v1/public/websites/DRW-CLINIC/blogs?page=&limit=&category=&tag=&search=`
- `GET /api/v1/public/websites/DRW-CLINIC/featured-blogs`
- `GET /api/v1/public/websites/DRW-CLINIC/blog-categories`
- `GET /api/v1/public/websites/DRW-CLINIC/blogs/:slug`
- `GET /api/v1/public/websites/DRW-CLINIC/events?phase=UPCOMING|ONGOING|PAST`
- `GET /api/v1/public/websites/DRW-CLINIC/upcoming-events`
- `GET /api/v1/public/websites/DRW-CLINIC/events/:slug`
- `GET /api/v1/public/websites/DRW-CLINIC/gallery?category=`
- `GET /api/v1/public/websites/DRW-CLINIC/gallery/:slug`

## Existing Clinic Booking Flow (Reuses Phases 16–21)
Send header `X-Website-Code: DRW-CLINIC` (and `X-Website-Api-Key` if configured) on:
1. `GET /api/v1/public/booking/branches`
2. `GET /api/v1/public/booking/doctors?branchId=`
3. `GET /api/v1/public/booking/consultation-types`
4. `GET /api/v1/public/booking/availability?doctorId=&branchId=&date=`
5. `POST /api/v1/public/booking/fee-preview`
6. `POST /api/v1/public/booking/intents`
7. `POST /api/v1/public/booking/hold`
8. `POST /api/v1/public/booking/payment-order`
9. `POST /api/v1/public/booking/payment-verify`
10. `GET /api/v1/public/booking/status?bookingReference=`

Note: `PUBLIC_BOOKING_ENABLED` defaults to `false` until trusted Website Hub configuration & Razorpay credentials are enabled. Handle `503 PUBLIC_BOOKING_DISABLED` gracefully.
