# Doctor Management Module — API Reference

Full interactive OpenAPI 3.0.3 documentation is available at `/api-docs` and `/api-docs.json` (defined in `src/docs/doctor-openapi.ts`).  
Postman collection: `docs/postman/rajeev_erp_phase16_doctor_management.postman_collection.json`.

## Route Groups (`/api/v1`)
- `/doctors/configuration` (GET, PUT), `/doctors/my-access` (GET), `/doctors/integrations/status` (GET), `/doctors/access/:userId` (GET, PUT, DELETE)
- `/doctors/me` (GET), `/doctors` (POST, GET), `/doctors/:doctorId` (GET, PATCH)
- `/doctors/:doctorId/{verify,activate,suspend,deactivate,archive,restore}` (POST), `/doctors/:doctorId/history` (GET)
- `/doctors/:doctorId/qualifications` (POST, GET), `/:qualificationId/verify` (POST), `/:qualificationId` (DELETE)
- `/doctors/:doctorId/specialisations` (PUT), `/doctor-specialisations` (POST, GET), `/:id` (PATCH), `/:id/{archive,restore}` (POST)
- `/doctors/:doctorId/documents` (POST, GET), `/doctor-documents/{expiring,expired}` (GET), `/:documentId/verify` (POST), `/:documentId/download` (GET)
- `/doctors/:doctorId/branches` (POST, GET), `/:assignmentId` (PATCH, DELETE)
- `/consultation-types` (POST, GET), `/:id` (PATCH), `/:id/{archive,restore}` (POST)
- `/consultation-fees` (POST, GET), `/resolve` (GET), `/:feeId/versions` (POST), `/doctors/:doctorId/fees` (GET)
- `/doctor-schedules` (POST, GET), `/:scheduleId/{publish,exceptions,archive}` (POST), `/doctors/:doctorId/schedules` (GET)
- `/doctor-availability/{blocks,sync-leaves}` (POST), `/blocks` (GET), `/blocks/:blockId/unblock` (POST), `/hrms-constraints` (GET)
- `/doctor-slots/{generate,hold,release}` (POST), `/doctor-slots` (GET), `/:slotId/{block,unblock}` (POST), `/:slotId/history` (GET)
- `/doctor-dashboard` (GET)
- `/doctor-queue` (GET), `/enqueue` (POST), `/:entryId/{call,hold,skip,start,complete,return-waiting,refer}` (POST)
- `/patient-history/:patientId/timeline` (GET)
- `/clinical-encounters` (POST, GET), `/:id` (GET, PATCH), `/:id/{finalize,amendments,vitals,diagnoses,attachments}` (POST), `/:id/case-taking` (PUT, GET), `/:id/attachments/:attachmentId/download` (GET)
- `/prescriptions` (POST, GET), `/:id/{finalize,amendments,cancel}` (POST), `/:id/pdf` (GET)
- `/investigation-requests` (POST, GET), `/:id/cancel` (POST), `/:id/items/:itemId/review` (POST)
- `/doctor-follow-ups` (POST, GET), `/:id` (PATCH)
- `/doctor-templates` (POST, GET), `/:id/{versions,archive,restore}` (POST)
- `/doctor-reports/catalog` (GET), `/doctor-reports/:reportCode?format=json|csv|xlsx` (GET)
- `/doctors/:doctorId/public-profile` (PUT), `/public-profile/{publish,unpublish}` (POST)
- **Public (unauthenticated allowlist)**: `/public/doctors` (GET), `/public/doctors/:slug` (GET), `/public/doctors/:slug/availability?date=YYYY-MM-DD` (GET)
