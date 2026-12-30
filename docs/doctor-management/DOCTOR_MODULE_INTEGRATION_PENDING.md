# Doctor Management Module — Integration Pending

The following owning ERP modules do **not** exist in this repository yet. Strongly typed integration ports are defined in `src/modules/doctor-management/integrations/` and fail closed in production:

| Missing Module | Port Interface | Fail-Closed Code | Impacted Operations |
|---|---|---|---|
| Central Patient Management | `PatientDirectoryPort` | `PATIENT_MODULE_UNAVAILABLE` | Creating clinical encounters (`POST /clinical-encounters`), fetching patient demographics/UHID |
| Appointment & Receptionist | `AppointmentPort` | `APPOINTMENT_MODULE_UNAVAILABLE` | Appointment dashboard counts, appointment reports, booking confirmation callback |
| Lab Management | `LabIntegrationPort` | `LAB_MODULE_UNAVAILABLE` | Fetching finalized lab reports (investigation requests & manual review work independently) |
| Pharmacy / Medicine Master | `PharmacyIntegrationPort` | `PHARMACY_MODULE_UNAVAILABLE` | Live medicine catalog lookup (prescriptions retain clinician-entered snapshots) |
| Billing & Payment | `BillingIntegrationPort` | `BILLING_MODULE_UNAVAILABLE` | Collected revenue reports return `INTEGRATION_UNAVAILABLE` rather than fabricating figures |

To wire any future module, implement the corresponding port interface and assign it on `doctorIntegrations` during server bootstrap.
