# 13 — Doctor Management Prompt
Routes: `/doctors/dashboard`, `/doctors`, `/doctors/:id`, `/doctors/specialisations`, `/doctors/schedules`, `/doctors/slots`, `/doctors/encounters`, `/doctors/prescriptions`, `/doctors/investigations`, `/doctors/follow-ups`.
Integration status badge reads `doctorIntegrations` (`patientManagement: true`, `appointmentManagement: true`, `billingManagement: true`, `labManagement: true`, `pharmacyManagement: false`).
Fetch finalized prescription PDFs via blob download; display released lab reports directly inside patient consultation view.
