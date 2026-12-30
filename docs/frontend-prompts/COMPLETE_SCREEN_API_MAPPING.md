# Complete Screen-to-API Mapping (Verified Against Backend)

| Module | Primary Screens | Verified Backend Base Path | Auth Context |
|---|---|---|---|
| Staff Auth & Workspaces | Login, First Login, Sessions, Workspaces | `/api/v1/auth/*` | Staff JWT |
| Branches | List, Create, Certifications, Soft Delete | `/api/v1/branches/*` | Staff JWT |
| Dynamic ERP Modules | Module Registry | `/api/v1/modules/*` | Staff JWT |
| Admins & Permissions | Admin CRUD, Access Matrix | `/api/v1/admins/*` | Staff JWT |
| Employees & ESS | Directory, Assignments, Self-Service | `/api/v1/employees/*`, `/api/v1/hrms/*` | Staff JWT |
| Doctor Management | Profiles, Schedules, Slots, Encounters, Rx, Investigations | `/api/v1/doctors`, `/api/v1/doctor-specialisations`, `/api/v1/doctor-documents`, `/api/v1/consultation-types`, `/api/v1/consultation-fees`, `/api/v1/doctor-schedules`, `/api/v1/doctor-availability`, `/api/v1/doctor-slots`, `/api/v1/doctor-dashboard`, `/api/v1/doctor-queue`, `/api/v1/patient-history`, `/api/v1/clinical-encounters`, `/api/v1/prescriptions`, `/api/v1/investigation-requests`, `/api/v1/doctor-follow-ups`, `/api/v1/doctor-templates`, `/api/v1/doctor-reports` | Staff JWT |
| Patient Management | Registration, UHID, Family, Guardians, Consents, Timeline, ID Card | `/api/v1/patients`, `/api/v1/patient-verification`, `/api/v1/patient-document-categories`, `/api/v1/patient-consent-templates`, `/api/v1/patient-import`, `/api/v1/patient-export`, `/api/v1/patient-dashboard`, `/api/v1/patient-reports` | Staff JWT |
| Receptionist | Counters, Sessions, Handover, Dashboard | `/api/v1/reception/*` | Staff JWT |
| Appointments & Queue | Booking, Calendar, Check-in, Tokens, Queue | `/api/v1/appointments`, `/api/v1/appointment-tokens`, `/api/v1/queues`, `/api/v1/appointment-waitlist`, `/api/v1/appointment-reports` | Staff JWT |
| Billing & Payments | Invoices, Cash/UPI/Razorpay, Refunds, Receipts | `/api/v1/billing/*`, `/api/v1/invoices/*`, `/api/v1/payments/*`, `/api/v1/refunds/*` | Staff JWT |
| Communications | Config, Templates, Outbox, Notifications, Socket.IO | `/api/v1/communications/*`, `/api/v1/notifications/*` | Staff JWT |
| Laboratory Management | Staff, Catalogue, Prices, Packages, Partners, Orders, Reports, Dashboard | `/api/v1/lab/*` | Staff JWT |
| Patient Portal | OTP Login, Dashboard, Profile, Family, Appointments, Queue, Rx, Lab Reports, Billing, ID Card | `/api/v1/patient-portal/*` | Patient Portal JWT |
