# 14 — Patient Management Prompt
Routes: `/patients`, `/patients/new`, `/patients/:id`, `/patients/:id/timeline`, `/patients/:id/family`, `/patients/:id/guardians`, `/patients/:id/consents`, `/patients/:id/documents`, `/patients/:id/id-card`.
Base API: `/api/v1/patients/*`. Timeline now renders `LAB_ORDER` and `LAB_REPORT` events alongside encounters, prescriptions, appointments, and invoices. Never put PHI in QR codes.
