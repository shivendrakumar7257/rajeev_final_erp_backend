# Website Hub — Permission Matrix

| Role / Realm | Auth Middleware | JWT Audience | Scoped Capabilities / Rules |
| --- | --- | --- | --- |
| ERP Super Admin | `authenticate` | `rajeev-erp-staff` | Unrestricted across all org websites & capabilities |
| ERP Website Admin | `authenticate` + `websiteAccessService` | `rajeev-erp-staff` | Strictly scoped to `WebsiteAdminAssignment` + `WebsitePermissionGrant` + website `enabledFeatures` |
| Patient Portal User | `authenticatePortal` | `rajeev-erp-patient-portal` | Separate signing key; rejected by ERP, Store, and Academy routes |
| Medicine Store Customer | `authenticateStoreCustomer` | `rajeev-erp-medicine-store` | Separate signing key; bound to `websiteId`; rejected by ERP, Portal, and Academy |
| Medicine Store Guest | `resolveStoreCustomerOrGuest` | Opaque `X-Guest-Token` (SHA-256 hashed) | Cart, wishlist, guest checkout; tracking requires `orderNumber + trackingToken` |
| Wellness Academy Student | `authenticateAcademyStudent` | `rajeev-erp-wellness-academy` | Separate signing key; bound to `websiteId`; rejected by ERP, Portal, and Store |

Cross-feature enforcement rejects e.g. `EVENT` on `AWARENESS` websites (`403 WEBSITE_FEATURE_NOT_SUPPORTED`) and `ACADEMY_STUDENT_READ` by Clinic-only admins (`403 WEBSITE_ACCESS_DENIED`).
